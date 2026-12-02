import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
/**
 * Integration tests for ConfigImpl against a real file system.
 */

import { mkdtempSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigImpl, createConfigInstance } from '../config.js';
import { createConfig, defineConfig, loadConfig } from '../index.js';
import {
  ConfigError,
  ConfigNotFoundError,
  EncryptionError,
  ParseError,
  PluginError,
  RequiredFieldError,
  ValidationError,
} from '../errors.js';
import { encrypt } from '../utils/crypto.js';
import { encryptionPlugin } from '../plugins/optional/encryption.js';
import { interpolationPlugin } from '../plugins/optional/interpolation.js';
import { validationPlugin } from '../plugins/optional/validation.js';
import { watchPlugin } from '../plugins/optional/watch.js';
import { mergePlugin } from '../plugins/core/merge.js';
import type { ConfigChangeEvent, ConfigPlugin } from '../types.js';

let dir: string;
const envKeys: string[] = [];

function write(name: string, content: string): string {
  const file = join(dir, name);
  writeFileSync(file, content);
  return file;
}

function setEnv(key: string, value: string): void {
  envKeys.push(key);
  process.env[key] = value;
}

function waitFor<T>(register: (resolve: (value: T) => void) => void, timeout = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for event')), timeout);
    register((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oxog-config-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  for (const key of envKeys.splice(0)) {
    delete process.env[key];
  }
});

describe('loading', () => {
  it('merges base, environment, local and explicit files in order', async () => {
    write(
      'app.config.json',
      JSON.stringify({ port: 1, db: { host: 'base', port: 5432 }, name: 'base' })
    );
    write('app.config.production.json', JSON.stringify({ port: 2, db: { host: 'prod' } }));
    write('app.config.local.json', JSON.stringify({ port: 3 }));
    write('extra.json', JSON.stringify({ name: 'extra' }));

    const config = await loadConfig({
      name: 'app',
      cwd: dir,
      env: 'production',
      paths: ['extra.json'],
    });

    expect(config.toObject()).toEqual({ port: 3, db: { host: 'prod', port: 5432 }, name: 'extra' });
    expect(config.files().map((file) => file.slice(dir.length + 1))).toEqual([
      'app.config.json',
      'app.config.production.json',
      'app.config.local.json',
      'extra.json',
    ]);
  });

  it('loads YAML, TOML and INI files', async () => {
    write('app.config.yaml', 'server:\n  port: 8080\n  hosts:\n    - a\n    - b\n');
    write('app.config.toml', '[db]\nhost = "localhost"\nport = 5432\n');
    write('app.config.ini', '[cache]\nttl = 60\n');

    const config = await loadConfig({ name: 'app', cwd: dir });

    expect(config.get('server.port')).toBe(8080);
    expect(config.get('server.hosts')).toEqual(['a', 'b']);
    expect(config.get('db.host')).toBe('localhost');
    expect(config.get('cache.ttl')).toBe(60);
  });

  it('applies defaults beneath loaded files without mutating them', async () => {
    write('app.config.json', JSON.stringify({ db: { host: 'file' } }));
    const defaults = { db: { host: 'default', port: 5432 }, debug: false };

    const config = await loadConfig({ name: 'app', cwd: dir, defaults });
    config.set('db.port', 1);

    expect(config.toObject()).toEqual({ db: { host: 'file', port: 1 }, debug: false });
    expect(defaults).toEqual({ db: { host: 'default', port: 5432 }, debug: false });
  });

  it('works with defaults only when no files exist', async () => {
    const config = await loadConfig({ name: 'app', cwd: dir, defaults: { port: 3000 } });
    expect(config.get('port')).toBe(3000);
    expect(config.files()).toEqual([]);
  });

  it('throws ConfigNotFoundError without files or defaults', async () => {
    await expect(loadConfig({ name: 'app', cwd: dir })).rejects.toBeInstanceOf(ConfigNotFoundError);
  });

  it('throws when an explicit path is missing', async () => {
    await expect(
      loadConfig({ name: 'app', cwd: dir, paths: ['missing.json'], defaults: {} })
    ).rejects.toBeInstanceOf(ConfigNotFoundError);
  });

  it('reports parse errors with the file instead of skipping the file', async () => {
    const file = write('app.config.json', '{"port": 1,');

    const error = await loadConfig({ name: 'app', cwd: dir }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ParseError);
    expect((error as ParseError).file).toBe(file);
  });

  it('wraps unexpected parser exceptions in ParseError', async () => {
    write('app.config.json', '{}');
    const { parserRegistry } = await import('../parsers/index.js');
    const parser = {
      format: 'boom',
      extensions: ['.boom'],
      priority: 1,
      parse: () => {
        throw new TypeError('kaboom');
      },
      stringify: () => '',
    };
    parserRegistry.register(parser);
    write('x.boom', 'irrelevant');
    try {
      await expect(loadConfig({ name: 'app', cwd: dir, paths: ['x.boom'] })).rejects.toThrow(
        ParseError
      );
    } finally {
      parserRegistry.unregister('.boom');
    }
  });

  it('rejects unsupported formats and non-object roots', async () => {
    write('settings.txt', 'port=1');
    await expect(loadConfig({ name: 'app', cwd: dir, paths: ['settings.txt'] })).rejects.toThrow(
      'Unsupported configuration format'
    );

    write('list.json', '[1, 2]');
    await expect(loadConfig({ name: 'app', cwd: dir, paths: ['list.json'] })).rejects.toThrow(
      'Configuration root must be an object'
    );
  });

  it('treats an empty document as an empty object', async () => {
    write('app.config.yaml', '');
    const config = await loadConfig({ name: 'app', cwd: dir, defaults: { a: 1 } });
    expect(config.toObject()).toEqual({ a: 1 });
  });

  it('validates the environment against `environments`', async () => {
    write('app.config.json', '{}');
    const error = await loadConfig({
      name: 'app',
      cwd: dir,
      env: 'prod',
      environments: ['development', 'production'],
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).code).toBe('INVALID_ENVIRONMENT');
  });

  it('defaults the environment to NODE_ENV', async () => {
    write('app.config.json', JSON.stringify({ mode: 'base' }));
    write('app.config.test.json', JSON.stringify({ mode: 'test' }));
    const config = await loadConfig({ name: 'app', cwd: dir });
    expect(config.get('mode')).toBe(process.env.NODE_ENV === 'test' ? 'test' : 'base');
  });

  it('enforces required fields', async () => {
    write('app.config.json', JSON.stringify({ db: {} }));
    await expect(
      loadConfig({ name: 'app', cwd: dir, required: ['db.host'] })
    ).rejects.toBeInstanceOf(RequiredFieldError);
  });

  it('rejects an empty name', () => {
    expect(() => createConfigInstance({ name: '' })).toThrow('non-empty string');
  });

  it('uses merge strategies from options or the merge plugin', async () => {
    write('app.config.json', JSON.stringify({ list: [1, 2] }));
    write('app.config.local.json', JSON.stringify({ list: [2, 3] }));

    const fromOptions = await loadConfig({
      name: 'app',
      cwd: dir,
      mergeStrategy: { arrays: 'unique' },
    });
    expect(fromOptions.get('list')).toEqual([1, 2, 3]);

    const fromPlugin = await loadConfig({
      name: 'app',
      cwd: dir,
      plugins: [mergePlugin({ default: 'merge', arrays: 'append' })],
    });
    expect(fromPlugin.get('list')).toEqual([1, 2, 2, 3]);
  });
});

describe('environment variable overrides', () => {
  it('overrides values using the default prefix and coerces to the existing type', async () => {
    write(
      'my-app.config.json',
      JSON.stringify({ port: 1, debug: false, db: { host: 'a', maxConnections: 5 } })
    );
    setEnv('MY_APP_PORT', '8080');
    setEnv('MY_APP_DEBUG', 'yes');
    setEnv('MY_APP_DB__HOST', 'db.internal');
    setEnv('MY_APP_DB__MAX_CONNECTIONS', '20');
    setEnv('MY_APP_FEATURE__NEW', 'true');

    const config = await loadConfig({ name: 'my-app', cwd: dir });

    expect(config.toObject()).toEqual({
      port: 8080,
      debug: true,
      db: { host: 'db.internal', maxConnections: 20 },
      feature: { new: true },
    });
  });

  it('reads prefixed variables from .env files, with process.env taking precedence', async () => {
    write('app.config.json', JSON.stringify({ port: 1, host: 'h' }));
    write('.env', 'APP_PORT=2\nAPP_HOST=from-dotenv\nUNRELATED=1\n');
    setEnv('APP_HOST', 'from-process');

    const config = await loadConfig({ name: 'app', cwd: dir });

    expect(config.toObject()).toEqual({ port: 2, host: 'from-process' });
  });

  it('supports custom prefixes and separators, and can be disabled', async () => {
    write('app.config.json', JSON.stringify({ db: { host: 'a' } }));
    setEnv('CUSTOM_DB_HOST', 'b');
    setEnv('APP_DB__HOST', 'c');

    const custom = await loadConfig({
      name: 'app',
      cwd: dir,
      envPrefix: 'CUSTOM_',
      envSeparator: '_',
    });
    expect(custom.get('db.host')).toBe('b');

    const disabled = await loadConfig({ name: 'app', cwd: dir, envPrefix: false });
    expect(disabled.get('db.host')).toBe('a');
  });

  it('fails fast when a value cannot be coerced', async () => {
    write('app.config.json', JSON.stringify({ port: 1 }));
    setEnv('APP_PORT', 'eighty');

    const error = await loadConfig({ name: 'app', cwd: dir }).catch((caught: unknown) => caught);
    expect((error as ConfigError).code).toBe('ENV_COERCION');
  });

  it('cannot pollute Object.prototype', async () => {
    write('app.config.json', '{}');
    setEnv('APP___PROTO____POLLUTED', 'yes');
    setEnv('APP_CONSTRUCTOR__PROTOTYPE__POLLUTED', 'yes');

    await loadConfig({ name: 'app', cwd: dir });

    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('plugins', () => {
  it('installs plugins from options and runs load hooks in order', async () => {
    write('app.config.json', JSON.stringify({ value: 1 }));
    const calls: string[] = [];
    const plugin: ConfigPlugin = {
      name: 'probe',
      version: '1.0.0',
      install: () => calls.push('install'),
      onBeforeLoad: (options) => {
        calls.push('beforeLoad');
        return { ...options, defaults: { injected: true } };
      },
      onAfterParse: (data, format) => {
        calls.push(`afterParse:${format}`);
        return { ...(data as object), parsed: true };
      },
      onAfterMerge: (config) => {
        calls.push('afterMerge');
        return { ...(config as object), merged: true };
      },
    };

    const config = await loadConfig({ name: 'app', cwd: dir, plugins: [plugin] });

    expect(config.plugins()).toEqual(['probe']);
    expect(calls).toEqual(['install', 'beforeLoad', 'afterParse:json', 'afterMerge']);
    expect(config.toObject()).toEqual({ injected: true, value: 1, parsed: true, merged: true });
  });

  it('keeps data when hooks return undefined and rejects non-object results', async () => {
    write('app.config.json', JSON.stringify({ value: 1 }));
    const quiet: ConfigPlugin = {
      name: 'quiet',
      version: '1',
      install() {},
      onAfterMerge: () => undefined,
    };
    expect((await loadConfig({ name: 'app', cwd: dir, plugins: [quiet] })).get('value')).toBe(1);

    const broken: ConfigPlugin = {
      name: 'broken',
      version: '1',
      install() {},
      onAfterMerge: () => 42,
    };
    await expect(loadConfig({ name: 'app', cwd: dir, plugins: [broken] })).rejects.toBeInstanceOf(
      PluginError
    );
  });

  it('propagates plugin failures as PluginError and notifies onError', async () => {
    write('app.config.json', '{}');
    const onError = vi.fn();
    const plugin: ConfigPlugin = {
      name: 'failing',
      version: '1',
      install() {},
      onError,
      onAfterMerge: () => {
        throw new Error('nope');
      },
    };

    const error = await loadConfig({ name: 'app', cwd: dir, plugins: [plugin] }).catch(
      (caught: unknown) => caught
    );

    expect(error).toBeInstanceOf(PluginError);
    expect((error as PluginError).message).toContain(
      "Plugin 'failing' failed in onAfterMerge: nope"
    );
    expect(onError).toHaveBeenCalled();
  });

  it('enforces validation schemas (previously swallowed)', async () => {
    write('app.config.json', JSON.stringify({ port: 70000, mode: 'fast' }));

    const error = await loadConfig({
      name: 'app',
      cwd: dir,
      plugins: [
        validationPlugin({
          schema: {
            type: 'object',
            required: ['port', 'host'],
            properties: {
              port: { type: 'integer', minimum: 1, maximum: 65535 },
              mode: { enum: ['safe', 'strict'] },
              timeout: { type: 'number' },
            },
          },
        }),
      ],
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).errors.map((issue) => issue.path).sort()).toEqual([
      'host',
      'mode',
      'port',
    ]);
  });

  it('interpolates references and decrypts secrets', async () => {
    const secret = encrypt('s3cret', 'key-123');
    write(
      'app.config.json',
      JSON.stringify({
        db: { host: 'db', port: 5432, password: secret },
        url: 'postgres://${db.host}:${db.port}',
        port: '${db.port}',
        home: '${env:OXOG_TEST_HOME:-/home}',
      })
    );

    const config = await loadConfig({
      name: 'app',
      cwd: dir,
      plugins: [interpolationPlugin(), encryptionPlugin({ key: 'key-123' })],
    });

    expect(config.get('url')).toBe('postgres://db:5432');
    expect(config.get('port')).toBe(5432);
    expect(config.get('home')).toBe('/home');
    expect(config.get('db.password')).toBe('s3cret');
  });

  it('reports a wrong decryption key', async () => {
    write('app.config.json', JSON.stringify({ secret: encrypt('x', 'right') }));
    await expect(
      loadConfig({ name: 'app', cwd: dir, plugins: [encryptionPlugin({ key: 'wrong' })] })
    ).rejects.toBeInstanceOf(EncryptionError);
  });

  it('runs onGet and onSet hooks and propagates their errors', () => {
    const config = createConfig({ a: 1 }, [
      {
        name: 'upper',
        version: '1',
        install() {},
        onGet: (_path, value) => (typeof value === 'string' ? value.toUpperCase() : value),
        onSet: (path, value) => {
          if (path === 'locked') throw new Error('locked');
          return value;
        },
      },
    ]);

    config.set('b', 'hello');
    expect(config.get('b')).toBe('HELLO');
    expect(() => config.set('locked', 1)).toThrow(PluginError);
  });
});

describe('API', () => {
  it('serializes with JSON.stringify and returns deep copies', () => {
    const config = createConfig({ db: { host: 'a' } });
    expect(JSON.parse(JSON.stringify(config))).toEqual({ db: { host: 'a' } });

    const copy = config.toObject();
    copy.db.host = 'changed';
    expect(config.get('db.host')).toBe('a');
  });

  it('supports has, delete and defaults on get', () => {
    const config = createConfig({ a: { b: 1 } });
    expect(config.has('a.b')).toBe(true);
    expect(config.has('toString')).toBe(false);
    expect(config.delete('a.b')).toBe(true);
    expect(config.has('a.b')).toBe(false);
    expect(config.get('a.b', 5)).toBe(5);
  });

  it('types dot paths from the configuration shape', () => {
    const config = createConfig({ db: { host: 'a', port: 1 }, tags: ['x'] });
    const host: string = config.get('db.host');
    const port: number = config.get('db.port');
    const tags: string[] = config.get('tags');
    expect([host, port, tags]).toEqual(['a', 1, ['x']]);
    expect(defineConfig({ port: 1 })).toEqual({ port: 1 });
  });

  it('createConfig copies its input and reload restores it', async () => {
    const data = { port: 1 };
    const config = createConfig(data);
    config.set('port', 2);
    expect(data.port).toBe(1);

    await config.reload();
    expect(config.get('port')).toBe(1);
  });

  it('keeps the previous configuration when reload fails', async () => {
    const file = write('app.config.json', JSON.stringify({ port: 1 }));
    const config = await loadConfig({ name: 'app', cwd: dir });

    writeFileSync(file, '{ broken');
    await expect(config.reload()).rejects.toBeInstanceOf(ParseError);
    expect(config.get('port')).toBe(1);
  });

  it('emits reload with the previous and new data', async () => {
    const file = write('app.config.json', JSON.stringify({ port: 1 }));
    const config = await loadConfig({ name: 'app', cwd: dir });
    const handler = vi.fn();
    config.on('reload', handler);

    writeFileSync(file, JSON.stringify({ port: 2 }));
    await config.reload();

    expect(handler).toHaveBeenCalledWith({ oldData: { port: 1 }, newData: { port: 2 } });
    config.off('reload', handler);
    await config.reload();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('routes handler failures to error listeners or process warnings', async () => {
    const config = createConfig({});
    const warning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    try {
      config.on('reload', () => {
        throw new Error('handler failed');
      });
      await config.reload();
      expect(warning).toHaveBeenCalledWith(expect.stringContaining('handler failed'));

      const onError = vi.fn();
      config.on('error', onError);
      await config.reload();
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'handler failed' }));
    } finally {
      warning.mockRestore();
    }
  });

  it('exposes the kernel', () => {
    const config = new ConfigImpl({ name: 'app' });
    expect(config.getKernel().context.name).toBe('app');
  });
});

describe('watching', () => {
  it('emits one change event per changed path', async () => {
    const file = write(
      'app.config.json',
      JSON.stringify({ port: 1, db: { host: 'a', user: 'u' } })
    );
    const config = await loadConfig({
      name: 'app',
      cwd: dir,
      watch: true,
      watchOptions: { debounce: 20 },
    });
    const events: ConfigChangeEvent[] = [];
    const started = vi.fn();
    config.on('watch:start', started);

    try {
      const done = waitFor<void>((resolve) => {
        config.on('change', (event) => {
          events.push(event);
          if (events.length === 2) resolve();
        });
      });
      writeFileSync(file, JSON.stringify({ port: 2, db: { host: 'b', user: 'u' } }));
      await done;

      expect(events.map((event) => [event.path, event.oldValue, event.newValue])).toEqual([
        ['port', 1, 2],
        ['db.host', 'a', 'b'],
      ]);
      expect(events[0]!.file).toBe(file);
    } finally {
      config.unwatch();
    }
  });

  it('keeps watching after an atomic replace and reports errors', async () => {
    const file = write('app.config.json', JSON.stringify({ port: 1 }));
    const config = await loadConfig({
      name: 'app',
      cwd: dir,
      plugins: [watchPlugin({ debounce: 20 })],
    });

    try {
      const failed = waitFor<unknown>((resolve) => config.on('error', resolve));
      writeFileSync(file, '{ broken');
      expect(await failed).toBeInstanceOf(ParseError);
      expect(config.get('port')).toBe(1);

      const changed = waitFor<ConfigChangeEvent>((resolve) => config.on('change', resolve));
      const temp = write('tmp.json', JSON.stringify({ port: 3 }));
      renameSync(temp, file);
      expect((await changed).newValue).toBe(3);

      const again = waitFor<ConfigChangeEvent>((resolve) => config.on('change', resolve));
      writeFileSync(file, JSON.stringify({ port: 4 }));
      expect((await again).newValue).toBe(4);
    } finally {
      config.unwatch();
    }
  });

  it('calls plugin onChange hooks and reports their failures', async () => {
    const file = write('app.config.json', JSON.stringify({ port: 1 }));
    const seen: string[] = [];
    const config = await loadConfig({
      name: 'app',
      cwd: dir,
      watch: true,
      watchOptions: { debounce: 20 },
      plugins: [
        {
          name: 'observer',
          version: '1',
          install() {},
          onChange: (event) => void seen.push(event.path),
        },
        {
          name: 'faulty',
          version: '1',
          install() {},
          onChange: () => {
            throw new Error('observer failed');
          },
        },
      ],
    });

    try {
      const failed = waitFor<Error>((resolve) => config.on('error', resolve));
      writeFileSync(file, JSON.stringify({ port: 2 }));
      const error = await failed;
      expect(error).toBeInstanceOf(PluginError);
      expect(error.message).toContain('observer failed');
      expect(seen).toEqual(['port']);
    } finally {
      config.unwatch();
    }
  });

  it('warns when an error has no listeners and when async handlers reject', async () => {
    const file = write('app.config.json', JSON.stringify({ port: 1 }));
    const warning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const config = await loadConfig({
      name: 'app',
      cwd: dir,
      watch: true,
      watchOptions: { debounce: 20 },
    });
    try {
      const warned = waitFor<void>((resolve) => {
        warning.mockImplementation(() => resolve());
      });
      writeFileSync(file, '{ broken');
      await warned;
      expect(warning).toHaveBeenCalledWith(expect.stringContaining('Unhandled @oxog/config error'));

      warning.mockClear();
      const rejected = waitFor<void>((resolve) => {
        warning.mockImplementation(() => resolve());
      });
      config.on('reload', async () => {
        throw new Error('async failure');
      });
      await config.reload().catch(() => undefined);
      writeFileSync(file, JSON.stringify({ port: 5 }));
      await config.reload();
      await rejected;
      expect(warning).toHaveBeenCalledWith(expect.stringContaining('async failure'));
    } finally {
      config.unwatch();
      warning.mockRestore();
    }
  });

  it('watch and unwatch are idempotent and emit lifecycle events', async () => {
    write('app.config.json', '{}');
    const config = await loadConfig({ name: 'app', cwd: dir });
    const start = vi.fn();
    const stop = vi.fn();
    config.on('watch:start', start);
    config.on('watch:stop', stop);

    config.watch();
    config.watch();
    config.unwatch();
    config.unwatch();

    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
