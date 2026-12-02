/**
 * Custom INI parser implementation.
 * Supports: key-value pairs, sections, nested sections, comments,
 * quoted values, multi-line values.
 */

import type { ConfigParser } from '../types.js';
import { ParseError } from '../errors.js';
import { writeOwn } from '../utils/path.js';

/**
 * Returns the own child table `part` of `target`, creating it when missing.
 * Inherited members (`__proto__`, `constructor`) are never followed, so a
 * section such as `[__proto__]` cannot reach `Object.prototype`.
 */
function ownSection(target: Record<string, unknown>, part: string): Record<string, unknown> {
  const existing = Object.hasOwn(target, part) ? target[part] : undefined;
  if (existing && typeof existing === 'object') {
    return existing as Record<string, unknown>;
  }
  const created: Record<string, unknown> = {};
  writeOwn(target, part, created);
  return created;
}

/**
 * Extracts a quoted value (`"..."` or `'...'`), so `;` and `#` inside the quotes
 * are kept, and drops an inline comment after the closing quote. Inside double
 * quotes `\"` is a literal quote and `\\` a literal backslash (the forms
 * `stringify` writes); single quotes have no escapes. Returns `undefined` when
 * the value is not a single quoted string.
 */
function readQuoted(value: string): string | undefined {
  const quote = value[0];
  if (quote !== '"' && quote !== "'") {
    return undefined;
  }
  for (let i = 1; i < value.length; i++) {
    if (quote === '"' && value[i] === '\\' && (value[i + 1] === '"' || value[i + 1] === '\\')) {
      i++;
      continue;
    }
    if (value[i] === quote) {
      const rest = value.substring(i + 1).trim();
      if (rest !== '' && !rest.startsWith(';') && !rest.startsWith('#')) {
        return undefined;
      }
      const inner = value.substring(1, i);
      return quote === '"' ? inner.replace(/\\(["\\])/g, '$1') : inner;
    }
  }
  return undefined;
}

//==============================================================================
// Parser
//==============================================================================

class INIParser implements ConfigParser {
  public readonly format = 'ini';
  public readonly extensions = ['.ini'];
  public readonly priority = 60;

  /**
   * Parses INI configuration string into an object.
   *
   * @param content - INI string to parse
   * @param file - File being parsed (for error reporting)
   * @returns Parsed object with nested structure
   *
   * @example
   * ```typescript
   * const parser = new INIParser();
   * const config = parser.parse('[database]\nhost=localhost', 'config.ini');
   * // Returns: { database: { host: 'localhost' } }
   * ```
   */
  parse(content: string, file: string): Record<string, unknown> {
    try {
      const lines = content.split(/\r?\n/);
      const result: Record<string, unknown> = {};
      let currentSection = '';
      let currentKey: string | null = null;
      let currentValue = '';
      let currentQuoted = false;
      let keyIndent = 0;
      let isInValue = false;

      for (let i = 0; i < lines.length; i++) {
        const lineNum = i + 1;
        const line = lines[i] || '';

        // Remove leading/trailing whitespace
        const trimmedLine = line.trim();

        // Skip empty lines and comments
        if (!trimmedLine || trimmedLine.startsWith(';') || trimmedLine.startsWith('#')) {
          continue;
        }

        // A line indented deeper than its key continues the value (multi-line value)
        const indent = line.length - line.trimStart().length;
        if (isInValue && currentKey && indent > keyIndent) {
          currentValue += '\n' + trimmedLine;
          currentQuoted = false;
          continue;
        }

        // Check for section header
        if (trimmedLine.startsWith('[')) {
          // Save previous value before switching sections
          if (isInValue && currentKey) {
            this.setValue(result, currentSection, currentKey, currentValue, currentQuoted);
            isInValue = false;
          }

          // Handle nested sections with dot notation
          const endBracket = trimmedLine.indexOf(']');
          if (endBracket === -1) {
            throw new ParseError(
              'Invalid section header: missing closing bracket',
              file,
              lineNum,
              trimmedLine.length
            );
          }

          const sectionName = trimmedLine.substring(1, endBracket).trim();
          currentSection = sectionName;
          currentKey = null;

          // Ensure section exists in result
          let target = result;
          const parts = sectionName.split('.');
          for (const part of parts) {
            target = ownSection(target, part);
          }

          continue;
        }

        // Check for key-value pair
        const equalsIndex = line.indexOf('=');
        if (equalsIndex > 0) {
          // We found a complete key-value pair
          if (isInValue && currentKey) {
            // Save previous value
            this.setValue(result, currentSection, currentKey, currentValue, currentQuoted);
          }

          const key = line.substring(0, equalsIndex).trim();
          let value = line.substring(equalsIndex + 1).trim();

          // Quoted values keep `;` and `#`; anything after the closing quote is a comment
          const quoted = readQuoted(value);
          if (quoted !== undefined) {
            value = quoted;
          } else {
            // Remove inline comment
            const commentIndex = value.indexOf(';');
            if (commentIndex >= 0) {
              value = value.substring(0, commentIndex).trim();
            }

            // Remove # comments
            const hashIndex = value.indexOf('#');
            if (hashIndex >= 0) {
              value = value.substring(0, hashIndex).trim();
            }

            if (
              (value.startsWith('"') && value.endsWith('"')) ||
              (value.startsWith("'") && value.endsWith("'"))
            ) {
              value = value.substring(1, value.length - 1);
            }
          }

          currentKey = key;
          currentValue = value;
          currentQuoted = quoted !== undefined;
          keyIndent = indent;
          isInValue = true;
        } else if (isInValue && currentKey) {
          // We're in the middle of a multi-line value
          currentValue += '\n' + line;
          currentQuoted = false;
        } else {
          // Invalid line
          throw new ParseError(`Invalid line: expected key=value pair`, file, lineNum, line.length);
        }
      }

      // Save last value
      if (isInValue && currentKey) {
        this.setValue(result, currentSection, currentKey, currentValue, currentQuoted);
      }

      return result;
    } catch (error) {
      if (error instanceof ParseError) {
        throw error;
      }
      throw new ParseError(
        `INI parsing error: ${error instanceof Error ? error.message : String(error)}`,
        file
      );
    }
  }

  /**
   * Serializes an object to INI string.
   *
   * @param data - Object to serialize
   * @returns INI string
   *
   * @example
   * ```typescript
   * const parser = new INIParser();
   * const ini = parser.stringify({ database: { host: 'localhost' } });
   * // Returns: '[database]\nhost = localhost\n'
   * ```
   */
  stringify(data: unknown): string {
    return this.objectToINI(data, 0);
  }

  private setValue(
    result: Record<string, unknown>,
    section: string,
    key: string,
    value: string,
    quoted = false
  ): void {
    // Convert value to appropriate type
    const parsedValue = this.parseValue(value, quoted);

    if (!section) {
      // Top-level value
      writeOwn(result, key, parsedValue);
    } else {
      // Section value
      let target = result;
      const parts = section.split('.');

      for (const part of parts) {
        target = ownSection(target, part);
      }

      writeOwn(target, key, parsedValue);
    }
  }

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
    if (trimmed.toLowerCase() === 'yes') {
      return true;
    }
    if (trimmed.toLowerCase() === 'no') {
      return false;
    }
    if (trimmed.toLowerCase() === 'on') {
      return true;
    }
    if (trimmed.toLowerCase() === 'off') {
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

  private objectToINI(data: unknown, indent: number, section?: string): string {
    if (data === null || data === undefined) {
      return '';
    }

    const lines: string[] = [];
    const spaces = '  '.repeat(indent);

    if (typeof data === 'object' && !Array.isArray(data)) {
      // Scalars first: a key written after a `[section]` header would belong to that section
      const isSection = (value: unknown): boolean =>
        value !== null && typeof value === 'object' && !Array.isArray(value);
      const entries = Object.entries(data as Record<string, unknown>);
      entries.sort(([, a], [, b]) => Number(isSection(a)) - Number(isSection(b)));

      for (const [key, value] of entries) {
        if (isSection(value)) {
          // Nested object - create a new section
          const newSection = section ? `${section}.${key}` : key;
          lines.push('');
          lines.push(`[${newSection}]`);
          lines.push(this.objectToINI(value, indent, newSection));
        } else {
          // Key-value pair
          const stringValue = this.valueToString(value);
          lines.push(`${spaces}${key} = ${stringValue}`);
        }
      }
    }

    return lines.join('\n');
  }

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
      // Check if string needs quotes
      const str = value;
      if (
        str.includes(' ') ||
        str.includes(';') ||
        str.includes('#') ||
        str.includes('=') ||
        str !== str.trim() ||
        str.startsWith('"') ||
        str.startsWith("'")
      ) {
        // Escape backslashes and quotes and wrap in double quotes
        return `"${str.replace(/["\\]/g, '\\$&')}"`;
      }
      return str;
    }

    if (Array.isArray(value)) {
      return value.map((item) => this.valueToString(item)).join(', ');
    }

    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- remaining values (bigint, Date, …) keep their String() form
    return String(value);
  }
}

export const iniParser = new INIParser();
export default iniParser;
