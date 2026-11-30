import type { ConfigPlugin } from '../../types.js';

export function watchPlugin(): ConfigPlugin {
  return {
    name: 'watch',
    version: '1.0.0',
    install() {
      return;
    },
  };
}

export default watchPlugin();
