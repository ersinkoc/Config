/**
 * Zero-dependency YAML parser and serializer for configuration files.
 *
 * Supported subset (YAML 1.2):
 * - Block mappings and sequences with arbitrary nesting, including the compact
 *   forms `- key: value` and `- - item`, and sequences indented at the same
 *   level as their parent key.
 * - Flow collections (`[a, b]`, `{a: 1}`), nested and spanning several lines.
 * - Plain, single-quoted and double-quoted scalars (all YAML escape sequences),
 *   including multi-line scalars with line folding.
 * - Literal (`|`) and folded (`>`) block scalars with chomping (`-`, `+`) and
 *   explicit indentation indicators.
 * - Core schema resolution: null (`null`, `~`, empty), booleans (`true` /
 *   `false` only; `yes` / `no` stay strings), integers (decimal, `0x`, `0o`),
 *   floats, `.inf` and `.nan`.
 * - Comments, anchors (`&a`), aliases (`*a`), merge keys (`<<`), the standard
 *   tags `!!str`, `!!int`, `!!float`, `!!bool`, `!!null` (other tags are
 *   ignored), directives (`%YAML`, ignored) and document markers (`---`, `...`).
 *
 * Behaviour notes and deliberate limitations:
 * - A file may contain a single document. An empty document parses to `{}`;
 *   a second non-empty document throws a ParseError.
 * - Mapping keys are always strings. Plain keys keep their literal text
 *   (`1: a` gives key "1", `~: a` gives key "~"). Complex keys (`? key`,
 *   collections as keys) are not supported.
 * - Duplicate keys and tab indentation are errors.
 * - Aliases produce deep copies of the anchored value (so mutating one does not
 *   affect another). The total number of nodes produced through aliases is
 *   capped to stop "billion laughs" style inputs.
 * - Node properties (anchors and tags) must be on the same line as the
 *   indicator they belong to (`key: &a`, `- &a value`).
 * - Keys such as `__proto__` are stored as own properties and never modify
 *   any prototype.
 */

import type { ConfigParser } from '../types.js';
import { ParseError } from '../errors.js';

//==============================================================================
// Constants and character helpers
//==============================================================================

/** Maximum number of nodes that aliases may produce in one document. */
const MAX_ALIAS_NODES = 100_000;

/** Maximum nesting depth of collections. */
const MAX_DEPTH = 500;

const MERGE_KEY = '<<';

/** Characters that can never start a plain scalar. */
const INDICATORS = new Set([
  ',',
  '[',
  ']',
  '{',
  '}',
  '#',
  '&',
  '*',
  '!',
  '|',
  '>',
  "'",
  '"',
  '%',
  '@',
  '`',
]);

/** Characters that terminate plain scalars inside flow collections. */
const FLOW_INDICATORS = new Set([',', '[', ']', '{', '}']);

const SIMPLE_ESCAPES = new Map<string, string>([
  ['0', '\0'],
  ['a', '\x07'],
  ['b', '\b'],
  ['t', '\t'],
  ['\t', '\t'],
  ['n', '\n'],
  ['v', '\v'],
  ['f', '\f'],
  ['r', '\r'],
  ['e', '\x1b'],
  [' ', ' '],
  ['"', '"'],
  ['/', '/'],
  ['\\', '\\'],
  ['N', '\u0085'],
  ['_', '\u00a0'],
  ['L', '\u2028'],
  ['P', '\u2029'],
]);

const HEX_ESCAPE_LENGTHS = new Map<string, number>([
  ['x', 2],
  ['u', 4],
  ['U', 8],
]);

const NULL_RE = /^(?:~|null|Null|NULL)$/;
const TRUE_RE = /^(?:true|True|TRUE)$/;
const FALSE_RE = /^(?:false|False|FALSE)$/;
const NUMBER_RE = /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?$/;
const OCT_RE = /^0o[0-7]+$/;
const HEX_RE = /^0x[0-9a-fA-F]+$/;
const INF_RE = /^[-+]?\.(?:inf|Inf|INF)$/;
const NAN_RE = /^\.(?:nan|NaN|NAN)$/;

function isBlank(c: string | undefined): c is ' ' | '\t' {
  return c === ' ' || c === '\t';
}

function isBlankOrEnd(c: string | undefined): c is ' ' | '\t' | '\n' | undefined {
  return c === undefined || c === ' ' || c === '\t' || c === '\n';
}

/** Characters allowed in anchor, alias and tag names. */
function isNameChar(c: string | undefined): boolean {
  return !isBlankOrEnd(c) && !FLOW_INDICATORS.has(c);
}

/** Whether `c` (followed by `next`) may start a plain scalar. */
function canStartPlain(c: string | undefined, next: string | undefined, flow: boolean): boolean {
  if (isBlankOrEnd(c) || INDICATORS.has(c)) return false;
  if (c === '-' || c === '?' || c === ':') {
    return !isBlankOrEnd(next) && !(flow && FLOW_INDICATORS.has(next));
  }
  return true;
}

/** Resolves a plain scalar according to the YAML 1.2 core schema. */
function resolvePlain(raw: string): unknown {
  if (raw === '' || NULL_RE.test(raw)) return null;
  if (TRUE_RE.test(raw)) return true;
  if (FALSE_RE.test(raw)) return false;
  if (NUMBER_RE.test(raw)) return Number(raw);
  if (OCT_RE.test(raw)) return parseInt(raw.slice(2), 8);
  if (HEX_RE.test(raw)) return parseInt(raw.slice(2), 16);
  if (INF_RE.test(raw)) return raw.startsWith('-') ? -Infinity : Infinity;
  if (NAN_RE.test(raw)) return NaN;
  return raw;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/** Defines an own enumerable property; safe for keys such as `__proto__`. */
function setOwn(obj: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
}

/** Folds the content lines of a `>` block scalar ('' marks an empty line). */
function foldLines(lines: string[]): string {
  let out = '';
  let empties = 0;
  let first = true;
  let prevMoreIndented = false;
  for (const line of lines) {
    if (line === '') {
      empties++;
      continue;
    }
    const moreIndented = isBlank(line[0]);
    if (first) out += '\n'.repeat(empties);
    else if (moreIndented || prevMoreIndented) out += '\n'.repeat(empties + 1);
    else out += empties === 0 ? ' ' : '\n'.repeat(empties);
    out += line;
    empties = 0;
    first = false;
    prevMoreIndented = moreIndented;
  }
  return out;
}

//==============================================================================
// Parser
//==============================================================================

interface NodeProperties {
  anchor?: string;
  tag?: string;
}

/** Where a node appears: document root, mapping value or sequence entry. */
type NodeContext = 'doc' | 'map' | 'seq';

interface MappingState {
  map: Record<string, unknown>;
  keys: Set<string>;
  merged: boolean;
  size: number;
}

interface FlowNode {
  value: unknown;
  /** Scalar text usable as a mapping key (undefined for collections and aliases). */
  key?: string;
  plain: boolean;
}

/**
 * Recursive-descent YAML reader working directly on the source text.
 *
 * Convention: block-level parse methods return with `pos` either in the middle
 * of a line (after inline content) or at the start of a line; `endLine()`
 * finishes the current line and skips blank and comment-only lines.
 */
class YamlReader {
  private readonly src: string;
  private pos = 0;
  private depth = 0;
  private aliasNodes = 0;
  private readonly anchors = new Map<string, unknown>();
  /** Node counts of collections, used to bound alias expansion. */
  private readonly sizes = new WeakMap<object, number>();

  constructor(
    content: string,
    private readonly file: string
  ) {
    let src = content.replace(/\r\n?/g, '\n');
    if (src.startsWith('\uFEFF')) src = src.slice(1);
    if (src !== '' && !src.endsWith('\n')) src += '\n';
    this.src = src;
  }

  /** Parses the whole stream and returns the (single) document's value. */
  parse(): unknown {
    this.skipBlankLines();
    while (this.peek() === '%') {
      this.pos = this.lineEnd(this.pos) + 1;
      this.skipBlankLines();
    }

    let result: unknown = {};
    if (this.atMarker('---')) {
      this.pos += 3;
      if (!this.consumeEmptyDocument()) {
        result = this.parseNode(-1, 'doc');
        this.endLine();
      }
    } else if (this.currentIndent() >= 0) {
      result = this.parseNode(-1, 'doc');
      this.endLine();
    }

    while (this.pos < this.src.length) {
      const at = this.pos;
      if (this.atMarker('...')) {
        this.pos += 3;
        this.endLine();
      } else if (this.atMarker('---')) {
        this.pos += 3;
        if (!this.consumeEmptyDocument()) {
          throw this.error('multiple documents in one file are not supported', at);
        }
      } else {
        throw this.error('unexpected content after the end of the root node', at);
      }
    }
    return result;
  }

  //----------------------------------------------------------------------------
  // Low-level helpers
  //----------------------------------------------------------------------------

  private error(message: string, at: number = this.pos): ParseError {
    const before = this.src.slice(0, Math.min(at, this.src.length));
    const line = before.split('\n').length;
    const column = before.length - before.lastIndexOf('\n');
    return new ParseError(
      `YAML parse error: ${message} (line ${line}, column ${column})`,
      this.file,
      line,
      column
    );
  }

  private peek(offset = 0): string | undefined {
    return this.src[this.pos + offset];
  }

  private atLineStart(): boolean {
    return this.pos === 0 || this.src[this.pos - 1] === '\n';
  }

  private lineEnd(from: number): number {
    return this.src.indexOf('\n', from);
  }

  private column(): number {
    return this.pos - (this.src.lastIndexOf('\n', this.pos - 1) + 1);
  }

  private isMarkerAt(i: number): boolean {
    const marker = this.src.slice(i, i + 3);
    return (marker === '---' || marker === '...') && isBlankOrEnd(this.src[i + 3]);
  }

  /** At a line start: whether the line is the given document marker. */
  private atMarker(marker: '---' | '...'): boolean {
    return this.src.startsWith(marker, this.pos) && this.isMarkerAt(this.pos);
  }

  private isSeqEntryAt(i: number): boolean {
    return this.src[i] === '-' && isBlankOrEnd(this.src[i + 1]);
  }

  private skipInlineSpace(): void {
    while (isBlank(this.peek())) this.pos++;
  }

  private atLineEndOrComment(): boolean {
    const c = this.peek();
    return c === undefined || c === '\n' || c === '#';
  }

  /** At a line start: skips blank and comment-only lines. */
  private skipBlankLines(): void {
    while (this.pos < this.src.length) {
      let i = this.pos;
      while (isBlank(this.src[i])) i++;
      const c = this.src[i];
      if (c === '#') i = this.lineEnd(i);
      else if (c !== '\n') return;
      this.pos = i + 1;
    }
  }

  /** Finishes the current line (trailing blanks and comment), then skips blank lines. */
  private endLine(): void {
    if (!this.atLineStart()) {
      this.skipInlineSpace();
      const c = this.peek();
      if (c === '#') {
        if (!isBlank(this.src[this.pos - 1])) {
          throw this.error('a comment must be separated from other tokens by whitespace');
        }
        this.pos = this.lineEnd(this.pos);
      } else if (c !== '\n') {
        throw this.error(
          c === ':'
            ? 'unexpected ":" (mapping values are not allowed in this context)'
            : `unexpected content "${c}"`
        );
      }
      this.pos++;
    }
    this.skipBlankLines();
  }

  /**
   * At a line start: returns the indentation of the current line, or -1 at the
   * end of input or on a document marker. Tabs in indentation are rejected.
   */
  private currentIndent(): number {
    if (this.pos >= this.src.length || this.isMarkerAt(this.pos)) return -1;
    let i = this.pos;
    while (this.src[i] === ' ') i++;
    if (this.src[i] === '\t') throw this.error('tabs are not allowed for indentation', i);
    return i - this.pos;
  }

  /** After `---`: consumes the rest of an empty document, returning whether it was empty. */
  private consumeEmptyDocument(): boolean {
    const start = this.pos;
    this.skipInlineSpace();
    if (this.atLineEndOrComment()) {
      this.endLine();
      if (this.currentIndent() === -1) return true;
    }
    this.pos = start;
    return false;
  }

  private enter(): void {
    if (++this.depth > MAX_DEPTH)
      throw this.error(`maximum nesting depth of ${MAX_DEPTH} exceeded`);
  }

  private sizeOf(value: unknown): number {
    return typeof value === 'object' && value !== null ? (this.sizes.get(value) ?? 1) : 1;
  }

  //----------------------------------------------------------------------------
  // Block structure
  //----------------------------------------------------------------------------

  /**
   * Parses the node that follows an indicator (`key:`, `-`, `---`) on the
   * current line, or the root node at the start of a line.
   */
  private parseNode(parentIndent: number, ctx: NodeContext): unknown {
    this.skipInlineSpace();
    const at = this.pos;
    const props = this.parseProperties();
    let value: unknown;
    if (this.atLineEndOrComment()) {
      this.endLine();
      const indent = this.currentIndent();
      if (indent > parentIndent) {
        this.pos += indent;
        value = this.parseContent(parentIndent, indent, true, props.tag);
      } else if (indent === parentIndent && ctx === 'map' && this.isSeqEntryAt(this.pos + indent)) {
        this.pos += indent;
        value = this.parseBlockSequence(indent);
      } else {
        value = this.scalar('', true, props.tag, at);
      }
    } else {
      value = this.parseContent(parentIndent, this.column(), ctx !== 'map', props.tag);
    }
    return this.register(props, value);
  }

  /**
   * Parses node content starting at `pos` (column `col`). `compact` allows a
   * block sequence or mapping to start here.
   */
  private parseContent(
    parentIndent: number,
    col: number,
    compact: boolean,
    tag: string | undefined
  ): unknown {
    const at = this.pos;
    const c = this.peek();
    if (compact && this.isSeqEntryAt(this.pos)) return this.parseBlockSequence(col);
    if (compact && this.implicitKeyAhead()) return this.parseBlockMapping(col);
    if (c === '|' || c === '>')
      return this.scalar(this.readBlockScalar(parentIndent), false, tag, at);
    if (c === '[' || c === '{') return this.parseFlowCollection();
    if (c === '"' || c === "'") return this.scalar(this.readQuoted(), false, tag, at);
    if (c === '*') return this.parseAlias();
    return this.scalar(this.readPlain(parentIndent, false), true, tag, at);
  }

  /** Whether the current line, from `pos`, starts with `key:` (plain or quoted key). */
  private implicitKeyAhead(): boolean {
    const src = this.src;
    let i = this.pos;
    const c = src[i];
    if (c === '"' || c === "'") {
      i = this.quotedEndOnLine(i);
      if (i < 0) return false;
      while (isBlank(src[i])) i++;
      return src[i] === ':' && isBlankOrEnd(src[i + 1]);
    }
    if (!canStartPlain(c, src[i + 1], false)) return false;
    for (; src[i] !== '\n'; i++) {
      if (src[i] === ':' && isBlankOrEnd(src[i + 1])) return true;
      if (src[i] === '#' && isBlank(src[i - 1])) return false;
    }
    return false;
  }

  /** Returns the index just after a quoted scalar starting at `i`, or -1 if it spans lines. */
  private quotedEndOnLine(i: number): number {
    const src = this.src;
    const quote = src[i];
    for (i++; ; i++) {
      const c = src[i];
      if (c === '\n') return -1;
      if (c === '\\' && quote === '"') {
        if (src[i + 1] === '\n') return -1;
        i++;
      } else if (c === quote) {
        if (quote === '"' || src[i + 1] !== "'") return i + 1;
        i++; // '' (escaped single quote)
      }
    }
  }

  private parseBlockMapping(indent: number): Record<string, unknown> {
    this.enter();
    const state: MappingState = { map: {}, keys: new Set(), merged: false, size: 1 };
    for (;;) {
      const keyAt = this.pos;
      const c = this.peek();
      const quoted = c === '"' || c === "'";
      const key = quoted ? this.readQuoted() : this.readPlainLine(false);
      this.skipInlineSpace();
      this.pos++; // ':' (guaranteed by implicitKeyAhead)
      const value = this.parseNode(indent, 'map');
      this.endLine();
      this.addEntry(state, key, !quoted, value, keyAt);

      const next = this.currentIndent();
      if (next < indent) break;
      if (next > indent) throw this.error('bad indentation of a mapping entry', this.pos + next);
      this.pos += next;
      if (!this.implicitKeyAhead()) {
        throw this.error(
          this.isSeqEntryAt(this.pos)
            ? 'unexpected sequence entry inside a mapping'
            : 'expected a mapping entry ("key: value")'
        );
      }
    }
    this.depth--;
    this.sizes.set(state.map, state.size);
    return state.map;
  }

  private parseBlockSequence(indent: number): unknown[] {
    this.enter();
    const seq: unknown[] = [];
    let size = 1;
    for (;;) {
      this.pos++; // '-'
      const item = this.parseNode(indent, 'seq');
      this.endLine();
      seq.push(item);
      size += this.sizeOf(item);

      const next = this.currentIndent();
      if (next > indent) throw this.error('bad indentation of a sequence entry', this.pos + next);
      if (next < indent || !this.isSeqEntryAt(this.pos + next)) break;
      this.pos += next;
    }
    this.depth--;
    this.sizes.set(seq, size);
    return seq;
  }

  /** Adds a key/value pair to a mapping, handling merge keys and duplicates. */
  private addEntry(
    state: MappingState,
    key: string,
    mergeable: boolean,
    value: unknown,
    at: number
  ): void {
    if (mergeable && key === MERGE_KEY) {
      if (state.merged) throw this.error('duplicate merge key "<<"', at);
      state.merged = true;
      const sources = Array.isArray(value) ? value : [value];
      for (const source of sources) {
        if (!isPlainObject(source)) {
          throw this.error('merge key "<<" requires a mapping or a sequence of mappings', at);
        }
        for (const k of Object.keys(source)) {
          if (!hasOwn(state.map, k)) setOwn(state.map, k, source[k]);
        }
      }
    } else {
      if (state.keys.has(key)) throw this.error(`duplicate mapping key "${key}"`, at);
      state.keys.add(key);
      setOwn(state.map, key, value);
    }
    state.size += this.sizeOf(value);
  }

  //----------------------------------------------------------------------------
  // Node properties, aliases and tags
  //----------------------------------------------------------------------------

  private parseProperties(): NodeProperties {
    const props: NodeProperties = {};
    for (;;) {
      const c = this.peek();
      if (c !== '&' && c !== '!') return props;
      const at = this.pos;
      const kind = c === '&' ? 'anchor' : 'tag';
      if (props[kind] !== undefined) throw this.error(`a node may have only one ${kind}`, at);
      const name = this.readPropertyName();
      if (kind === 'anchor' && name === '') throw this.error('anchor name must not be empty', at);
      props[kind] = kind === 'anchor' ? name : `!${name}`;
      this.skipInlineSpace();
    }
  }

  /** Reads the name following `&`, `*` or `!`. */
  private readPropertyName(): string {
    const start = ++this.pos;
    while (isNameChar(this.peek())) this.pos++;
    return this.src.slice(start, this.pos);
  }

  private register(props: NodeProperties, value: unknown): unknown {
    if (props.anchor !== undefined) this.anchors.set(props.anchor, value);
    return value;
  }

  private parseAlias(): unknown {
    const at = this.pos;
    const name = this.readPropertyName();
    if (!this.anchors.has(name)) throw this.error(`unknown alias "*${name}"`, at);
    const target = this.anchors.get(name);
    this.aliasNodes += this.sizeOf(target);
    if (this.aliasNodes > MAX_ALIAS_NODES) {
      throw this.error(
        `aliases expand to more than ${MAX_ALIAS_NODES} nodes (possible "billion laughs" input)`,
        at
      );
    }
    return this.clone(target);
  }

  private clone(value: unknown): unknown {
    if (typeof value !== 'object' || value === null) return value;
    let copy: unknown[] | Record<string, unknown>;
    if (Array.isArray(value)) {
      copy = value.map((item) => this.clone(item));
    } else {
      const obj: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) setOwn(obj, k, this.clone(v));
      copy = obj;
    }
    this.sizes.set(copy, this.sizeOf(value));
    return copy;
  }

  /** Builds a scalar value from its text, honouring standard tags. */
  private scalar(text: string, plain: boolean, tag: string | undefined, at: number): unknown {
    if (tag === undefined) return plain ? resolvePlain(text) : text;
    if (tag === '!' || tag === '!!str') return text;
    const resolved = resolvePlain(text);
    switch (tag) {
      case '!!int':
        if (Number.isInteger(resolved)) return resolved;
        break;
      case '!!float':
        if (typeof resolved === 'number') return resolved;
        break;
      case '!!bool':
        if (typeof resolved === 'boolean') return resolved;
        break;
      case '!!null':
        if (resolved === null) return null;
        break;
      default:
        // Unknown and application-specific tags are ignored.
        return plain ? resolved : text;
    }
    throw this.error(`cannot resolve "${text}" as ${tag}`, at);
  }

  //----------------------------------------------------------------------------
  // Scalars
  //----------------------------------------------------------------------------

  /**
   * Reads a plain scalar. In block context continuation lines must be indented
   * more than `parentIndent`; line breaks are folded.
   */
  private readPlain(parentIndent: number, flow: boolean): string {
    const c = this.peek();
    if (!canStartPlain(c, this.peek(1), flow)) {
      if (c === '-') throw this.error('block sequence entries are not allowed in this context');
      if (c === '?') throw this.error('explicit mapping keys ("? ") are not supported');
      throw this.error(`unexpected character "${c}"`);
    }
    let text = this.readPlainLine(flow);
    for (;;) {
      const end = this.pos;
      let i = end;
      while (isBlank(this.src[i])) i++;
      if (this.src[i] !== '\n') break;

      // Look for a continuation line, counting empty lines on the way.
      let breaks = 0;
      let next = -1;
      for (let j = i + 1; j < this.src.length; ) {
        let k = j;
        while (this.src[k] === ' ') k++;
        const indent = k - j;
        while (isBlank(this.src[k])) k++;
        if (this.src[k] === '\n') {
          breaks++;
          j = k + 1;
          continue;
        }
        if (this.src[k] !== '#' && (flow || indent > parentIndent) && !this.isMarkerAt(j)) next = k;
        break;
      }
      if (next < 0) break;

      this.pos = next;
      const more = this.readPlainLine(flow);
      if (more === '') {
        this.pos = end;
        break;
      }
      text += (breaks === 0 ? ' ' : '\n'.repeat(breaks)) + more;
    }
    return text;
  }

  /** Reads plain scalar text up to the end of the current line or a terminator. */
  private readPlainLine(flow: boolean): string {
    const start = this.pos;
    let end = start;
    for (let c = this.peek(); c !== undefined && c !== '\n'; c = this.peek()) {
      if (c === ':') {
        const n = this.peek(1);
        if (isBlankOrEnd(n) || (flow && FLOW_INDICATORS.has(n))) break;
      } else if (c === '#') {
        if (isBlank(this.src[this.pos - 1])) break;
      } else if (flow && FLOW_INDICATORS.has(c)) {
        break;
      }
      this.pos++;
      if (!isBlank(c)) end = this.pos;
    }
    this.pos = end;
    return this.src.slice(start, end);
  }

  private readQuoted(): string {
    const start = this.pos;
    const quote = this.src.charAt(this.pos++);
    let out = '';
    let trailingBlanks = -1; // start of unescaped trailing whitespace in `out`
    for (;;) {
      const c = this.peek();
      if (c === undefined) {
        throw this.error(
          `unterminated ${quote === '"' ? 'double' : 'single'}-quoted string`,
          start
        );
      }
      this.pos++;
      if (c === quote) {
        if (quote === "'" && this.peek() === "'") {
          out += "'";
          this.pos++;
          trailingBlanks = -1;
          continue;
        }
        return out;
      }
      if (c === '\n') {
        if (trailingBlanks >= 0) out = out.slice(0, trailingBlanks);
        trailingBlanks = -1;
        out += this.foldQuotedBreak();
      } else if (c === '\\' && quote === '"') {
        out += this.readEscape();
        trailingBlanks = -1;
      } else {
        if (!isBlank(c)) trailingBlanks = -1;
        else if (trailingBlanks < 0) trailingBlanks = out.length;
        out += c;
      }
    }
  }

  /** Folds a line break inside a quoted scalar; `pos` is just after the break. */
  private foldQuotedBreak(): string {
    let breaks = 0;
    for (;;) {
      const lineStart = this.pos;
      this.skipInlineSpace();
      if (this.pos === lineStart && this.isMarkerAt(lineStart)) {
        throw this.error('document marker inside a quoted scalar');
      }
      if (this.peek() !== '\n') return breaks === 0 ? ' ' : '\n'.repeat(breaks);
      this.pos++;
      breaks++;
    }
  }

  /** Reads an escape sequence; `pos` is just after the backslash. */
  private readEscape(): string {
    const at = this.pos - 1;
    const c = this.src.charAt(this.pos++);
    if (c === '\n') {
      // Escaped line break: join lines without a space; following empty lines are kept.
      let breaks = '';
      this.skipInlineSpace();
      while (this.peek() === '\n') {
        this.pos++;
        breaks += '\n';
        this.skipInlineSpace();
      }
      return breaks;
    }
    const simple = SIMPLE_ESCAPES.get(c);
    if (simple !== undefined) return simple;
    const length = HEX_ESCAPE_LENGTHS.get(c);
    const hex = length === undefined ? '' : this.src.slice(this.pos, this.pos + length);
    if (length === undefined || hex.length !== length || !/^[0-9a-fA-F]+$/.test(hex)) {
      throw this.error(`invalid escape sequence "\\${c}${hex}"`, at);
    }
    const code = parseInt(hex, 16);
    if (code > 0x10ffff) throw this.error(`invalid Unicode code point "\\${c}${hex}"`, at);
    this.pos += length;
    return String.fromCodePoint(code);
  }

  /** Reads a `|` or `>` block scalar; returns with `pos` at a line start. */
  private readBlockScalar(parentIndent: number): string {
    const literal = this.peek() === '|';
    this.pos++;
    let chomp = '';
    let explicitIndent = 0;
    for (;;) {
      const c = this.src.charAt(this.pos);
      if ((c === '-' || c === '+') && chomp === '') chomp = c;
      else if (c >= '1' && c <= '9' && explicitIndent === 0) explicitIndent = Number(c);
      else break;
      this.pos++;
    }
    if (!isBlankOrEnd(this.peek())) throw this.error('invalid block scalar header');
    this.skipInlineSpace();
    if (this.peek() === '#') this.pos = this.lineEnd(this.pos);
    else if (this.peek() !== '\n') throw this.error('unexpected content after block scalar header');
    this.pos++;

    let indent: number;
    if (explicitIndent > 0) {
      indent = Math.max(parentIndent, 0) + explicitIndent;
    } else {
      // Auto-detect from the first non-empty line.
      let detected = 0;
      for (let i = this.pos; i < this.src.length; ) {
        let k = i;
        while (this.src[k] === ' ') k++;
        let e = k;
        while (isBlank(this.src[e])) e++;
        if (this.src[e] !== '\n') {
          detected = k - i;
          break;
        }
        i = e + 1;
      }
      indent = Math.max(detected, parentIndent + 1);
    }

    const lines: string[] = [];
    while (this.pos < this.src.length && !this.isMarkerAt(this.pos)) {
      const end = this.lineEnd(this.pos);
      const line = this.src.slice(this.pos, end);
      let spaces = 0;
      while (line[spaces] === ' ') spaces++;
      if (spaces >= indent) lines.push(line.slice(indent));
      else if (/^[ \t]*$/.test(line)) lines.push('');
      else break;
      this.pos = end + 1;
    }

    let contentEnd = lines.length;
    while (contentEnd > 0 && lines[contentEnd - 1] === '') contentEnd--;
    const content = lines.slice(0, contentEnd);
    const text = literal ? content.join('\n') : foldLines(content);
    if (chomp === '-') return text;
    if (chomp === '+')
      return text + '\n'.repeat(lines.length - contentEnd + (contentEnd > 0 ? 1 : 0));
    return contentEnd > 0 ? `${text}\n` : text;
  }

  //----------------------------------------------------------------------------
  // Flow collections
  //----------------------------------------------------------------------------

  private parseFlowCollection(): unknown {
    this.enter();
    const start = this.pos;
    const isSeq = this.src.charAt(this.pos++) === '[';
    const close = isSeq ? ']' : '}';
    const seq: unknown[] = [];
    const state: MappingState = { map: {}, keys: new Set(), merged: false, size: 1 };
    let seqSize = 1;
    for (;;) {
      this.skipFlowSpace(start);
      if (this.peek() === close) {
        this.pos++;
        break;
      }
      const entryAt = this.pos;
      const first = this.parseFlowNode(start);
      this.skipFlowSpace(start);
      let isPair = false;
      let value: unknown = null;
      if (this.peek() === ':') {
        isPair = true;
        this.pos++;
        this.skipFlowSpace(start);
        const n = this.peek();
        if (n !== ',' && n !== close) {
          value = this.parseFlowNode(start).value;
          this.skipFlowSpace(start);
        }
      }

      if (isSeq && !isPair) {
        seq.push(first.value);
        seqSize += this.sizeOf(first.value);
      } else {
        if (first.key === undefined)
          throw this.error('complex mapping keys are not supported', entryAt);
        if (isSeq) {
          // `[key: value]` is a sequence containing a single-pair mapping.
          const pair: MappingState = { map: {}, keys: new Set(), merged: false, size: 1 };
          this.addEntry(pair, first.key, first.plain, value, entryAt);
          this.sizes.set(pair.map, pair.size);
          seq.push(pair.map);
          seqSize += pair.size;
        } else {
          this.addEntry(state, first.key, first.plain, value, entryAt);
        }
      }

      const sep = this.peek();
      if (sep === ',') this.pos++;
      else if (sep !== close) throw this.error(`expected "," or "${close}" in flow collection`);
    }
    this.depth--;
    if (isSeq) {
      this.sizes.set(seq, seqSize);
      return seq;
    }
    this.sizes.set(state.map, state.size);
    return state.map;
  }

  private parseFlowNode(openAt: number): FlowNode {
    const at = this.pos;
    const props = this.parseProperties();
    this.skipFlowSpace(openAt);
    const c = this.peek();
    let node: FlowNode;
    if (c === '[' || c === '{') {
      node = { value: this.parseFlowCollection(), plain: false };
    } else if (c === '"' || c === "'") {
      const text = this.readQuoted();
      node = { value: this.scalar(text, false, props.tag, at), key: text, plain: false };
    } else if (c === '*') {
      node = { value: this.parseAlias(), plain: false };
    } else {
      const text = this.readPlain(-1, true);
      node = { value: this.scalar(text, true, props.tag, at), key: text, plain: true };
    }
    this.register(props, node.value);
    return node;
  }

  /** Skips whitespace, line breaks and comments inside a flow collection. */
  private skipFlowSpace(openAt: number): void {
    for (;;) {
      const c = this.peek();
      if (c === undefined) throw this.error('unterminated flow collection', openAt);
      if (c === '#') {
        if (!isBlankOrEnd(this.src[this.pos - 1])) {
          throw this.error('a comment must be separated from other tokens by whitespace');
        }
        this.pos = this.lineEnd(this.pos);
      } else if (isBlankOrEnd(c)) {
        this.pos++;
      } else {
        return;
      }
    }
  }
}

//==============================================================================
// Serializer
//==============================================================================

type Rendered =
  | { kind: 'inline'; text: string }
  | { kind: 'scalar'; head: string; lines: string[] }
  | { kind: 'block'; lines: string[] };

/** Strings that other YAML parsers (YAML 1.1) would not read as strings. */
const AMBIGUOUS_RE =
  /^(?:y|yes|n|no|on|off|=)$|^[-+]?(?:0b[01_]+|0x[0-9a-f_]+|[0-9][0-9_]*(?::[0-5]?[0-9])*(?:\.[0-9_]*)?(?:e[-+]?[0-9]+)?)$|^[-+]?\.(?:inf|nan)$|^\d{4}-\d\d?-\d\d?/i;

const UNSAFE_START_RE = /^[-?:,[\]{}#&*!|>'"%@`]/;

function hasControlChars(s: string, allowLineBreaks: boolean): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (allowLineBreaks && (code === 0x0a || code === 0x09)) continue;
    if (
      code < 0x20 ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x2028 ||
      code === 0x2029 ||
      code === 0xfeff
    ) {
      return true;
    }
  }
  return false;
}

/** Whether a string can be written as a plain scalar and read back unchanged. */
function isPlainSafe(s: string): boolean {
  return (
    s !== '' &&
    s === s.trim() &&
    resolvePlain(s) === s &&
    !AMBIGUOUS_RE.test(s) &&
    !UNSAFE_START_RE.test(s) &&
    !/: | #|:$/.test(s) &&
    !s.startsWith('...') &&
    !hasControlChars(s, false)
  );
}

function quoteString(s: string): string {
  return JSON.stringify(s).replace(
    /[\u007f-\u009f\u2028\u2029\uFEFF]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}

/** Whether a multi-line string can be written as a literal block scalar. */
function isBlockFriendly(s: string): boolean {
  return s.includes('\n') && /^\S/.test(s) && !hasControlChars(s, true) && !/^[ \t]+$/m.test(s);
}

function renderString(s: string, indent: number): Rendered {
  if (!isBlockFriendly(s)) return { kind: 'inline', text: isPlainSafe(s) ? s : quoteString(s) };
  const body = s.replace(/\n+$/, '');
  const trailing = s.length - body.length;
  const pad = ' '.repeat(indent);
  const lines = body.split('\n').map((line) => (line === '' ? '' : pad + line));
  for (let i = 1; i < trailing; i++) lines.push('');
  const chomp = trailing === 0 ? '-' : trailing === 1 ? '' : '+';
  return { kind: 'scalar', head: `|${chomp}`, lines };
}

function renderNumber(n: number): string {
  if (Number.isNaN(n)) return '.nan';
  if (n === Infinity) return '.inf';
  if (n === -Infinity) return '-.inf';
  if (Object.is(n, -0)) return '-0';
  return String(n);
}

function isSerializable(value: unknown): boolean {
  return value !== undefined && typeof value !== 'function' && typeof value !== 'symbol';
}

function renderValue(input: unknown, indent: number, seen: Set<object>): Rendered {
  let value = input;
  if (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { toJSON?: unknown }).toJSON === 'function'
  ) {
    value = (value as { toJSON(): unknown }).toJSON();
  }
  if (typeof value === 'string') return renderString(value, indent);
  if (typeof value === 'number') return { kind: 'inline', text: renderNumber(value) };
  if (typeof value === 'boolean' || typeof value === 'bigint')
    return { kind: 'inline', text: String(value) };
  if (typeof value !== 'object' || value === null) return { kind: 'inline', text: 'null' };

  if (seen.has(value)) throw new TypeError('Cannot convert a circular structure to YAML');
  let rendered: Rendered;
  if (Array.isArray(value)) {
    seen.add(value);
    rendered =
      value.length === 0
        ? { kind: 'inline', text: '[]' }
        : { kind: 'block', lines: renderSequence(value, indent, seen) };
  } else {
    seen.add(value);
    const entries = Object.entries(value).filter(([, v]) => isSerializable(v));
    rendered =
      entries.length === 0
        ? { kind: 'inline', text: '{}' }
        : { kind: 'block', lines: renderMapping(entries, indent, seen) };
  }
  seen.delete(value);
  return rendered;
}

function renderMapping(entries: [string, unknown][], indent: number, seen: Set<object>): string[] {
  const pad = ' '.repeat(indent);
  const out: string[] = [];
  for (const [key, value] of entries) {
    const k = isPlainSafe(key) && key !== MERGE_KEY ? key : quoteString(key);
    const r = renderValue(value, indent + 2, seen);
    if (r.kind === 'inline') out.push(`${pad}${k}: ${r.text}`);
    else if (r.kind === 'scalar') out.push(`${pad}${k}: ${r.head}`, ...r.lines);
    else out.push(`${pad}${k}:`, ...r.lines);
  }
  return out;
}

function renderSequence(items: unknown[], indent: number, seen: Set<object>): string[] {
  const pad = ' '.repeat(indent);
  const out: string[] = [];
  for (const item of items) {
    const r = renderValue(isSerializable(item) ? item : null, indent + 2, seen);
    if (r.kind === 'inline') out.push(`${pad}- ${r.text}`);
    else if (r.kind === 'scalar') out.push(`${pad}- ${r.head}`, ...r.lines);
    else out.push(`${pad}- ${(r.lines[0] as string).slice(indent + 2)}`, ...r.lines.slice(1));
  }
  return out;
}

/** Serializes JSON-like data to YAML (always ends with a newline). */
function stringifyYaml(data: unknown): string {
  const r = renderValue(data, 0, new Set());
  let lines: string[];
  if (r.kind === 'inline') lines = [r.text];
  else if (r.kind === 'scalar')
    lines = [r.head, ...r.lines.map((line) => (line === '' ? '' : `  ${line}`))];
  else lines = r.lines;
  return `${lines.join('\n')}\n`;
}

//==============================================================================
// Public parser
//==============================================================================

class YAMLParserImpl implements ConfigParser {
  public readonly format = 'yaml';
  public readonly extensions = ['.yaml', '.yml'];
  public readonly priority = 60;

  /**
   * Parses YAML content. Throws a ParseError (with line and column) on invalid
   * input. An empty document returns `{}`.
   */
  parse(content: string, file: string): unknown {
    return new YamlReader(content, file).parse();
  }

  /** Serializes data to YAML that round-trips through `parse`. */
  stringify(data: unknown): string {
    return stringifyYaml(data);
  }
}

export const yamlParser = new YAMLParserImpl();
export default yamlParser;
