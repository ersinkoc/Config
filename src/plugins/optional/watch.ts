/**
 * Watch plugin - starts watching configuration files after they are loaded.
 */

import type { ConfigKernel } from '../../kernel.js';
import type { ConfigPlugin, WatchOptions } from '../../types.js';

/**
 * Creates the watch plugin. Equivalent to `LoadOptions.watch: true` plus `watchOptions`.
 *
 * @example
 * ```typescript
 * const config = await loadConfig({ name: 'myapp', plugins: [watchPlugin({ debounce: 100 })] });
 * config.on('change', (event) => console.log(event.path, event.newValue));
 * ```
 */
export function watchPlugin(options: WatchOptions = {}): ConfigPlugin {
  return {
    name: 'watch',
    version: '1.0.0',
    install(kernel: ConfigKernel) {
      kernel.context.watch = { ...options };
    },
  };
}

export default watchPlugin();
