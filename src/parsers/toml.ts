/**
 * Zero-dependency TOML v1.0.0 parser and serializer.
 *
 * Parsing follows https://toml.io/en/v1.0.0 :
 * - bare, quoted ("..." / '...') and dotted keys;
 * - basic, literal, multi-line basic and multi-line literal strings, with all
 *   escapes (\b \t \n \f \r \" \\ \uXXXX \UXXXXXXXX), first-newline trimming and
 *   line-ending backslashes;
 * - integers (decimal with underscores, 0x / 0o / 0b, optional sign on decimal),
 *   floats (fraction, exponent, underscores, +/-inf, +/-nan), booleans;
 * - offset date-times, local date-times, local dates and local times;
 * - arrays (mixed types, multi-line, trailing comma, comments), inline tables,
 *   standard tables, arrays of tables (including nested `[[a.b]]` and
 *   sub-tables under the last element);
 * - all redefinition rules (tables defined twice, duplicate keys, extending
 *   inline tables or static arrays, dotted keys vs. table headers);
 * - comments everywhere they are allowed, LF and CRLF line endings, optional
 *   leading BOM. Control characters are rejected in strings and comments.
 *
 * Value representation (deliberate decisions):
 * - Integers are returned as `number` when they are safe integers
 *   (|n| <= 2^53 - 1); larger values within the signed 64-bit range are returned
 *   as `bigint` so they stay lossless. Values outside the 64-bit range throw.
 * - Floats are `number` (`inf` -> Infinity, `nan` -> NaN).
 * - Offset date-times (e.g. `1979-05-27T07:32:00Z`) are returned as JS `Date`
 *   objects. Precision beyond milliseconds is truncated and the original offset
 *   is not preserved (the instant is).
 * - Local date-times, local dates and local times have no instant, so they are
 *   returned as the original source text (e.g. `"1979-05-27T07:32:00"`,
 *   `"1979-05-27"`, `"07:32:00.999"`), after validation.
 * - CRLF line breaks inside multi-line strings are normalized to `\n`.
 * - Keys are stored as own properties via `Object.defineProperty`, so keys such
 *   as `__proto__` or `constructor` are plain data and never touch prototypes.
 *
 * Errors are reported as `ParseError` carrying the file, 1-based line and column.
 *
 * Serialization (`stringify`) emits TOML that parses back to the same data for
 * JSON-like input: the root must be a plain object; scalars come first, then
 * `[tables]`, then `[[arrays.of.tables]]` (for non-empty arrays whose elements
 * are all plain objects). Keys are quoted when they are not bare keys, strings
 * are always emitted as escaped basic strings, `Date` values as UTC offset
 * date-times. TOML has no null: `null`/`undefined` (and functions/symbols)
 * object properties are omitted, while such values inside arrays throw.
 */

import type { ConfigParser } from '../types.js';
import { ParseError } from '../errors.js';

type TomlTable = Record<string, unknown>;

/**
 * How a table came into existence; drives the TOML redefinition rules.
 * - implicit: created as a parent by a `[a.b]` / `[[a.b]]` header
 * - header:   explicitly defined by a header (or an array-of-tables element)
 * - dotted:   created by a dotted key (`a.b = 1`)
 * - inline:   an inline table (`{ ... }`), immutable once defined
 */
type TableKind = 'implicit' | 'header' | 'dotted' | 'inline';

const MAX_NESTING_DEPTH = 512;
const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

const BARE_KEY_RE = /^[A-Za-z0-9_-]+$/;
const TOKEN_CHAR_RE = /[0-9A-Za-z_+\-.:]/;
const LOCAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2}):(\d{2})(\.\d+)?([Zz]|[+-]\d{2}:\d{2})?)?$/;
const LOCAL_TIME_RE = /^(\d{2}):(\d{2}):(\d{2})(\.\d+)?$/;
const SPECIAL_FLOAT_RE = /^[+-]?(?:inf|nan)$/;
const HEX_RE = /^0x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*$/;
const OCT_RE = /^0o[0-7](?:_?[0-7])*$/;
const BIN_RE = /^0b[01](?:_?[01])*$/;
const DEC_INT_RE = /^[+-]?(?:0|[1-9](?:_?\d)*)$/;
const FLOAT_RE = /^[+-]?(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*)?(?:[eE][+-]?\d(?:_?\d)*)?$/;

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/** Defines an own, enumerable data property (safe for `__proto__`). */
function setOwn(obj: object, key: string, value: unknown): void {
  Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
}

function isControlChar(code: number): boolean {
  return (code < 0x20 && code !== 0x09) || code === 0x7f;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Formats a key for TOML output (bare when possible, quoted otherwise). */
function formatKey(key: string): string {
  return BARE_KEY_RE.test(key) ? key : quoteString(key);
}

function formatPath(keys: readonly string[]): string {
  return keys.map(formatKey).join('.');
}

const ESCAPES: Readonly<Record<string, string>> = {
  '"': '\\"',
  '\\': '\\\\',
  '\b': '\\b',
  '\t': '\\t',
  '\n': '\\n',
  '\f': '\\f',
  '\r': '\\r',
};

/** Serializes a string as a TOML basic string. */
function quoteString(value: string): string {
  let out = '"';
  for (const ch of value) {
    const escaped = ESCAPES[ch];
    if (escaped !== undefined) {
      out += escaped;
    } else if (isControlChar(ch.charCodeAt(0))) {
      out += `\\u${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    } else {
      out += ch;
    }
  }
  return `${out}"`;
}

//==============================================================================
// Parser
//==============================================================================

class TomlDocumentParser {
  private pos = 0;
  private depth = 0;
  private readonly src: string;
  private readonly file: string;
  private readonly root: TomlTable = {};
  private current: TomlTable;
  private readonly kinds = new WeakMap<object, TableKind>();
  private readonly tableArrays = new WeakSet<unknown[]>();

  constructor(src: string, file: string) {
    this.src = src;
    this.file = file;
    this.current = this.root;
    this.kinds.set(this.root, 'header');
    if (src.charCodeAt(0) === 0xfeff) this.pos = 1;
  }

  parse(): TomlTable {
    const { src } = this;
    while (this.pos < src.length) {
      this.skipWhitespace();
      const ch = src[this.pos];
      if (ch === undefined) break;
      if (ch === '#' || ch === '\n' || ch === '\r') {
        this.expectLineEnd();
        continue;
      }
      if (ch === '[') {
        this.parseTableHeader();
      } else {
        this.parseKeyValue(this.current);
      }
      this.expectLineEnd();
    }
    return this.root;
  }

  //---------------------------------------------------------------------------
  // Errors & low-level helpers
  //---------------------------------------------------------------------------

  private fail(message: string, at: number = this.pos): never {
    let line = 1;
    let lineStart = 0;
    const end = Math.min(at, this.src.length);
    for (let i = 0; i < end; i++) {
      if (this.src.charCodeAt(i) === 0x0a) {
        line++;
        lineStart = i + 1;
      }
    }
    const column = at - lineStart + 1;
    throw new ParseError(
      `TOML parse error: ${message} at line ${line}, column ${column}`,
      this.file,
      line,
      column
    );
  }

  private describe(at: number = this.pos): string {
    const ch = this.src[at];
    return ch === undefined ? 'end of input' : JSON.stringify(ch);
  }

  private skipWhitespace(): void {
    let ch = this.src[this.pos];
    while (ch === ' ' || ch === '\t') {
      ch = this.src[++this.pos];
    }
  }

  /** Consumes a comment starting at `#` up to (not including) the newline. */
  private skipComment(): void {
    const { src } = this;
    this.pos++;
    while (this.pos < src.length) {
      const code = src.charCodeAt(this.pos);
      if (code === 0x0a) return;
      if (code === 0x0d) {
        if (src.charCodeAt(this.pos + 1) === 0x0a) return;
        this.fail('Bare carriage return in comment');
      }
      if (isControlChar(code)) this.fail('Control character in comment');
      this.pos++;
    }
  }

  /** Tries to consume a newline (LF or CRLF); returns false if none. */
  private consumeNewline(): boolean {
    const ch = this.src[this.pos];
    if (ch === '\n') {
      this.pos++;
      return true;
    }
    if (ch === '\r' && this.src[this.pos + 1] === '\n') {
      this.pos += 2;
      return true;
    }
    return false;
  }

  /** After an expression: optional whitespace + comment, then newline or EOF. */
  private expectLineEnd(): void {
    this.skipWhitespace();
    if (this.src[this.pos] === '#') this.skipComment();
    if (this.pos >= this.src.length || this.consumeNewline()) return;
    if (this.src[this.pos] === '\r') this.fail('Bare carriage return (expected CRLF)');
    this.fail(`Expected newline or end of input but found ${this.describe()}`);
  }

  /** Skips whitespace, comments and newlines (used inside arrays). */
  private skipWhitespaceCommentsNewlines(): void {
    for (;;) {
      this.skipWhitespace();
      if (this.src[this.pos] === '#') this.skipComment();
      if (!this.consumeNewline()) return;
    }
  }

  private enterNesting(): void {
    if (++this.depth > MAX_NESTING_DEPTH) {
      this.fail(`Maximum nesting depth of ${MAX_NESTING_DEPTH} exceeded`);
    }
  }

  private kindOf(value: unknown): TableKind | undefined {
    return typeof value === 'object' && value !== null ? this.kinds.get(value) : undefined;
  }

  private newTable(kind: TableKind): TomlTable {
    const table: TomlTable = {};
    this.kinds.set(table, kind);
    return table;
  }

  //---------------------------------------------------------------------------
  // Keys
  //---------------------------------------------------------------------------

  /** Parses a (possibly dotted) key; consumes trailing whitespace. */
  private parseKey(): string[] {
    const keys: string[] = [];
    for (;;) {
      keys.push(this.parseSimpleKey());
      this.skipWhitespace();
      if (this.src[this.pos] !== '.') return keys;
      this.pos++;
      this.skipWhitespace();
    }
  }

  private parseSimpleKey(): string {
    const { src } = this;
    const ch = src[this.pos];
    if (ch === '"' || ch === "'") {
      if (src.startsWith(ch.repeat(3), this.pos)) {
        this.fail('Multi-line strings cannot be used as keys');
      }
      return ch === '"' ? this.parseBasicString() : this.parseLiteralString();
    }
    const start = this.pos;
    while (this.pos < src.length && BARE_KEY_RE.test(src[this.pos]!)) this.pos++;
    if (this.pos === start) this.fail(`Expected a key but found ${this.describe()}`);
    return src.slice(start, this.pos);
  }

  //---------------------------------------------------------------------------
  // Tables
  //---------------------------------------------------------------------------

  private parseTableHeader(): void {
    const start = this.pos;
    const isArray = this.src[this.pos + 1] === '[';
    this.pos += isArray ? 2 : 1;
    this.skipWhitespace();
    const keys = this.parseKey();
    const close = isArray ? ']]' : ']';
    if (!this.src.startsWith(close, this.pos)) {
      this.fail(`Expected '${close}' to close table header but found ${this.describe()}`);
    }
    this.pos += close.length;
    this.current = isArray ? this.openArrayTable(keys, start) : this.openTable(keys, start);
  }

  /** Walks the parent tables of a header path, creating implicit tables. */
  private descendHeaderPath(keys: readonly string[], at: number): TomlTable {
    let table = this.root;
    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i]!;
      if (!hasOwn(table, key)) {
        const created = this.newTable('implicit');
        setOwn(table, key, created);
        table = created;
        continue;
      }
      const value = table[key];
      const path = formatPath(keys.slice(0, i + 1));
      if (Array.isArray(value)) {
        if (!this.tableArrays.has(value)) {
          this.fail(`Cannot extend static array '${path}' with a table header`, at);
        }
        table = value[value.length - 1] as TomlTable;
        continue;
      }
      const kind = this.kindOf(value);
      if (kind === undefined)
        this.fail(`Key '${path}' is already defined as a non-table value`, at);
      if (kind === 'inline') this.fail(`Cannot extend inline table '${path}'`, at);
      table = value as TomlTable;
    }
    return table;
  }

  private openTable(keys: readonly string[], at: number): TomlTable {
    const parent = this.descendHeaderPath(keys, at);
    const last = keys[keys.length - 1]!;
    if (!hasOwn(parent, last)) {
      const table = this.newTable('header');
      setOwn(parent, last, table);
      return table;
    }
    const existing = parent[last];
    if (this.kindOf(existing) === 'implicit') {
      this.kinds.set(existing as TomlTable, 'header');
      return existing as TomlTable;
    }
    const path = formatPath(keys);
    if (Array.isArray(existing) && this.tableArrays.has(existing)) {
      this.fail(`Cannot define table [${path}]: it is already an array of tables`, at);
    }
    this.fail(`Cannot redefine [${path}]: key or table is already defined`, at);
  }

  private openArrayTable(keys: readonly string[], at: number): TomlTable {
    const parent = this.descendHeaderPath(keys, at);
    const last = keys[keys.length - 1]!;
    let array: unknown[];
    if (!hasOwn(parent, last)) {
      array = [];
      this.tableArrays.add(array);
      setOwn(parent, last, array);
    } else {
      const existing = parent[last];
      if (!Array.isArray(existing) || !this.tableArrays.has(existing)) {
        this.fail(
          `Cannot define array of tables [[${formatPath(keys)}]]: key is already defined`,
          at
        );
      }
      array = existing;
    }
    const element = this.newTable('header');
    array.push(element);
    return element;
  }

  //---------------------------------------------------------------------------
  // Key/value pairs
  //---------------------------------------------------------------------------

  private parseKeyValue(base: TomlTable): void {
    const start = this.pos;
    const keys = this.parseKey();
    if (this.src[this.pos] !== '=') {
      this.fail(`Expected '=' after key but found ${this.describe()}`);
    }
    this.pos++;
    this.skipWhitespace();
    const value = this.parseValue();
    this.assign(base, keys, value, start);
  }

  private assign(base: TomlTable, keys: readonly string[], value: unknown, at: number): void {
    let table = base;
    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i]!;
      if (!hasOwn(table, key)) {
        const created = this.newTable('dotted');
        setOwn(table, key, created);
        table = created;
        continue;
      }
      const existing = table[key];
      const kind = this.kindOf(existing);
      const path = formatPath(keys.slice(0, i + 1));
      if (kind === undefined) {
        this.fail(`Cannot use dotted key: '${path}' is already defined as a non-table value`, at);
      }
      if (kind !== 'dotted') {
        this.fail(
          `Cannot add keys to ${kind === 'inline' ? 'inline ' : ''}table '${path}' using dotted keys`,
          at
        );
      }
      table = existing as TomlTable;
    }
    const last = keys[keys.length - 1]!;
    if (hasOwn(table, last)) this.fail(`Duplicate key '${formatPath(keys)}'`, at);
    setOwn(table, last, value);
  }

  //---------------------------------------------------------------------------
  // Values
  //---------------------------------------------------------------------------

  private parseValue(): unknown {
    const { src } = this;
    switch (src[this.pos]) {
      case '"':
        return src.startsWith('"""', this.pos)
          ? this.parseMultilineBasicString()
          : this.parseBasicString();
      case "'":
        return src.startsWith("'''", this.pos)
          ? this.parseMultilineLiteralString()
          : this.parseLiteralString();
      case '[':
        return this.parseArray();
      case '{':
        return this.parseInlineTable();
      case 't':
        return this.parseKeyword('true', true);
      case 'f':
        return this.parseKeyword('false', false);
      case undefined:
        return this.fail('Expected a value but reached end of input');
      default:
        return this.parseNumberOrDate();
    }
  }

  private parseKeyword(word: string, value: boolean): boolean {
    if (!this.src.startsWith(word, this.pos))
      this.fail('Invalid value (booleans must be lowercase true/false)');
    this.pos += word.length;
    return value;
  }

  private scanToken(): void {
    while (this.pos < this.src.length && TOKEN_CHAR_RE.test(this.src[this.pos]!)) this.pos++;
  }

  private parseNumberOrDate(): unknown {
    const { src } = this;
    const start = this.pos;
    this.scanToken();
    let token = src.slice(start, this.pos);
    if (token === '')
      this.fail(`Unexpected character ${this.describe()} where a value was expected`);
    // A space may separate the date and time parts of a date-time.
    if (
      LOCAL_DATE_RE.test(token) &&
      src[this.pos] === ' ' &&
      /^\d{2}:/.test(src.slice(this.pos + 1, this.pos + 4))
    ) {
      this.pos++;
      this.scanToken();
      token = src.slice(start, this.pos);
    }
    return this.convertToken(token, start);
  }

  private convertToken(token: string, at: number): unknown {
    const dateTime = DATE_TIME_RE.exec(token);
    if (dateTime) return this.convertDateTime(token, dateTime, at);

    const time = LOCAL_TIME_RE.exec(token);
    if (time) {
      this.validateTime(Number(time[1]), Number(time[2]), Number(time[3]), at);
      return token;
    }

    if (SPECIAL_FLOAT_RE.test(token)) {
      const negative = token.startsWith('-');
      if (token.endsWith('nan')) return NaN;
      return negative ? -Infinity : Infinity;
    }

    if (HEX_RE.test(token) || OCT_RE.test(token) || BIN_RE.test(token) || DEC_INT_RE.test(token)) {
      return this.convertInteger(token.replace(/_/g, ''), at);
    }

    if (FLOAT_RE.test(token)) return Number(token.replace(/_/g, ''));

    // The token is not echoed: an unquoted value is often a secret (api_key = sk_...).
    return this.fail('Invalid value (strings must be quoted)', at);
  }

  private convertInteger(digits: string, at: number): number | bigint {
    const value = BigInt(digits);
    if (value < INT64_MIN || value > INT64_MAX) {
      this.fail(`Integer '${digits}' is outside the signed 64-bit range`, at);
    }
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber) ? asNumber : value;
  }

  private validateTime(hour: number, minute: number, second: number, at: number): void {
    // Seconds may be 60 to allow for leap seconds (RFC 3339).
    if (hour > 23 || minute > 59 || second > 60) this.fail('Invalid time', at);
  }

  private convertDateTime(token: string, m: RegExpExecArray, at: number): string | Date {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
      this.fail(`Invalid date '${token}'`, at);
    }
    if (m[4] === undefined) return token; // local date
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const second = Number(m[6]);
    this.validateTime(hour, minute, second, at);
    const offset = m[8];
    if (offset === undefined) return token; // local date-time

    let offsetMinutes = 0;
    if (offset !== 'Z' && offset !== 'z') {
      const offsetHour = Number(offset.slice(1, 3));
      const offsetMinute = Number(offset.slice(4, 6));
      if (offsetHour > 23 || offsetMinute > 59) this.fail(`Invalid time offset '${offset}'`, at);
      offsetMinutes = (offset.startsWith('-') ? -1 : 1) * (offsetHour * 60 + offsetMinute);
    }
    const millis = m[7] === undefined ? 0 : Number(m[7].slice(1, 4).padEnd(3, '0'));
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(hour, minute, second, millis);
    return new Date(date.getTime() - offsetMinutes * 60_000);
  }

  private parseArray(): unknown[] {
    this.enterNesting();
    this.pos++;
    const result: unknown[] = [];
    for (;;) {
      this.skipWhitespaceCommentsNewlines();
      if (this.src[this.pos] === ']') break;
      result.push(this.parseValue());
      this.skipWhitespaceCommentsNewlines();
      const ch = this.src[this.pos];
      if (ch === ',') {
        this.pos++;
        continue;
      }
      if (ch !== ']') this.fail(`Expected ',' or ']' in array but found ${this.describe()}`);
      break;
    }
    this.pos++;
    this.depth--;
    return result;
  }

  private parseInlineTable(): TomlTable {
    this.enterNesting();
    this.pos++;
    const table = this.newTable('inline');
    this.skipWhitespace();
    if (this.src[this.pos] !== '}') {
      for (;;) {
        this.parseKeyValue(table);
        this.skipWhitespace();
        const ch = this.src[this.pos];
        if (ch === ',') {
          this.pos++;
          this.skipWhitespace();
          if (this.src[this.pos] === '}')
            this.fail('Trailing comma is not allowed in inline tables');
          continue;
        }
        if (ch !== '}') {
          this.fail(
            `Expected ',' or '}' in inline table but found ${this.describe()} (inline tables must be on one line)`
          );
        }
        break;
      }
    }
    this.pos++;
    this.depth--;
    return table;
  }

  //---------------------------------------------------------------------------
  // Strings
  //---------------------------------------------------------------------------

  private parseEscape(): string {
    const at = this.pos;
    const ch = this.src[this.pos + 1];
    this.pos += 2;
    switch (ch) {
      case 'b':
        return '\b';
      case 't':
        return '\t';
      case 'n':
        return '\n';
      case 'f':
        return '\f';
      case 'r':
        return '\r';
      case '"':
        return '"';
      case '\\':
        return '\\';
      case 'u':
        return this.parseUnicodeEscape(4, at);
      case 'U':
        return this.parseUnicodeEscape(8, at);
      default:
        return this.fail(`Invalid escape sequence '\\${ch ?? ''}'`, at);
    }
  }

  private parseUnicodeEscape(length: number, at: number): string {
    const hex = this.src.slice(this.pos, this.pos + length);
    if (hex.length !== length || !/^[0-9A-Fa-f]+$/.test(hex)) {
      this.fail(`Invalid unicode escape: expected ${length} hex digits`, at);
    }
    const codePoint = parseInt(hex, 16);
    if (codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
      this.fail(`Invalid unicode escape: U+${hex.toUpperCase()} is not a Unicode scalar value`, at);
    }
    this.pos += length;
    return String.fromCodePoint(codePoint);
  }

  private checkStringChar(code: number): void {
    if (isControlChar(code)) {
      this.fail(
        `Control character U+${code.toString(16).toUpperCase().padStart(4, '0')} must be escaped`
      );
    }
  }

  private parseBasicString(): string {
    const { src } = this;
    const start = this.pos;
    this.pos++;
    let out = '';
    for (;;) {
      const code = src.charCodeAt(this.pos);
      if (this.pos >= src.length || code === 0x0a || code === 0x0d)
        this.fail('Unterminated string', start);
      if (code === 0x22) {
        this.pos++;
        return out;
      }
      if (code === 0x5c) {
        out += this.parseEscape();
        continue;
      }
      this.checkStringChar(code);
      out += src[this.pos];
      this.pos++;
    }
  }

  private parseLiteralString(): string {
    const { src } = this;
    const start = this.pos;
    this.pos++;
    for (;;) {
      const code = src.charCodeAt(this.pos);
      if (this.pos >= src.length || code === 0x0a || code === 0x0d)
        this.fail('Unterminated string', start);
      if (code === 0x27) {
        this.pos++;
        return src.slice(start + 1, this.pos - 1);
      }
      this.checkStringChar(code);
      this.pos++;
    }
  }

  /**
   * Consumes a run of quote characters inside a multi-line string. A run of
   * 3-5 quotes closes the string (up to two quotes before the delimiter are
   * content); shorter runs are plain content; longer runs are invalid.
   */
  private readQuoteRun(quote: string): { text: string; closed: boolean } {
    let count = 0;
    while (this.src[this.pos + count] === quote) count++;
    if (count < 3) {
      this.pos += count;
      return { text: quote.repeat(count), closed: false };
    }
    if (count > 5) this.fail(`Too many consecutive ${quote} characters in multi-line string`);
    this.pos += count;
    return { text: quote.repeat(count - 3), closed: true };
  }

  /** Handles a newline inside a multi-line string; returns false if not at one. */
  private readMultilineNewline(): boolean {
    if (this.consumeNewline()) return true;
    if (this.src[this.pos] === '\r') this.fail('Bare carriage return in string');
    return false;
  }

  private parseMultilineBasicString(): string {
    const { src } = this;
    const start = this.pos;
    this.pos += 3;
    this.consumeNewline(); // a newline right after the delimiter is trimmed
    let out = '';
    for (;;) {
      if (this.pos >= src.length) this.fail('Unterminated multi-line string', start);
      const ch = src[this.pos]!;
      if (ch === '"') {
        const run = this.readQuoteRun('"');
        out += run.text;
        if (run.closed) return out;
        continue;
      }
      if (ch === '\\') {
        let next = this.pos + 1;
        while (src[next] === ' ' || src[next] === '\t') next++;
        if (src[next] === '\n' || (src[next] === '\r' && src[next + 1] === '\n')) {
          // Line-ending backslash: trim all whitespace and newlines that follow.
          this.pos = next;
          this.skipWhitespaceAndNewlines();
        } else {
          out += this.parseEscape();
        }
        continue;
      }
      if (this.readMultilineNewline()) {
        out += '\n';
        continue;
      }
      this.checkStringChar(ch.charCodeAt(0));
      out += ch;
      this.pos++;
    }
  }

  private skipWhitespaceAndNewlines(): void {
    do {
      this.skipWhitespace();
    } while (this.consumeNewline());
  }

  private parseMultilineLiteralString(): string {
    const { src } = this;
    const start = this.pos;
    this.pos += 3;
    this.consumeNewline();
    let out = '';
    for (;;) {
      if (this.pos >= src.length) this.fail('Unterminated multi-line string', start);
      const ch = src[this.pos]!;
      if (ch === "'") {
        const run = this.readQuoteRun("'");
        out += run.text;
        if (run.closed) return out;
        continue;
      }
      if (this.readMultilineNewline()) {
        out += '\n';
        continue;
      }
      this.checkStringChar(ch.charCodeAt(0));
      out += ch;
      this.pos++;
    }
  }
}

//==============================================================================
// Serializer
//==============================================================================

function isPlainObject(value: unknown): value is TomlTable {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
  );
}

function isArrayOfTables(value: unknown): value is TomlTable[] {
  return Array.isArray(value) && value.length > 0 && value.every(isPlainObject);
}

function isOmitted(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    typeof value === 'function' ||
    typeof value === 'symbol'
  );
}

function formatNumber(value: number): string {
  if (Number.isNaN(value)) return 'nan';
  if (value === Infinity) return 'inf';
  if (value === -Infinity) return '-inf';
  if (Object.is(value, -0)) return '-0.0';
  const text = String(value);
  // Unsafe integers would parse back as bigint; emit them as floats instead.
  if (Number.isInteger(value) && !Number.isSafeInteger(value) && !text.includes('e'))
    return `${text}.0`;
  return text;
}

class TomlSerializer {
  private readonly blocks: string[] = [];
  private readonly stack = new Set<object>();

  serialize(root: TomlTable): string {
    this.writeTable(root, [], 'root');
    return this.blocks.length === 0 ? '' : `${this.blocks.join('\n\n')}\n`;
  }

  private enter(value: object): void {
    if (this.stack.has(value)) throw new TypeError('Cannot stringify a circular structure to TOML');
    this.stack.add(value);
  }

  private writeTable(table: TomlTable, path: string[], header: 'root' | 'table' | 'array'): void {
    this.enter(table);
    const values: string[] = [];
    const tables: Array<[string, TomlTable]> = [];
    const arrays: Array<[string, TomlTable[]]> = [];
    for (const key of Object.keys(table)) {
      const value = table[key];
      if (isOmitted(value)) continue;
      if (isPlainObject(value)) tables.push([key, value]);
      else if (isArrayOfTables(value)) arrays.push([key, value]);
      else values.push(`${formatKey(key)} = ${this.inlineValue(value)}`);
    }

    const hasChildren = tables.length > 0 || arrays.length > 0;
    if (header === 'array') {
      this.blocks.push([`[[${formatPath(path)}]]`, ...values].join('\n'));
    } else if (header === 'table' && (values.length > 0 || !hasChildren)) {
      this.blocks.push([`[${formatPath(path)}]`, ...values].join('\n'));
    } else if (values.length > 0) {
      this.blocks.push(values.join('\n'));
    }

    for (const [key, child] of tables) this.writeTable(child, [...path, key], 'table');
    for (const [key, elements] of arrays) {
      for (const element of elements) this.writeTable(element, [...path, key], 'array');
    }
    this.stack.delete(table);
  }

  private inlineValue(value: unknown): string {
    switch (typeof value) {
      case 'string':
        return quoteString(value);
      case 'number':
        return formatNumber(value);
      case 'boolean':
        return String(value);
      case 'bigint':
        if (value < INT64_MIN || value > INT64_MAX) {
          throw new TypeError(`Cannot stringify ${value}: outside the TOML 64-bit integer range`);
        }
        return String(value);
      default:
        break;
    }
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime()))
        throw new TypeError('Cannot stringify an invalid Date to TOML');
      return value.toISOString();
    }
    if (Array.isArray(value)) {
      this.enter(value);
      const items = value.map((item) => {
        if (isOmitted(item)) {
          throw new TypeError(
            `Cannot stringify ${item === null ? 'null' : typeof item} inside a TOML array`
          );
        }
        return this.inlineValue(item);
      });
      this.stack.delete(value);
      return `[${items.join(', ')}]`;
    }
    // Remaining values are plain objects (callers filter out omitted values).
    const table = value as TomlTable;
    this.enter(table);
    const entries = Object.keys(table)
      .filter((key) => !isOmitted(table[key]))
      .map((key) => `${formatKey(key)} = ${this.inlineValue(table[key])}`);
    this.stack.delete(table);
    return entries.length === 0 ? '{}' : `{ ${entries.join(', ')} }`;
  }
}

//==============================================================================
// Public parser
//==============================================================================

class TOMLParserImpl implements ConfigParser {
  public readonly format = 'toml';
  public readonly extensions = ['.toml'];
  public readonly priority = 60;

  /**
   * Parses a TOML v1.0.0 document.
   *
   * @throws ParseError with file, line and column on invalid input
   */
  parse(content: string, file: string): unknown {
    return new TomlDocumentParser(content, file).parse();
  }

  /**
   * Serializes a plain object to TOML.
   *
   * @throws TypeError when the root is not a plain object or a value cannot be represented
   */
  stringify(data: unknown): string {
    if (!isPlainObject(data)) {
      throw new TypeError('TOML root must be a plain object (table)');
    }
    return new TomlSerializer().serialize(data);
  }
}

export const tomlParser = new TOMLParserImpl();
export default tomlParser;
