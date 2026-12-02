/**
 * Environment variable overrides.
 *
 * `MYAPP_PORT=8080` overrides `port`; `MYAPP_DATABASE__HOST=db` overrides
 * `database.host`. Segments match existing keys case-insensitively and ignore
 * `_`/`-`, so `MYAPP_MAX_CONNECTIONS` overrides `maxConnections`.
 * Values are coerced to the type of the value they replace.
 */

import { ConfigError } from '../errors.js';
import { writeOwn } from './path.js';

/**
 * Builds the default environment variable prefix for an application name.
 *
 * @example
 * ```typescript
 * defaultEnvPrefix('my-app') // 'MY_APP_'
 * ```
 */
export function defaultEnvPrefix(name: string): string {
  const base = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base ? `${base}_` : '';
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[_-]/g, '');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
  );
}

function findKey(record: Record<string, unknown>, segment: string): string {
  if (Object.hasOwn(record, segment)) {
    return segment;
  }
  const wanted = normalizeKey(segment);
  const match = Object.keys(record).find((key) => normalizeKey(key) === wanted);
  return match ?? segment.toLowerCase();
}

function coerceError(variable: string, expected: string): ConfigError {
  return new ConfigError(`Environment variable ${variable} must be ${expected}`, 'ENV_COERCION', {
    variable,
    expected,
  });
}

/**
 * Converts a raw environment value to the type of the value it overrides.
 */
export function coerceEnvValue(raw: string, current: unknown, variable = 'value'): unknown {
  if (typeof current === 'string') {
    return raw;
  }

  if (typeof current === 'number') {
    const trimmed = raw.trim();
    const value = Number(trimmed);
    if (trimmed === '' || !Number.isFinite(value)) {
      throw coerceError(variable, 'a number');
    }
    return value;
  }

  if (typeof current === 'boolean') {
    const value = raw.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(value)) return true;
    if (['false', '0', 'no', 'off'].includes(value)) return false;
    throw coerceError(variable, 'a boolean (true/false/1/0/yes/no/on/off)');
  }

  if (Array.isArray(current)) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // Reported below.
      }
      throw coerceError(variable, 'a JSON array');
    }
    return trimmed === '' ? [] : trimmed.split(',').map((item) => item.trim());
  }

  if (isRecord(current)) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed)) return parsed;
    } catch {
      // Reported below.
    }
    throw coerceError(variable, 'a JSON object');
  }

  // No existing value: infer conservatively.
  const trimmed = raw.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (
    /^-?(0|[1-9]\d*)(\.\d+)?$/.test(trimmed) &&
    Number.isSafeInteger(Math.trunc(Number(trimmed)))
  ) {
    return Number(trimmed);
  }
  return raw;
}

/**
 * Applies prefixed environment variables to a configuration object in place.
 *
 * @param config - Merged configuration (mutated)
 * @param env - Environment variables
 * @param prefix - Variable prefix (e.g. `MYAPP_`)
 * @param separator - Nesting separator (default `__`)
 * @returns Paths that were overridden
 */
export function applyEnvOverrides(
  config: Record<string, unknown>,
  env: Record<string, string | undefined>,
  prefix: string,
  separator = '__'
): string[] {
  if (!prefix) {
    return [];
  }
  if (!separator) {
    throw new ConfigError('envSeparator must not be empty', 'INVALID_OPTIONS');
  }

  const applied: string[] = [];
  // Shallow paths first so `APP_DB` and `APP_DB__HOST` compose predictably.
  const variables = Object.keys(env)
    .filter((key) => key.startsWith(prefix) && key.length > prefix.length && env[key] !== undefined)
    .sort((a, b) => a.split(separator).length - b.split(separator).length || a.localeCompare(b));

  for (const variable of variables) {
    const segments = variable.slice(prefix.length).split(separator);
    if (segments.some((segment) => segment === '')) {
      continue;
    }

    let target = config;
    const path: string[] = [];
    for (let i = 0; i < segments.length - 1; i++) {
      const key = findKey(target, segments[i]!);
      path.push(key);
      const next = Object.hasOwn(target, key) ? target[key] : undefined;
      if (!isRecord(next)) {
        const created: Record<string, unknown> = {};
        writeOwn(target, key, created);
        target = created;
      } else {
        target = next;
      }
    }

    const key = findKey(target, segments[segments.length - 1]!);
    path.push(key);
    const current = Object.hasOwn(target, key) ? target[key] : undefined;
    writeOwn(target, key, coerceEnvValue(env[variable]!, current, variable));
    applied.push(path.join('.'));
  }

  return applied;
}
