/**
 * Example 8: Creating Custom Plugins
 *
 * This example demonstrates how to create a custom plugin.
 */

import { loadConfig, type ConfigPlugin } from '@oxog/config';

// Define a custom plugin
const myCustomPlugin: ConfigPlugin = {
  name: 'my-custom-plugin',
  version: '1.0.0',

  install(kernel) {
    // Kernel events: emitted after every successful load/reload
    kernel.on('config:loaded', (data) => {
      console.log('[Custom Plugin] Config loaded:', data);
    });
  },

  // Hooks run at well-defined points of the pipeline
  onAfterMerge(config) {
    return { ...(config as Record<string, unknown>), loadedAt: new Date().toISOString() };
  },

  onGet(path, value) {
    console.log(`[Custom Plugin] Reading ${path}`);
    return value;
  },
};

async function main() {
  const config = await loadConfig({
    name: 'myapp',
    paths: ['./config.yaml'],
    plugins: [myCustomPlugin],
  });

  console.log('Plugin installed:', config.plugins());
}

main().catch(console.error);
