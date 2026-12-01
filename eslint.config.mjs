import { oxogConfig } from './eslint.base.mjs';

export default [
  // Sources and the unit tests under src/__tests__ are all covered by tsconfig.json.
  ...oxogConfig({ project: ['./tsconfig.json'] }),
  {
    files: ['src/__tests__/**/*.test.ts'],
    rules: {
      // Existing fixtures use unchecked mocks and deliberately invalid inputs.
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-nocheck': false }],
    },
  },
];
