/**
 * Custom ENV parser implementation.
 * Supports: key-value pairs, quoted values, variable expansion,
 * default values, comments, multi-line values, export statements.
 */

import type { ConfigParser } from '../types.js';
import { ParseError } from '../errors.js';
import { writeOwn } from '../utils/path.js';

/** Escapes and references in a double-quoted value: `\\`, `\"`, `\$`, `${VAR:-default}`, `$VAR`. */
const DOUBLE_QUOTED_PATTERN =
  /\\(["\\$])|\$\{([a-zA-Z_][a-zA-Z0-9_]*)(?::-([^}]*))?\}|\$([a-zA-Z_][a-zA-Z0-9_]*)/g;
/** Escapes and references in an unquoted value: `\$`, `${VAR:-default}`, `$VAR`. */
const UNQUOTED_PATTERN =
  /\\(\$)|\$\{([a-zA-Z_][a-zA-Z0-9_]*)(?::-([^}]*))?\}|\$([a-zA-Z_][a-zA-Z0-9_]*)/g;

/**
 * Finds the closing quote of a value that starts with `"` or `'`. Inside double
 * quotes `\"` and `\\` are escapes; single quotes have none. Returns -1 when the
 * quote is not closed.
 */
function closingQuote(value: string): number {
  const quote = value[0];
  for (let i = 1; i < value.length; i++) {
    if (quote === '"' && value[i] === '\\' && (value[i + 1] === '"' || value[i + 1] === '\\')) {
      i++;
      continue;
    }
    if (value[i] === quote) {
      return i;
    }
  }
  return -1;
}

/**
 * Extracts the raw contents of a quoted value (`"..."` or `'...'`) followed by
 * nothing or by an inline `#` comment. Escapes are resolved later, together
 * with variable expansion. Returns `undefined` when the value is not a single
 * quoted string.
 */
function readQuoted(value: string): string | undefined {
  if (value[0] !== '"' && value[0] !== "'") {
    return undefined;
  }
  const end = closingQuote(value);
  if (end === -1) {
    return undefined;
  }
  const rest = value.substring(end + 1).trim();
  if (rest !== '' && !rest.startsWith('#')) {
    return undefined;
  }
  return value.substring(1, end);
}

//==============================================================================
// Parser
//==============================================================================

class ENVParser implements ConfigParser {
  public readonly format = 'env';
  public readonly extensions = ['.env'];
  public readonly priority = 70;

  /**
   * Parses ENV configuration string into an object.
   *
   * @param content - ENV string to parse
   * @param file - File being parsed (for error reporting)
   * @returns Parsed object with expanded variables
   *
   * @example
   * ```typescript
   * const parser = new ENVParser();
   * const config = parser.parse('DATABASE_HOST=localhost', '.env');
   * // Returns: { DATABASE_HOST: 'localhost' }
   * ```
   */
  parse(content: string, file: string, envVars?: Record<string, string>): Record<string, unknown> {
    try {
      const lines = content.split(/\r?\n/);
      const result: Record<string, unknown> = {};
      const env: Record<string, string> = Object.fromEntries(
        Object.entries(envVars || process.env).filter(([, v]) => v !== undefined)
      ) as Record<string, string>;
      // Variables defined earlier in this file take precedence over `env`
      const defined = new Map<string, string>();

      for (let i = 0; i < lines.length; i++) {
        const lineNum = i + 1;
        const line = lines[i] || '';

        // Skip empty lines
        if (!line.trim()) {
          continue;
        }

        // Skip comments
        const trimmed = line.trim();
        if (trimmed.startsWith('#')) {
          continue;
        }

        // Handle export statements
        let keyValueLine = line;
        if (trimmed.startsWith('export ')) {
          keyValueLine = trimmed.substring(7).trim();
        }

        // Parse key-value pair
        const equalsIndex = keyValueLine.indexOf('=');
        if (equalsIndex === -1) {
          // Invalid line
          throw new ParseError(`Invalid line: expected key=value pair`, file, lineNum, line.length);
        }

        const key = keyValueLine.substring(0, equalsIndex).trim();
        const rawValue = keyValueLine.substring(equalsIndex + 1).trimStart();
        let value = rawValue.trimEnd();

        let quoted = readQuoted(value);
        if (
          quoted === undefined &&
          (value[0] === '"' || value[0] === "'") &&
          closingQuote(value) === -1
        ) {
          // Multi-line value: the quote closes on the first later line that contains it
          for (let j = i + 1; j < lines.length; j++) {
            const candidate = `${rawValue}\n${lines.slice(i + 1, j + 1).join('\n')}`;
            if (closingQuote(candidate) !== -1) {
              quoted = readQuoted(candidate.trimEnd());
              if (quoted !== undefined) {
                i = j;
              }
              break;
            }
          }
        }

        const quote = quoted === undefined ? '' : value[0];
        if (quoted !== undefined) {
          // Quoted value; an inline comment after the closing quote is dropped
          value = quoted;
        } else if (!value.startsWith('"') && !value.startsWith("'")) {
          // Remove inline comments
          const commentIndex = value.indexOf(' #');
          if (commentIndex >= 0) {
            value = value.substring(0, commentIndex).trim();
          }
        } else if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.substring(1, value.length - 1);
        }

        // Expand variables (single-quoted values are literal)
        if (quote !== "'") {
          value = this.expandVariables(value, defined, env, quote === '"');
        }
        defined.set(key, value);

        // Convert to appropriate type
        const parsedValue = this.parseValue(value, quote !== '');

        writeOwn(result, key, parsedValue);
      }

      return result;
    } catch (error) {
      if (error instanceof ParseError) {
        throw error;
      }
      throw new ParseError(
        `ENV parsing error: ${error instanceof Error ? error.message : String(error)}`,
        file
      );
    }
  }

  /**
   * Serializes an object to ENV string.
   *
   * @param data - Object to serialize
   * @returns ENV string
   *
   * @example
   * ```typescript
   * const parser = new ENVParser();
   * const env = parser.stringify({ DATABASE_HOST: 'localhost' });
   * // Returns: 'DATABASE_HOST=localhost\n'
   * ```
   */
  stringify(data: unknown): string {
    return this.objectToENV(data, 0);
  }

  /**
   * Expands variables in a string (e.g., $VAR or ${VAR} or ${VAR:-default}) in
   * one pass, so substituted text is never expanded again. Variables defined
   * earlier in the file win over `env`; `\$` is a literal `$`, and in a
   * double-quoted value `\"` and `\\` are a literal quote and backslash.
   *
   * @param value - String to expand
   * @param defined - Variables defined earlier in the file
   * @param env - Environment variables
   * @param doubleQuoted - Whether the value was double-quoted
   * @returns Expanded string
   */
  private expandVariables(
    value: string,
    defined: Map<string, string>,
    env: Record<string, string>,
    doubleQuoted: boolean
  ): string {
    const pattern = doubleQuoted ? DOUBLE_QUOTED_PATTERN : UNQUOTED_PATTERN;
    return value.replace(
      pattern,
      (_match: string, escaped?: string, braced?: string, defaultValue?: string, bare?: string) => {
        if (escaped !== undefined) {
          return escaped;
        }
        const name = braced ?? bare ?? '';
        const current = defined.has(name)
          ? defined.get(name)
          : Object.hasOwn(env, name)
            ? env[name]
            : undefined;
        if (current !== undefined && current !== '') {
          return current;
        }
        return defaultValue ?? '';
      }
    );
  }

  /**
   * Parses a value and converts it to the appropriate type.
   *
   * @param value - String value to parse
   * @returns Parsed value
   */
  private parseValue(value: string, quoted = false): unknown {
    // Trim whitespace (a quoted value keeps its exact contents)
    const trimmed = quoted ? value : value.trim();

    // Try to parse as boolean
    if (trimmed.toLowerCase() === 'true') {
      return true;
    }
    if (trimmed.toLowerCase() === 'false') {
      return false;
    }

    // Try to parse as number
    if (/^-?\d+$/.test(trimmed)) {
      return parseInt(trimmed, 10);
    }

    if (/^-?\d*\.\d+$/.test(trimmed)) {
      return parseFloat(trimmed);
    }

    // Return as string
    return trimmed;
  }

  /**
   * Converts an object to ENV format.
   *
   * @param data - Object to convert
   * @param indent - Indentation level
   * @returns ENV string
   */
  private objectToENV(data: unknown, _indent: number): string {
    if (data === null || data === undefined) {
      return '';
    }

    const lines: string[] = [];

    if (typeof data === 'object' && !Array.isArray(data)) {
      const entries = Object.entries(data as Record<string, unknown>);

      for (const [key, value] of entries) {
        const stringValue = this.valueToString(value);
        lines.push(`${key}=${stringValue}`);
      }
    }

    return lines.join('\n') + '\n';
  }

  /**
   * Converts a value to a string for ENV format.
   *
   * @param value - Value to convert
   * @returns String representation
   */
  private valueToString(value: unknown): string {
    if (value === null || value === undefined) {
      return '';
    }

    if (typeof value === 'boolean') {
      return value ? 'true' : 'false';
    }

    if (typeof value === 'number') {
      return String(value);
    }

    if (typeof value === 'string') {
      const str = value;
      // Quote if contains special characters
      if (
        str.includes(' ') ||
        str.includes('#') ||
        str.includes('=') ||
        str.includes('$') ||
        str !== str.trim() ||
        /[\r\n]/.test(str) ||
        str.startsWith('"') ||
        str.startsWith("'")
      ) {
        // Escape backslashes, quotes and `$` references so the value reads back literally
        const escaped = str.replace(/["\\]/g, '\\$&').replace(/\$(?=[{a-zA-Z_])/g, '\\$');
        return `"${escaped}"`;
      }
      return str;
    }

    if (Array.isArray(value)) {
      return value.map((item) => this.valueToString(item)).join(',');
    }

    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- remaining values (bigint, Date, …) keep their String() form
    return String(value);
  }
}

export const envParser = new ENVParser();
export default envParser;
