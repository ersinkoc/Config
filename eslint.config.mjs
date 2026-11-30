import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    files: ['src/**/*.ts', 'tests/**/*.{cts,mts}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/__tests__/**/*.test.ts'],
    rules: {
      // Existing Jest fixtures use unchecked mocks and deliberately invalid inputs.
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-nocheck': false }],
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-require-imports': ['error', { allow: ['^node:crypto$', '^\\.\\./utils/(crypto|file)\\.js$'] }],
    },
  },
  {
    files: ['tests/package-require.cts'],
    rules: {
      '@typescript-eslint/no-require-imports': ['error', { allow: ['^@oxog/config(/plugins)?$'] }],
    },
  },
);
