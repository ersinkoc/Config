import type { ConfigPlugin } from '../../types.js';

export function iniParserPlugin(): ConfigPlugin {
  return {
    name: 'ini-parser',
    version: '1.0.0',
    install() {
      return;
    },
  };
}

export default iniParserPlugin();
