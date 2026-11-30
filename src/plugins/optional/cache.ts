import type { ConfigPlugin } from '../../types.js';

export function cachePlugin(_options: { ttl?: number }): ConfigPlugin {
  return {
    name: 'cache',
    version: '1.0.0',
    install() {
      return;
    },
  };
}

export default cachePlugin({});
