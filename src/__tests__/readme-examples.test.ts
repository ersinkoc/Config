/**
 * README examples, verbatim. Every ```typescript block of README.md is
 * reproduced below between `README` markers (imports omitted: they are hoisted
 * to the top of this file and point at the package source) and run against a
 * temporary directory that stands in for `process.cwd()`. The drift guard at
 * the bottom fails when the README changes without this file.
 */
/* eslint-disable @typescript-eslint/no-unused-vars, @typescript-eslint/restrict-template-expressions -- README code is kept verbatim */
import { describe, it, expect, expectTypeOf, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { decrypt, defineConfig, encrypt, loadConfig } from '../index.js';
import { encryptionPlugin, interpolationPlugin, validationPlugin } from '../plugins/index.js';
import type { ConfigPlugin } from '../index.js';

const readme = readFileSync(resolve(process.cwd(), 'README.md'), 'utf8');
const thisFile = resolve(process.cwd(), 'src/__tests__/readme-examples.test.ts');

let dir: string;

function write(name: string, content: string): string {
  const file = join(dir, name);
  writeFileSync(file, content);
  return file;
}

/** The first README code block of `lang` that contains `marker`. */
function readmeBlock(lang: string, marker: string): string {
  const block = [...readme.matchAll(new RegExp('```' + lang + '\\n([\\s\\S]*?)```', 'g'))]
    .map((m) => m[1]!)
    .find((text) => text.includes(marker));
  if (block === undefined) throw new Error(`no ${lang} block with ${marker}`);
  return block;
}

function captureLogs(method: 'log' | 'error' = 'log'): unknown[][] {
  const logs: unknown[][] = [];
  vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
    logs.push(args);
  });
  return logs;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'config-readme-'));
  // The README examples do not pass `cwd`: they load from the current directory
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('MYAPP_')) vi.stubEnv(key, undefined);
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('README examples', () => {
  it('Quick start', async () => {
    // The YAML file shown in the README
    write('myapp.config.yaml', readmeBlock('yaml', '# myapp.config.yaml'));
    // README:begin
    interface AppConfig {
      port: number;
      database: { host: string; port: number };
    }

    const config = await loadConfig<AppConfig>({ name: 'myapp' });

    config.get('port');          // number
    config.get('database.host'); // string
    config.get('cache.ttl', 60); // untyped paths accept a default
    // README:end
    expect(config.get('port')).toBe(3000);
    expect(config.get('database.host')).toBe('localhost');
    expect(config.get('cache.ttl', 60)).toBe(60);
    expectTypeOf(config.get('port')).toEqualTypeOf<number>();
    expectTypeOf(config.get('database.host')).toEqualTypeOf<string>();
  });

  it('Environment variables (README bash block)', async () => {
    // Values are coerced to the type they replace: `features` must already be an array
    write(
      'myapp.config.yaml',
      'port: 3000\nfeatures: [x]\ndatabase:\n  host: localhost\n  maxConnections: 5\n'
    );
    for (const line of readmeBlock('bash', 'MYAPP_PORT=8080').trim().split('\n')) {
      const [, key, value] = /^(\w+)=(\S+)/.exec(line)!;
      vi.stubEnv(key!, value!.replace(/^'(.*)'$/, '$1'));
    }
    const config = await loadConfig({ name: 'myapp' });
    expect(config.toObject()).toEqual({
      port: 8080,
      database: { host: 'db.internal', maxConnections: 20 },
      features: ['a', 'b'],
    });
  });

  it('TypeScript configuration', async () => {
    // A config module cannot be declared inside a test: it is written to
    // `myapp.config.mts` verbatim and loaded. `defineConfig` only types its
    // argument, so the package import is served by a stand-in module here.
    const module = `// README:begin
// myapp.config.mts
import { defineConfig } from '@oxog/config';

export default defineConfig({ port: 3000, database: { host: 'localhost' } });
// README:end
`;
    mkdirSync(join(dir, 'node_modules/@oxog/config'), { recursive: true });
    write(
      'node_modules/@oxog/config/package.json',
      JSON.stringify({ name: '@oxog/config', type: 'module', exports: './index.js' })
    );
    write('node_modules/@oxog/config/index.js', 'export const defineConfig = (data) => data;\n');
    write('package.json', JSON.stringify({ type: 'module' }));
    write('myapp.config.mts', module);

    const config = await loadConfig({ name: 'myapp' });
    expect(config.toObject()).toEqual({ port: 3000, database: { host: 'localhost' } });
    // The real defineConfig returns its (typed) argument
    const data = defineConfig({ port: 3000, database: { host: 'localhost' } });
    expectTypeOf(data).toEqualTypeOf<{ port: number; database: { host: string } }>();
    expect(data).toEqual({ port: 3000, database: { host: 'localhost' } });
  });

  it('Merge strategies', async () => {
    write(
      'myapp.config.yaml',
      'tags: [a, b]\nserver:\n  plugins: [auth]\n  tls: { cert: a.pem, key: a.key }\n  limits: { rps: 10 }\n'
    );
    write(
      'myapp.config.local.yaml',
      'tags: [b, c]\nserver:\n  plugins: [cache]\n  tls: { cert: b.pem }\n  limits: { burst: 5 }\n'
    );
    // README:begin
    const config = await loadConfig({
      name: 'myapp',
      mergeStrategy: {
        default: 'merge',                 // or 'replace'
        arrays: 'unique',                 // 'replace' (default) | 'append' | 'prepend' | 'unique'
        paths: {
          'server.plugins': 'append',
          'server.tls': 'replace',        // objects at this path are replaced, not merged
        },
      },
    });
    // README:end
    expect(config.toObject()).toEqual({
      tags: ['a', 'b', 'c'],
      server: {
        plugins: ['auth', 'cache'],
        tls: { cert: 'b.pem' },
        limits: { rps: 10, burst: 5 },
      },
    });
  });

  it('Plugins', async () => {
    const key = 'readme-test-key';
    vi.stubEnv('CONFIG_ENCRYPTION_KEY', key);
    vi.stubEnv('DB_HOST', 'db.internal');
    write(
      'myapp.config.yaml',
      `port: 3000\ndatabase:\n  host: \${env:DB_HOST}\n  url: postgres://\${database.host}\n  password: ${encrypt('s3cret', key)}\n`
    );
    // README:begin
    const config = await loadConfig({
      name: 'myapp',
      plugins: [
        interpolationPlugin(),
        encryptionPlugin({ key: process.env.CONFIG_ENCRYPTION_KEY }),
        validationPlugin({
          schema: {
            type: 'object',
            required: ['port', 'database'],
            properties: {
              port: { type: 'integer', minimum: 1, maximum: 65535 },
              database: {
                type: 'object',
                required: ['host'],
                properties: { host: { type: 'string', format: 'hostname' }, pool: { type: 'integer', default: 10 } },
              },
            },
          },
        }),
      ],
    });
    // README:end
    expect(config.toObject()).toEqual({
      port: 3000,
      database: {
        host: 'db.internal',
        url: 'postgres://db.internal',
        password: 's3cret',
        pool: 10,
      },
    });
  });

  it('Encryption', () => {
    const key = 'readme-test-key';
    const logs = captureLogs();
    // README:begin
    encrypt('s3cret', key); // 'ENC:...' – paste into your config file
    // README:end
    const value = encrypt('s3cret', key);
    expect(value).toMatch(/^ENC:/);
    expect(decrypt(value, key)).toBe('s3cret');
    expect(logs).toEqual([]);
  });

  it('Writing a plugin', async () => {
    const logs = captureLogs();
    const file = write('myapp.config.json', '{"port":3000}');
    // README:begin
    const stamp: ConfigPlugin = {
      name: 'stamp',
      version: '1.0.0',
      install(kernel) {
        kernel.on('config:loaded', data => {
          const { files } = data as { files: string[] }; // event payloads are `unknown`
          console.log('loaded', files);
        });
      },
      onBeforeLoad: options => options,                 // adjust load options
      onAfterParse: (data, format) => data,             // per file
      onAfterMerge: config => ({ ...(config as object), loadedAt: Date.now() }),
      onGet: (path, value) => value,
      onSet: (path, value) => value,
      onChange: event => {},                            // after a watched file changed
    };
    // README:end
    const config = await loadConfig({ name: 'myapp', plugins: [stamp] });
    expect(config.get('port')).toBe(3000);
    expect(config.get('loadedAt')).toEqual(expect.any(Number));
    expect(logs).toEqual([['loaded', [file]]]);
  });

  it('Watching for changes', async () => {
    const logs = captureLogs();
    const errors = captureLogs('error');
    const file = write('myapp.config.yaml', 'port: 3000\n');
    // README:begin
    const config = await loadConfig({ name: 'myapp', watch: true, watchOptions: { debounce: 200 } });

    config.on('change', ({ path, oldValue, newValue, file }) => {
      console.log(`${path}: ${oldValue} → ${newValue} (${file})`);
    });
    config.on('error', error => {
      console.error('Reload failed; keeping the previous configuration:', error.message);
    });
    // README:end
    try {
      write('myapp.config.yaml', 'port: 4000\n');
      await vi.waitFor(() => expect(logs).toEqual([[`port: 3000 → 4000 (${file})`]]), {
        timeout: 5000,
      });
      write('myapp.config.yaml', 'port: [\n');
      await vi.waitFor(() => expect(errors).toHaveLength(1), { timeout: 5000 });
      expect(errors[0]![0]).toBe('Reload failed; keeping the previous configuration:');
      expect(config.get('port')).toBe(4000);
    } finally {
      // README:begin
      // later
      config.unwatch();
      // README:end
    }
  });
});

describe('README drift guard', () => {
  it('every README example is reproduced verbatim in this file', () => {
    const source = readFileSync(thisFile, 'utf8');
    const normalize = (text: string) =>
      text
        .split('\n')
        .filter((line) => !line.startsWith('import '))
        .join('\n')
        .replace(/\s+/g, ' ')
        .trim();
    const reproduced = [...source.matchAll(/\/\/ README:begin\n([\s\S]*?)\/\/ README:end/g)].map(
      (m) => normalize(m[1]!)
    );
    const blocks = [
      ...readme.matchAll(/```(?:typescript|ts|tsx|js|javascript)\n([\s\S]*?)```/g),
    ].map((m) => normalize(m[1]!));
    // The watching example is split around the test's assertions
    const joined = reproduced.join(' ');
    for (const code of blocks) {
      expect(joined, code.slice(0, 60)).toContain(code);
    }
    expect(blocks).toHaveLength(7);
  });
});
