import type { ConfigPlugin } from '../../types.js';

export function encryptionPlugin(_options: { key: string }): ConfigPlugin {
  return {
    name: 'encryption',
    version: '1.0.0',
    install() {
      return;
    },
  };
}

export default encryptionPlugin({ key: '' });
