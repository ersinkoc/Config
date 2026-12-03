/**
 * Interpolation plugin - resolves `${...}` references after the configuration is merged.
 */

import type { ConfigPlugin } from '../../types.js';
import { ConfigError } from '../../errors.js';
import { get, writeOwn } from '../../utils/path.js';

/**
 * Interpolation plugin options.
 */
export interface InterpolationOptions {
  /** Variables for `${env:NAME}` references (default: `process.env`) */
  env?: Record<string, string | undefined>;

  /** Allow `${env:NAME}` references (default: true) */
  allowEnv?: boolean;
}

const REFERENCE = /\$\$\{|\$\{([^{}]*)\}/g;
const WHOLE_REFERENCE = /^\$\{([^{}]*)\}$/;

function interpolationError(message: string, path: string): ConfigError {
  return new ConfigError(`${message} (at '${path || '<root>'}')`, 'INTERPOLATION_ERROR', { path });
}

/**
 * Creates the interpolation plugin.
 *
 * - `${database.host}` inserts another configuration value.
 * - `${env:HOME}` inserts an environment variable.
 * - `${name:-fallback}` uses `fallback` when the reference is missing or empty.
 * - `$${...}` produces a literal `${...}`.
 *
 * A string consisting of a single reference keeps the referenced value's type
 * (`port: '${defaults.port}'` stays a number). Cycles and missing references
 * without a fallback throw a `ConfigError` with code `INTERPOLATION_ERROR`.
 *
 * @example
 * ```typescript
 * const config = await loadConfig({ name: 'myapp', plugins: [interpolationPlugin()] });
 * ```
 */
export function interpolationPlugin(options: InterpolationOptions = {}): ConfigPlugin {
  const allowEnv = options.allowEnv ?? true;

  return {
    name: 'interpolation',
    version: '1.0.0',
    install() {
      return;
    },
    onAfterMerge(config: unknown) {
      const root = config as Record<string, unknown>;
      const env = options.env ?? process.env;
      const resolving: string[] = [];
      const resolved = new Map<string, unknown>();

      const lookup = (expression: string, at: string): unknown => {
        const separator = expression.indexOf(':-');
        const reference = (separator === -1 ? expression : expression.slice(0, separator)).trim();
        const fallback = separator === -1 ? undefined : expression.slice(separator + 2);

        let value: unknown;
        if (reference.startsWith('env:')) {
          if (!allowEnv) {
            throw interpolationError(`Environment references are disabled: ${reference}`, at);
          }
          const name = reference.slice(4);
          value = Object.hasOwn(env, name) ? env[name] : undefined;
        } else if (!reference) {
          throw interpolationError('Empty reference', at);
        } else {
          value = resolvePath(reference);
        }

        if (fallback !== undefined && (value === undefined || value === null || value === '')) {
          return fallback;
        }
        if (value === undefined) {
          throw interpolationError(`Unresolved reference '${reference}'`, at);
        }
        return value;
      };

      const interpolate = (value: string, at: string): unknown => {
        const whole = WHOLE_REFERENCE.exec(value);
        if (whole) {
          return lookup(whole[1]!, at);
        }
        if (!value.includes('${')) {
          return value;
        }
        return value.replace(REFERENCE, (match: string, expression: string | undefined) => {
          if (expression === undefined) {
            return match.slice(1); // `$${` -> `${`
          }
          const replacement = lookup(expression, at);
          return typeof replacement === 'object' && replacement !== null
            ? JSON.stringify(replacement)
            : String(replacement);
        });
      };

      const resolveValue = (value: unknown, path: string): unknown => {
        if (typeof value === 'string') {
          return interpolate(value, path);
        }
        if (Array.isArray(value)) {
          return value.map((item, index) => resolveValue(item, `${path}[${index}]`));
        }
        if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
          const result: Record<string, unknown> = {};
          for (const [key, child] of Object.entries(value)) {
            writeOwn(result, key, resolveValue(child, path ? `${path}.${key}` : key));
          }
          return result;
        }
        return value;
      };

      function resolvePath(path: string): unknown {
        if (resolved.has(path)) {
          return resolved.get(path);
        }
        if (resolving.includes(path)) {
          throw interpolationError(
            `Circular reference: ${[...resolving, path].join(' -> ')}`,
            path
          );
        }
        resolving.push(path);
        const value = resolveValue(get(root, path), path);
        resolving.pop();
        resolved.set(path, value);
        return value;
      }

      return resolveValue(root, '');
    },
  };
}

export default interpolationPlugin();
