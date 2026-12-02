import { describe, it, expect } from 'vitest';
/**
 * Tests for the env override utilities and the validation, interpolation,
 * encryption and defaults plugins.
 */

import { applyEnvOverrides, coerceEnvValue, defaultEnvPrefix } from '../utils/env-overrides.js';
import { validateSchema, validationPlugin } from '../plugins/optional/validation.js';
import type { ValidationSchema } from '../plugins/optional/validation.js';
import { interpolationPlugin } from '../plugins/optional/interpolation.js';
import { encryptionPlugin } from '../plugins/optional/encryption.js';
import { cachePlugin } from '../plugins/optional/cache.js';
import { watchPlugin } from '../plugins/optional/watch.js';
import { defaultsPlugin } from '../plugins/core/defaults.js';
import { ConfigError, EncryptionError, ValidationError } from '../errors.js';
import { encrypt } from '../utils/crypto.js';
import type { ConfigKernel } from '../types.js';

const fakeKernel = () =>
  ({ context: { name: 'app', env: 'test', config: {} } }) as unknown as ConfigKernel;

describe('defaultEnvPrefix', () => {
  it('upper-cases and normalizes the name', () => {
    expect(defaultEnvPrefix('my-app')).toBe('MY_APP_');
    expect(defaultEnvPrefix('@scope/pkg')).toBe('SCOPE_PKG_');
    expect(defaultEnvPrefix('---')).toBe('');
  });
});

describe('coerceEnvValue', () => {
  it('coerces to the existing type', () => {
    expect(coerceEnvValue('x', 'old')).toBe('x');
    expect(coerceEnvValue(' 42 ', 1)).toBe(42);
    expect(coerceEnvValue('OFF', true)).toBe(false);
    expect(coerceEnvValue('on', false)).toBe(true);
    expect(coerceEnvValue('a, b', [])).toEqual(['a', 'b']);
    expect(coerceEnvValue('', ['x'])).toEqual([]);
    expect(coerceEnvValue('[1,2]', [])).toEqual([1, 2]);
    expect(coerceEnvValue('{"a":1}', { b: 2 })).toEqual({ a: 1 });
  });

  it('rejects impossible conversions', () => {
    expect(() => coerceEnvValue('', 1, 'V')).toThrow('V must be a number');
    expect(() => coerceEnvValue('maybe', true, 'V')).toThrow('a boolean');
    expect(() => coerceEnvValue('[1,', [], 'V')).toThrow('a JSON array');
    expect(() => coerceEnvValue('{"a":1}', [], 'V')).not.toThrow();
    expect(() => coerceEnvValue('[1]', { a: 1 }, 'V')).toThrow('a JSON object');
    expect(() => coerceEnvValue('nope', { a: 1 }, 'V')).toThrow('a JSON object');
  });

  it('infers conservatively without an existing value', () => {
    expect(coerceEnvValue('true', undefined)).toBe(true);
    expect(coerceEnvValue('false', null)).toBe(false);
    expect(coerceEnvValue('-1.5', undefined)).toBe(-1.5);
    expect(coerceEnvValue('007', undefined)).toBe('007');
    expect(coerceEnvValue('99999999999999999999', undefined)).toBe('99999999999999999999');
    expect(coerceEnvValue('hello', undefined)).toBe('hello');
  });
});

describe('applyEnvOverrides', () => {
  it('replaces non-object intermediates and skips empty segments', () => {
    const config: Record<string, unknown> = { db: 'url' };
    const applied = applyEnvOverrides(
      config,
      { APP_DB__HOST: 'h', APP_BAD____X: '1', APP_: 'ignored', APP_UNSET: undefined, OTHER: '1' },
      'APP_'
    );
    expect(config).toEqual({ db: { host: 'h' } });
    expect(applied).toEqual(['db.host']);
  });

  it('does nothing without a prefix and rejects an empty separator', () => {
    const config = { a: 1 };
    expect(applyEnvOverrides(config, { A: '2' }, '')).toEqual([]);
    expect(() => applyEnvOverrides(config, {}, 'APP_', '')).toThrow(ConfigError);
  });
});

describe('validationPlugin', () => {
  const run = (schema: ValidationSchema, data: unknown) => validateSchema(data, schema);

  it('checks types, including integer and type unions', () => {
    expect(run({ type: 'integer' }, 1.5)).toHaveLength(1);
    expect(run({ type: ['string', 'null'] }, null)).toHaveLength(0);
    expect(run({ type: 'number' }, Number.NaN)).toHaveLength(1);
    expect(run({ type: 'object' }, [])[0]!.actual).toBe('array');
    expect(run({ type: 'string' }, new Date())[0]!.actual).toBe('date');
  });

  it('checks enum, const and numeric bounds', () => {
    expect(run({ enum: [{ a: [1] }] }, { a: [1] })).toHaveLength(0);
    expect(run({ enum: ['a'] }, 'b')).toHaveLength(1);
    expect(run({ const: 3 }, 4)).toHaveLength(1);
    expect(run({ minimum: 1, maximum: 2 }, 0)).toHaveLength(1);
    expect(run({ minimum: 1, maximum: 2 }, 3)).toHaveLength(1);
    expect(run({ exclusiveMinimum: 1, exclusiveMaximum: 2 }, 1)).toHaveLength(1);
    expect(run({ exclusiveMinimum: 1, exclusiveMaximum: 2 }, 2)).toHaveLength(1);
    expect(run({ multipleOf: 0.1 }, 0.3)).toHaveLength(0);
    expect(run({ multipleOf: 5 }, 7)).toHaveLength(1);
  });

  it('checks strings and formats', () => {
    expect(run({ minLength: 2 }, 'é')).toHaveLength(1);
    expect(run({ maxLength: 1 }, 'ab')).toHaveLength(1);
    expect(run({ pattern: '^a' }, 'ba')).toHaveLength(1);
    const valid: Record<string, string> = {
      email: 'a@b.co',
      uri: 'https://x.dev/p',
      url: 'postgres://h:5432/db',
      hostname: 'db.internal',
      ipv4: '10.0.0.1',
      port: '8080',
      'date-time': '2026-01-02T03:04:05Z',
    };
    for (const [format, value] of Object.entries(valid)) {
      expect(run({ format }, value)).toHaveLength(0);
      expect(run({ format }, 'not valid!')).toHaveLength(1);
    }
    expect(run({ format: 'ipv4' }, '10.0.0.01')).toHaveLength(1);
    expect(run({ format: 'unknown-format' }, 'anything')).toHaveLength(0);
  });

  it('checks arrays', () => {
    expect(run({ minItems: 2 }, [1])).toHaveLength(1);
    expect(run({ maxItems: 1 }, [1, 2])).toHaveLength(1);
    expect(run({ uniqueItems: true }, [{ a: 1 }, { a: 1 }])).toHaveLength(1);
    const issues = run({ items: { type: 'number' } }, [1, 'x']);
    expect(issues[0]!.path).toBe('[1]');
  });

  it('checks objects, nested paths and additional properties', () => {
    const schema: ValidationSchema = {
      type: 'object',
      required: ['db'],
      properties: {
        db: { type: 'object', required: ['host'], properties: { port: { type: 'integer' } } },
      },
      additionalProperties: false,
    };
    expect(
      run(schema, { db: { port: 'x' }, extra: 1 })
        .map((issue) => issue.path)
        .sort()
    ).toEqual(['db.host', 'db.port', 'extra']);
    expect(run({ additionalProperties: { type: 'string' } }, { a: 1 })[0]!.path).toBe('a');
    expect(run({ additionalProperties: true }, { a: 1 })).toHaveLength(0);
  });

  it('supports composition keywords', () => {
    expect(run({ allOf: [{ minimum: 1 }, { maximum: 3 }] }, 5)).toHaveLength(1);
    expect(run({ anyOf: [{ type: 'string' }, { type: 'number' }] }, true)).toHaveLength(1);
    expect(run({ oneOf: [{ minimum: 0 }, { maximum: 10 }] }, 5)).toHaveLength(1);
    expect(run({ oneOf: [{ minimum: 0 }, { maximum: -1 }] }, 5)).toHaveLength(0);
    expect(run({ not: { type: 'string' } }, 's')).toHaveLength(1);
  });

  it('applies schema defaults and summarizes many issues', () => {
    const plugin = validationPlugin({
      schema: {
        type: 'object',
        properties: {
          pool: {
            type: 'object',
            default: {},
            properties: { size: { type: 'integer', default: 10 } },
          },
        },
      },
    });
    plugin.install(fakeKernel());
    expect(plugin.onAfterMerge!({})).toEqual({ pool: { size: 10 } });

    const strict = validationPlugin({
      schema: { required: ['a', 'b', 'c', 'd', 'e', 'f'] },
      useDefaults: false,
    });
    expect(() => strict.onAfterMerge!({})).toThrow(/and 1 more/);
    try {
      strict.onAfterMerge!({});
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).errors).toHaveLength(6);
    }
  });
});

describe('interpolationPlugin', () => {
  const resolve = (
    data: Record<string, unknown>,
    env: Record<string, string> = {},
    allowEnv = true
  ) => interpolationPlugin({ env, allowEnv }).onAfterMerge!(data) as Record<string, unknown>;

  it('resolves references, nested chains, arrays and objects', () => {
    expect(
      resolve({
        a: { b: 'x' },
        c: '${a.b}-${a.b}',
        d: '${c}!',
        list: ['${a.b}', 1],
        obj: 'value: ${a}',
        when: new Date(0),
        escaped: '$${a.b}',
      })
    ).toEqual({
      a: { b: 'x' },
      c: 'x-x',
      d: 'x-x!',
      list: ['x', 1],
      obj: 'value: {"b":"x"}',
      when: new Date(0),
      escaped: '${a.b}',
    });
  });

  it('reads environment variables with fallbacks', () => {
    expect(
      resolve(
        { a: '${env:HOME}', b: '${env:MISSING:-dflt}', c: '${env:EMPTY:-x}' },
        { HOME: '/h', EMPTY: '' }
      )
    ).toEqual({
      a: '/h',
      b: 'dflt',
      c: 'x',
    });
  });

  it('reports errors', () => {
    expect(() => resolve({ a: '${missing}' })).toThrow("Unresolved reference 'missing'");
    expect(() => resolve({ a: '${}' })).toThrow('Empty reference');
    expect(() => resolve({ a: '${b}', b: '${a}' })).toThrow('Circular reference');
    expect(() => resolve({ a: '${env:HOME}' }, {}, false)).toThrow(
      'Environment references are disabled'
    );
  });

  it('uses process.env by default', () => {
    process.env.OXOG_INTERPOLATION_TEST = 'yes';
    try {
      expect(interpolationPlugin().onAfterMerge!({ a: '${env:OXOG_INTERPOLATION_TEST}' })).toEqual({
        a: 'yes',
      });
    } finally {
      delete process.env.OXOG_INTERPOLATION_TEST;
    }
  });
});

describe('encryptionPlugin', () => {
  it('decrypts nested values and arrays and leaves other values alone', () => {
    const plugin = encryptionPlugin({ key: 'k' });
    expect(
      plugin.onAfterMerge!({
        a: encrypt('1', 'k'),
        b: [encrypt('2', 'k'), 3],
        c: { d: 'plain', e: null },
        f: new Date(0),
      })
    ).toEqual({ a: '1', b: ['2', 3], c: { d: 'plain', e: null }, f: new Date(0) });
  });

  it('requires a key and reads CONFIG_ENCRYPTION_KEY', () => {
    const plugin = encryptionPlugin();
    expect(() => plugin.onAfterMerge!({})).toThrow(EncryptionError);
    process.env.CONFIG_ENCRYPTION_KEY = 'env-key';
    try {
      expect(plugin.onAfterMerge!({ a: encrypt('v', 'env-key') })).toEqual({ a: 'v' });
    } finally {
      delete process.env.CONFIG_ENCRYPTION_KEY;
    }
  });

  it('names the failing path', () => {
    expect(() => encryptionPlugin({ key: 'k' }).onAfterMerge!({ list: ['ENC:garbage'] })).toThrow(
      "'list[0]'"
    );
    expect(() => encryptionPlugin({ key: 'k' }).onAfterMerge!('ENC:garbage')).toThrow("'<root>'");
  });
});

describe('other plugins', () => {
  it('watchPlugin records watch options; cachePlugin is a no-op', () => {
    const kernel = fakeKernel();
    watchPlugin({ debounce: 5 }).install(kernel);
    expect(kernel.context.watch).toEqual({ debounce: 5 });
    expect(() => cachePlugin().install(kernel)).not.toThrow();
  });

  it('defaultsPlugin fills nested defaults without overriding values', () => {
    const plugin = defaultsPlugin({ db: { host: 'h', port: 1 }, list: [1] }, ['db.host']);
    plugin.install(fakeKernel());
    expect(plugin.onAfterMerge!({ db: { port: 2 } })).toEqual({
      db: { host: 'h', port: 2 },
      list: [1],
    });
    expect(() => plugin.onAfterMerge!({ db: 'url' })).toThrow('Required field missing: db.host');
    expect(defaultsPlugin({ db: { host: 'h' } }).onAfterMerge!({ db: 'url' })).toEqual({
      db: 'url',
    });
  });
});
