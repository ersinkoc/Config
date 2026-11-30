import type { ConfigPlugin } from '../../types.js';

export function tomlParserPlugin(): ConfigPlugin {
  return {
    name: 'toml-parser',
    version: '1.0.0',
    install() {
      return;
    },
  };
}

export default tomlParserPlugin();
