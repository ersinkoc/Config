import { describe, it, expect } from 'vitest';
/**
 * Parse errors never quote configuration values (an unquoted secret must not
 * end up in logs).
 */
import { ParseError } from '../errors.js';
import { tomlParser } from '../parsers/toml.js';
import { jsonParser } from '../parsers/json.js';

const SECRET = 'sk_live_9f8e7d6c5b4a';

function parseError(run: () => unknown): ParseError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ParseError);
    return error as ParseError;
  }
  throw new Error('expected a ParseError');
}

describe('parse errors do not quote values', () => {
  it('TOML: an unquoted value is reported by position only', () => {
    const error = parseError(() => tomlParser.parse(`[db]\napi_key = ${SECRET}\n`, 'app.toml'));
    expect(error.message).toBe(
      'TOML parse error: Invalid value (strings must be quoted) at line 2, column 11'
    );
    expect(error.message).not.toContain('sk_live');
  });

  it('JSON: the source excerpt V8 adds to the message is dropped', () => {
    for (const source of [
      `{"api_key": ${SECRET}}`,
      `{\n  "name": "app",\n  "db": {\n    "api_key": ${SECRET}\n  }\n}\n`,
    ]) {
      const error = parseError(() => jsonParser.parse(source, 'app.json'));
      expect(error.message).toMatch(/^Invalid JSON: /);
      expect(error.message).not.toContain('sk_live');
    }
  });
});
