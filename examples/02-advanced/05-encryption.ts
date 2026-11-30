/**
 * Example 17: Configuration Encryption
 *
 * Store secrets encrypted (AES-256-GCM) in config files and decrypt them on load.
 */

import { encrypt, loadConfig } from '@oxog/config';
import { encryptionPlugin } from '@oxog/config/plugins';

async function main() {
  const key = process.env.CONFIG_ENCRYPTION_KEY;
  if (!key) {
    throw new Error('Set CONFIG_ENCRYPTION_KEY');
  }

  // Produce an encrypted value once and paste it into your config file:
  //   database:
  //     password: "ENC:..."
  console.log('Encrypted value:', encrypt('sensitive-data', key));

  const config = await loadConfig({
    name: 'myapp',
    paths: ['./config.enc.yaml'],
    // `ENC:` values are decrypted after all sources are merged
    plugins: [encryptionPlugin({ key })],
  });

  console.log('DB password is set:', config.has('database.password'));
}

main().catch(console.error);
