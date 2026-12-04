import { describe, it, expect, beforeEach, afterEach } from 'vitest';
/**
 * Regression tests for the 2.0.1 fixes. Each block failed against 2.0.0.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createConfig, loadConfig } from '../index.js';
import { ConfigNotFoundError, PluginError, ValidationError } from '../errors.js';
import { interpolationPlugin } from '../plugins/optional/interpolation.js';
import { validationPlugin } from '../plugins/optional/validation.js';
import { createKernel } from '../kernel.js';
import type { ConfigPlugin } from '../types.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oxog-config-2.0.1-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.OXOG_REGRESSION_HOME;
});

describe('a lone .env is not a configuration file (2.0.1)', () => {
  it('throws ConfigNotFoundError when only .env exists', async () => {
    writeFileSync(join(dir, '.env'), 'X_PORT=1\n');
    await expect(loadConfig({ name: 'x', cwd: dir })).rejects.toBeInstanceOf(ConfigNotFoundError);
  });

  it('still applies .env next to a real config file, or with defaults', async () => {
    writeFileSync(join(dir, '.env'), 'X_PORT=8080\n');
    const withDefaults = await loadConfig({ name: 'x', cwd: dir, defaults: { port: 1 } });
    expect(withDefaults.get('port')).toBe(8080);

    writeFileSync(join(dir, 'x.config.json'), '{"host":"h"}');
    const withFile = await loadConfig({ name: 'x', cwd: dir });
    expect(withFile.toObject()).toEqual({ host: 'h', port: 8080 });
  });

  it('an explicitly listed file counts, whatever its format', async () => {
    const file = join(dir, 'settings.env');
    writeFileSync(file, 'X_PORT=9\n');
    const config = await loadConfig({ name: 'x', cwd: dir, paths: [file] });
    expect(config.files()).toEqual([file]);
  });
});

describe('createConfig() runs plugin hooks (2.0.1)', () => {
  it('interpolation resolves ${env:...} and ${path} references', () => {
    process.env.OXOG_REGRESSION_HOME = '/home/test';
    const config = createConfig({ home: '${env:OXOG_REGRESSION_HOME}', a: 1, b: '${a}' }, [
      interpolationPlugin(),
    ]);
    expect(config.toObject()).toEqual({ home: '/home/test', a: 1, b: 1 });
  });

  it('validation rejects invalid data', () => {
    const plugin = validationPlugin({
      schema: { type: 'object', properties: { port: { type: 'number' } } },
    });
    expect(() => createConfig({ port: 'x' }, [plugin])).toThrow(ValidationError);
    expect(createConfig({ port: 1 }, [plugin]).get('port')).toBe(1);
  });

  it('a hook may return nothing, or must return an object', () => {
    const noop: ConfigPlugin = {
      name: 'noop',
      version: '1.0.0',
      install() {},
      onAfterMerge: () => undefined,
    };
    expect(createConfig({ a: 1 }, [noop]).get('a')).toBe(1);
    const bad: ConfigPlugin = {
      name: 'bad',
      version: '1.0.0',
      install() {},
      onAfterMerge: () => 'nope',
    };
    expect(() => createConfig({ a: 1 }, [bad])).toThrow(/must return an object/);
  });

  it('async onAfterMerge hooks are rejected with a pointer to loadConfig()', () => {
    const asyncPlugin: ConfigPlugin = {
      name: 'async',
      version: '1.0.0',
      install() {},
      onAfterMerge: () => Promise.reject(new Error('never awaited')),
    };
    expect(() => createConfig({ a: 1 }, [asyncPlugin])).toThrow(PluginError);
    expect(() => createConfig({ a: 1 }, [asyncPlugin])).toThrow(/loadConfig/);
  });

  it('createConfig() without plugins copies its input as before', () => {
    const data = { a: { b: 1 } };
    const config = createConfig(data);
    expect(config.toObject()).toEqual(data);
    expect(config.toObject()).not.toBe(data);
  });
});

describe('onDestroy is called (2.0.1)', () => {
  function tracked(name: string, calls: string[], extra: Partial<ConfigPlugin> = {}): ConfigPlugin {
    return {
      name,
      version: '1.0.0',
      install() {},
      onDestroy: () => void calls.push(name),
      ...extra,
    };
  }

  it('config.destroy() calls onDestroy in reverse install order and removes the plugins', async () => {
    const calls: string[] = [];
    const config = createConfig({ a: 1 }, [tracked('first', calls), tracked('second', calls)]);
    config.use({ name: 'plain', version: '1.0.0', install() {} });
    await config.destroy();
    expect(calls).toEqual(['second', 'first']);
    expect(config.plugins()).toEqual([]);
  });

  it('config.destroy() stops watching and waits for async hooks', async () => {
    writeFileSync(join(dir, 'w.config.json'), '{"a":1}');
    const calls: string[] = [];
    const plugin = tracked('slow', calls, {
      onDestroy: () =>
        new Promise<void>((resolve) =>
          setTimeout(() => {
            calls.push('slow');
            resolve();
          }, 5)
        ),
    });
    const config = await loadConfig({
      name: 'w',
      cwd: dir,
      envPrefix: false,
      plugins: [plugin],
      watch: true,
    });
    const stopped: string[] = [];
    config.on('watch:stop', () => stopped.push('stop'));
    await config.destroy();
    expect(calls).toEqual(['slow']);
    expect(stopped).toEqual(['stop']);
  });

  it('config.destroy() reports a failing hook after tearing everything down', async () => {
    const calls: string[] = [];
    const errors: Error[] = [];
    const failing = tracked('failing', calls, {
      onDestroy: () => {
        throw new Error('boom');
      },
      onError: (error) => void errors.push(error),
    });
    const config = createConfig({ a: 1 }, [tracked('ok', calls), failing]);
    await expect(config.destroy()).rejects.toThrow(/failed in onDestroy: boom/);
    expect(calls).toEqual(['ok']);
    expect(errors.map((error) => error.message)).toEqual(['boom']);
    expect(config.plugins()).toEqual([]);
  });

  it('kernel.plugins.unregister() calls onDestroy of installed plugins', async () => {
    const calls: string[] = [];
    const errors: string[] = [];
    const kernel = createKernel({ name: 'k', env: 'test', config: {} });
    kernel.plugins.use(tracked('sync', calls));
    kernel.plugins.use(
      tracked('rejects', calls, {
        onDestroy: () => Promise.reject(new Error('later')),
        onError: (error) => void errors.push(error.message),
      })
    );
    kernel.plugins.use(
      tracked('throws', calls, {
        onDestroy: () => {
          // eslint-disable-next-line @typescript-eslint/only-throw-error -- a plugin that throws a non-Error value
          throw 'plain';
        },
      })
    );
    kernel.plugins.register(tracked('registered-only', calls));

    kernel.plugins.unregister('sync');
    kernel.plugins.unregister('rejects');
    expect(() => kernel.plugins.unregister('throws')).toThrow(PluginError);
    kernel.plugins.unregister('registered-only');
    kernel.plugins.unregister('missing');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(calls).toEqual(['sync']);
    expect(errors).toEqual(['later']);
    expect(kernel.plugins.list()).toEqual([]);
  });
});

describe('a plugin onError that fails', () => {
  async function warnings(run: () => Promise<unknown>): Promise<string[]> {
    const seen: string[] = [];
    const listener = (warning: Error): void => {
      seen.push(warning.message);
    };
    process.on('warning', listener);
    try {
      await run();
      await new Promise((resolve) => setTimeout(resolve, 10));
    } finally {
      process.off('warning', listener);
    }
    return seen;
  }

  it('does not replace the hook error the caller gets', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cfg-onerror-'));
    try {
      writeFileSync(join(dir, 'app.config.json'), '{}');
      let message = '';
      const seen = await warnings(() =>
        loadConfig({
          name: 'app',
          cwd: dir,
          plugins: [
            {
              name: 'p',
              version: '1.0.0',
              install() {},
              onAfterParse() {
                throw new Error('hook failed');
              },
              onError() {
                throw new Error('onError failed');
              },
            },
          ],
        }).catch((error: Error) => {
          message = error.message;
        })
      );
      expect(message).toBe("Plugin 'p' failed in onAfterParse: hook failed");
      expect(seen).toContain("@oxog/config plugin 'p' onError failed: onError failed");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is not an unhandled rejection after an async onDestroy fails', async () => {
    const unhandled: unknown[] = [];
    const probe = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', probe);
    try {
      const kernel = createKernel({ name: 'k', env: 'test', config: {} });
      kernel.plugins.use({
        name: 'd',
        version: '1.0.0',
        install() {},
        onDestroy: () => Promise.reject(new Error('destroy failed')),
        // An async onError: the type says `void`, but a returned promise must still be handled
        // eslint-disable-next-line @typescript-eslint/no-misused-promises
        onError: () => Promise.reject(new Error('onError failed')),
      });
      const seen = await warnings(() => {
        kernel.plugins.unregister('d');
        return Promise.resolve();
      });
      expect(seen).toContain("@oxog/config plugin 'd' onError failed: onError failed");
    } finally {
      process.off('unhandledRejection', probe);
    }
    expect(unhandled).toEqual([]);
  });
});
