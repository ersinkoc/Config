import { describe, it, expect } from 'vitest';
import * as plugins from '../plugins/index.js';

describe('the public plugins entry', () => {
  const entries = [
    ['json-parser', plugins.jsonParserPlugin(), plugins.jsonParser],
    ['env-parser', plugins.envParserPlugin(), plugins.envParser],
    ['merge', plugins.mergePlugin(), plugins.merge],
    ['defaults', plugins.defaultsPlugin(), plugins.defaults],
    ['yaml-parser', plugins.yamlParserPlugin(), plugins.yamlParser],
    ['toml-parser', plugins.tomlParserPlugin(), plugins.tomlParser],
    ['ini-parser', plugins.iniParserPlugin(), plugins.iniParser],
    ['validation', plugins.validationPlugin({ schema: {} }), plugins.validation],
    ['encryption', plugins.encryptionPlugin({ key: 'test' }), plugins.encryption],
    ['watch', plugins.watchPlugin(), plugins.watch],
    ['cache', plugins.cachePlugin({}), plugins.cache],
    ['interpolation', plugins.interpolationPlugin(), plugins.interpolation],
  ] as const;

  it.each(entries)('exports the %s factory and default instance', (name, configured, defaults) => {
    expect(configured.name).toBe(name);
    expect(defaults.name).toBe(name);
    expect(configured.version).toBe(defaults.version);
    expect(typeof configured.install).toBe('function');
    expect(typeof defaults.install).toBe('function');
  });
});
