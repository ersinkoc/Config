import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import {
  ConfigNotFoundError,
  loadConfig,
  loadTypeScriptSource,
  ParseError,
  parserRegistry,
} from '@oxog/config';

// Loading .ts sources needs Node's built-in type stripping (Node 22.18+, 23.6+);
// the CI's Node 18 and 20 jobs run the remaining checks.
const typed = {
  skip: process.features.typescript ? false : 'needs Node with TypeScript type stripping',
};

async function project(t, type = 'module') {
  const cwd = await mkdtemp(join(tmpdir(), 'typed config #'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, 'package.json'), JSON.stringify({ type }));
  return cwd;
}

test(
  'discovers and merges a WrongForm TypeScript config with an imported local helper',
  typed,
  async (t) => {
    const cwd = await project(t);
    await writeFile(join(cwd, 'shared.ts'), 'export const port: number = 3000;');
    await writeFile(join(cwd, 'wrongform.config.json'), '{"database":{"poolSize":10}}');
    await writeFile(
      join(cwd, 'wrongform.config.ts'),
      "import { port } from './shared.ts'; export default { port, database: { tls: true } };"
    );
    await writeFile(join(cwd, 'wrongform.config.production.mts'), 'export default { port: 8080 };');

    const config = await loadConfig({
      name: 'wrongform',
      cwd,
      env: 'production',
      defaults: { mode: 'all' },
    });

    assert.deepEqual(config.toObject(), {
      mode: 'all',
      port: 8080,
      database: { poolSize: 10, tls: true },
    });
  }
);

test(
  'resolves explicit paths relative to cwd, gives them precedence and deduplicates them',
  typed,
  async (t) => {
    const cwd = await project(t);
    await writeFile(
      join(cwd, 'wrongform.config.ts'),
      'export default { plugins: ["audit"], port: 3000 };'
    );
    await writeFile(join(cwd, 'override.config.ts'), 'export default { port: 8080 };');

    const config = await loadConfig({
      name: 'wrongform',
      cwd,
      paths: ['./wrongform.config.ts', './override.config.ts'],
      mergeStrategy: { paths: { plugins: 'append' } },
    });

    assert.deepEqual(config.toObject(), { plugins: ['audit'], port: 8080 });
  }
);

test(
  'reloads changes to the entry and keeps the last settings when the new file fails',
  typed,
  async (t) => {
    const cwd = await project(t);
    const file = join(cwd, 'wrongform.config.ts');
    await writeFile(file, 'export default { port: 3000 };');
    const config = await loadConfig({ name: 'wrongform', cwd });
    await writeFile(file, 'export default { port: 8080 };');
    await config.reload();
    assert.equal(config.get('port'), 8080);

    await writeFile(file, 'throw new Error("private config value");');
    await assert.rejects(config.reload(), (error) => {
      assert.ok(error instanceof ParseError);
      assert.equal(error.file, file);
      assert.doesNotMatch(error.stack, /private config value/);
      assert.equal(error.cause, undefined);
      return true;
    });
    assert.equal(config.get('port'), 8080);
  }
);

test('rejects missing and invalid explicit TypeScript sources', async (t) => {
  const cwd = await project(t);
  await assert.rejects(
    loadConfig({ name: 'wrongform', cwd, paths: ['missing.ts'] }),
    ConfigNotFoundError
  );
  await writeFile(join(cwd, 'no-default.ts'), 'export const port: number = 3000;');
  await writeFile(join(cwd, 'invalid.ts'), 'export default ["not a config object"];');
  for (const path of ['no-default.ts', 'invalid.ts']) {
    await assert.rejects(loadConfig({ name: 'wrongform', cwd, paths: [path] }), ParseError);
  }
});

test(
  'loads an explicit TypeScript ES module from a CommonJS project and consumer',
  typed,
  async (t) => {
    const cwd = await project(t, 'commonjs');
    await writeFile(join(cwd, 'wrongform.config.mts'), 'export default { port: 3000 as number };');
    const require = createRequire(import.meta.url);
    const { loadConfig: loadFromCjs } = require('@oxog/config');
    const config = await loadFromCjs({ name: 'wrongform', cwd });
    assert.equal(config.get('port'), 3000);
  }
);

test('honors a custom parser registered before loading a TypeScript path', async (t) => {
  const cwd = await project(t);
  await writeFile(join(cwd, 'wrongform.config.ts'), 'port: 3000');
  parserRegistry.register({
    format: 'custom',
    extensions: ['.ts'],
    priority: 100,
    parse(content) {
      assert.equal(content, 'port: 3000');
      return { port: 3000 };
    },
    stringify: JSON.stringify,
  });
  t.after(() => parserRegistry.unregister('.ts'));
  const config = await loadConfig({ name: 'wrongform', cwd });
  assert.equal(config.get('port'), 3000);
});

test('reads a single TypeScript source through the public file loader', typed, async (t) => {
  const cwd = await project(t);
  await writeFile(join(cwd, 'wrongform.config.ts'), 'throw new Error("Wrong file");');
  const file = join(cwd, 'selected.mts');
  await writeFile(file, 'export default { port: 3000 };');

  assert.deepEqual(await loadTypeScriptSource(file), { port: 3000 });
});

test('preserves strict mode in both CommonJS bundles', async () => {
  const require = createRequire(import.meta.url);
  for (const entry of ['@oxog/config', '@oxog/config/plugins']) {
    const bundle = await readFile(require.resolve(entry), 'utf8');
    assert.match(bundle, /^['"]use strict['"];\s*/u);
  }
});
