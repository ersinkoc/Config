/**
 * Example 15: Event Handling
 *
 * This example shows how to listen to configuration events.
 */

import { loadConfig } from '@oxog/config';

async function main() {
  const config = await loadConfig({
    name: 'myapp',
    paths: ['./config.yaml'],
    watch: true,
  });

  // Listen to configuration change events
  config.on('change', (event) => {
    console.log('Changed path:', event.path);
    console.log('Old value:', event.oldValue);
    console.log('New value:', event.newValue);
  });

  // React to a specific path
  config.on('change', (event) => {
    if (event.path === 'port') {
      console.log('Port changed to:', event.newValue);
      // Restart server, etc.
    }
  });

  // Every reload (manual or file-triggered)
  config.on('reload', ({ oldData, newData }) => {
    console.log('Reloaded', { oldData, newData });
  });

  // A broken edit keeps the previous configuration and reports the problem
  config.on('error', (error) => {
    console.error('Reload failed, keeping previous configuration:', error.message);
  });

  console.log('Edit config.yaml to trigger events...');
}

main().catch(console.error);
