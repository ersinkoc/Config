/**
 * Example 12: Integration with Express.js
 *
 * This example shows how to integrate @oxog/config with Express.
 */

import express from 'express';
import { loadConfig } from '@oxog/config';

async function main() {
  // Load configuration
  const config = await loadConfig({
    name: 'express-server',
    paths: ['./config.json'],
  });

  const app = express();
  const port = config.get('port', 3000);
  const host = config.get('host', 'localhost');

  // Expose only non-sensitive values; never serve the whole configuration
  app.get('/health', (_req: unknown, res: { json(body: unknown): void }) => {
    res.json({ status: 'ok', env: config.get('env', 'development') });
  });

  app.listen(port, host, () => {
    console.log(`Server running on http://${host}:${port}`);
  });
}

main().catch(console.error);
