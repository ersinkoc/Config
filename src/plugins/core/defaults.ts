/**
 * Defaults plugin - core plugin for default values and required fields.
 */

import type { ConfigKernel } from '../../kernel.js';
import type { ConfigPlugin } from '../../types.js';
import { RequiredFieldError } from '../../errors.js';
import { deepClone, get, writeOwn } from '../../utils/path.js';

/**
 * Creates the defaults plugin.
 *
 * @param defaults - Default values
 * @param required - Required field paths
 * @returns Defaults plugin
 *
 * @example
 * ```typescript
 * const plugin = defaultsPlugin({
 *   port: 3000,
 *   host: 'localhost',
 * }, ['database.host']);
 * config.use(plugin);
 * ```
 */
export function defaultsPlugin(
  defaults?: Record<string, unknown>,
  required?: string[]
): ConfigPlugin {
  return {
    name: 'defaults',
    version: '1.0.0',
    install(kernel: ConfigKernel) {
      // Store defaults and required fields in kernel context
      kernel.context.defaults = defaults || {};
      kernel.context.required = required || [];
    },
    onAfterMerge(config: unknown) {
      const typedConfig = config as Record<string, unknown>;
      const pluginDefaults = defaults || {};
      const pluginRequired = required || [];

      // Fill in missing values, including nested ones, without overriding loaded values.
      fillDefaults(typedConfig, pluginDefaults);

      // Validate required fields
      for (const field of pluginRequired) {
        const value = get(typedConfig, field);
        if (value === undefined) {
          throw new RequiredFieldError(field);
        }
      }

      return typedConfig;
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
  );
}

function fillDefaults(target: Record<string, unknown>, defaults: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(defaults)) {
    const current = Object.hasOwn(target, key) ? target[key] : undefined;
    if (current === undefined) {
      writeOwn(target, key, deepClone(value));
    } else if (isRecord(current) && isRecord(value)) {
      fillDefaults(current, value);
    }
  }
}

export default defaultsPlugin();
