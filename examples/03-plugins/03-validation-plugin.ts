/**
 * Example 14: Configuration Validation
 *
 * This example demonstrates JSON Schema validation.
 */

import { loadConfig, ValidationError } from '@oxog/config';
import { validationPlugin } from '@oxog/config/plugins';

async function main() {
  try {
    const config = await loadConfig({
      name: 'myapp',
      paths: ['./config.json'],
      // Validation runs after all sources (files, env vars) are merged
      plugins: [validationPlugin({
    schema: {
      type: 'object',
      properties: {
        port: {
          type: 'number',
          minimum: 1,
          maximum: 65535,
        },
        host: {
          type: 'string',
          format: 'hostname',
        },
        database: {
          type: 'object',
          properties: {
            host: { type: 'string' },
            port: { type: 'number' },
          },
          required: ['host', 'port'],
        },
      },
      required: ['port', 'host'],
      additionalProperties: false,
    },
      })],
    });
    console.log('Configuration is valid, port:', config.get('port'));
  } catch (error) {
    if (error instanceof ValidationError) {
      for (const issue of error.errors) {
        console.error(`${issue.path}: ${issue.message}`);
      }
      process.exit(1);
    }
    throw error;
  }
}

main().catch(console.error);
