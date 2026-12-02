import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const manifest = JSON.parse(
  await readFile(new URL('./node_modules/@oxog/config/package.json', import.meta.url), 'utf8')
);
const require = createRequire(import.meta.url);

for (const [mode, load] of [
  ['ESM', (entry) => import(entry)],
  ['CommonJS', async (entry) => require(entry)],
]) {
  test(`${mode} loads JSON and reports the installed version`, async (t) => {
    const { createConfig, loadConfig, VERSION } = await load('@oxog/config');
    const { jsonParserPlugin } = await load('@oxog/config/plugins');
    assert.equal(VERSION, manifest.version);
    assert.equal(jsonParserPlugin().name, 'json-parser');
    assert.equal(createConfig({ port: 3000 }).get('port'), 3000);

    const cwd = await mkdtemp(join(tmpdir(), 'config-json-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    await writeFile(join(cwd, 'app.config.json'), '{"port":8080}');
    const config = await loadConfig({ name: 'app', cwd });
    assert.equal(config.get('port'), 8080);
  });

  test(`${mode} plugin errors are instances of the main entry's error classes`, async (t) => {
    const { loadConfig, ConfigError, ValidationError } = await load('@oxog/config');
    const { validationPlugin } = await load('@oxog/config/plugins');

    const cwd = await mkdtemp(join(tmpdir(), 'config-validate-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    await writeFile(join(cwd, 'app.config.json'), '{"port":0}');
    await assert.rejects(
      loadConfig({
        name: 'app',
        cwd,
        plugins: [
          validationPlugin({ schema: { properties: { port: { type: 'integer', minimum: 1 } } } }),
        ],
      }),
      (error) =>
        error instanceof ValidationError &&
        error instanceof ConfigError &&
        error.name === 'ValidationError'
    );
  });

  test(`${mode} reads YAML and applies environment overrides`, async (t) => {
    const { loadConfig } = await load('@oxog/config');
    const cwd = await mkdtemp(join(tmpdir(), 'config-yaml-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    await writeFile(join(cwd, 'svc.config.yaml'), 'server:\n  port: 80\n  hosts:\n    - a\n');
    await writeFile(join(cwd, '.env'), 'SVC_SERVER__PORT=8080\n');
    const config = await loadConfig({ name: 'svc', cwd });
    assert.deepEqual(config.toObject(), { server: { port: 8080, hosts: ['a'] } });
  });
}
