import type { ConfigPlugin } from '../../types.js';

/**
 * @deprecated Values are read directly from the in-memory configuration, so there is
 * nothing to cache. Kept for backwards compatibility; installing it has no effect.
 */
export function cachePlugin(_options: { ttl?: number } = {}): ConfigPlugin {
  return {
    name: 'cache',
    version: '1.0.0',
    install() {
      return;
    },
  };
}

export default cachePlugin();
