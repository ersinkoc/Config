/**
 * Main entry point for @oxog/config
 *
 * @example
 * ```typescript
 * import { loadConfig } from '@oxog/config';
 *
 * const config = await loadConfig({
 *   name: 'myapp',
 *   paths: ['./config.yaml'],
 * });
 *
 * const port = config.get('port');
 * ```
 */

// Re-export types
export type {
  LoadOptions,
  Config,
  MergeStrategyOptions,
  ConfigEvent,
  ConfigChangeEvent,
  WatchOptions,
  ValidationIssue,
  FileWatchEvent,
  ConfigContext,
  ConfigPlugin,
  PluginEventHandler,
  ConfigParser,
  MergeStrategy,
  EventHandler,
  ConfigEventHandler,
  ConfigEventMap,
  ConfigReloadEvent,
  ConfigPath,
  ConfigPathValue,
} from './types.js';

// Re-export errors
export {
  ConfigError,
  ConfigNotFoundError,
  ParseError,
  ValidationError,
  RequiredFieldError,
  EncryptionError,
  PluginError,
} from './errors.js';

// Re-export utilities
export { get, set, has, deletePath, deepClone, getAllPaths, diffPaths } from './utils/path.js';
export { applyEnvOverrides, coerceEnvValue, defaultEnvPrefix } from './utils/env-overrides.js';
export { merge, mergeConfigs, selectStrategy, mergeArrays } from './utils/deep-merge.js';
export {
  readFile,
  exists,
  resolvePaths,
  findConfigFiles,
  detectFormat,
  loadTypeScriptSource,
  watchFile,
} from './utils/file.js';
export {
  encrypt,
  decrypt,
  isEncrypted,
  encryptObject,
  decryptObject,
  generateSalt,
  generateIV,
  deriveKey,
  hashString,
  validateOptions,
} from './utils/crypto.js';

// Re-export parsers
export { parserRegistry } from './parsers/index.js';
export { jsonParser } from './parsers/json.js';
export { yamlParser } from './parsers/yaml.js';
export { tomlParser } from './parsers/toml.js';
export { iniParser } from './parsers/ini.js';
export { envParser } from './parsers/env.js';

// Re-export kernel
export { createKernel } from './kernel.js';
export type { ConfigKernel } from './kernel.js';

// Re-export Config class
export { ConfigImpl, createConfigInstance } from './config.js';

//==============================================================================
// Main API Functions
//==============================================================================

import { ConfigImpl, createConfigInstance } from './config.js';
import type { LoadOptions, Config, ConfigPlugin } from './types.js';
import { version } from '../package.json';

/**
 * Loads configuration from files.
 *
 * @typeParam T - Configuration type
 * @param options - Load options
 * @returns Configuration instance
 *
 * @example
 * ```typescript
 * const config = await loadConfig({
 *   name: 'myapp',
 *   paths: ['./config.yaml'],
 *   env: 'development',
 * });
 *
 * const port = config.get('port');
 * ```
 */
export async function loadConfig<T = unknown>(options: LoadOptions): Promise<Config<T>> {
  const config = createConfigInstance<T>(options);
  await config.load();
  return config;
}

/**
 * Creates a configuration instance programmatically.
 *
 * @typeParam T - Configuration type
 * @param data - Initial configuration data (copied)
 * @param plugins - Plugins to install; their `onAfterMerge` hooks (interpolation, decryption,
 *   validation) run now and on `reload()`, and must be synchronous
 * @returns In-memory configuration instance that never reads files or environment variables
 *
 * @example
 * ```typescript
 * const config = createConfig({
 *   port: 3000,
 *   host: 'localhost',
 * });
 *
 * config.set('port', 4000);
 * const port = config.get('port'); // 4000
 * ```
 */
export function createConfig<T extends object = Record<string, unknown>>(
  data: T,
  plugins?: ConfigPlugin[]
): Config<T> {
  return ConfigImpl.fromObject<T>(data as Record<string, unknown>, plugins);
}

/**
 * Identity helper that gives configuration modules (`myapp.config.ts`) type checking.
 *
 * @typeParam T - Configuration type
 * @param data - Configuration data
 * @returns The same data
 *
 * @example
 * ```typescript
 * interface AppConfig {
 *   port: number;
 *   host: string;
 * }
 *
 * export default defineConfig<AppConfig>({
 *   port: 3000,
 *   host: 'localhost',
 * });
 * ```
 */
export function defineConfig<T extends object = Record<string, unknown>>(data: T): T {
  return data;
}

//==============================================================================
// Version
//==============================================================================

export const VERSION = version;

//==============================================================================
// Default export
//==============================================================================

export default {
  loadConfig,
  createConfig,
  defineConfig,
  VERSION,
};
