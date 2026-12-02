/**
 * Encryption plugin - decrypts `ENC:` values (AES-256-GCM) after the configuration is merged.
 */

import type { ConfigPlugin } from '../../types.js';
import { EncryptionError } from '../../errors.js';
import { decrypt, isEncrypted } from '../../utils/crypto.js';
import type { EncryptionOptions } from '../../utils/crypto.js';
import { writeOwn } from '../../utils/path.js';

/**
 * Encryption plugin options.
 */
export type EncryptionPluginOptions = Partial<Omit<EncryptionOptions, 'key'>> & {
  /** Decryption key (password). Defaults to the `CONFIG_ENCRYPTION_KEY` environment variable. */
  key?: string;
};

/**
 * Creates the encryption plugin.
 *
 * Every string that starts with the marker (default `ENC:`) is decrypted in place,
 * including values inside arrays. Produce values with `encrypt(value, key)`.
 *
 * @example
 * ```typescript
 * const config = await loadConfig({
 *   name: 'myapp',
 *   plugins: [encryptionPlugin({ key: process.env.CONFIG_KEY })],
 * });
 * ```
 */
export function encryptionPlugin(options: EncryptionPluginOptions = {}): ConfigPlugin {
  const decryptValue = (value: unknown, path: string, key: string): unknown => {
    if (typeof value === 'string') {
      if (!isEncrypted(value, options.marker)) {
        return value;
      }
      try {
        return decrypt(value, key, options);
      } catch (error) {
        throw new EncryptionError(
          `Could not decrypt '${path || '<root>'}': ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
    if (Array.isArray(value)) {
      return value.map((item, index) => decryptValue(item, `${path}[${index}]`, key));
    }
    if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
      const result: Record<string, unknown> = {};
      for (const [childKey, child] of Object.entries(value)) {
        writeOwn(
          result,
          childKey,
          decryptValue(child, path ? `${path}.${childKey}` : childKey, key)
        );
      }
      return result;
    }
    return value;
  };

  return {
    name: 'encryption',
    version: '1.0.0',
    install() {
      return;
    },
    onAfterMerge(config: unknown) {
      const key = options.key ?? process.env.CONFIG_ENCRYPTION_KEY;
      if (!key) {
        throw new EncryptionError(
          'Encryption key is required: pass encryptionPlugin({ key }) or set CONFIG_ENCRYPTION_KEY'
        );
      }
      return decryptValue(config, '', key);
    },
  };
}

/** Ready-made instance that reads its key from `CONFIG_ENCRYPTION_KEY`. */
export default encryptionPlugin();
