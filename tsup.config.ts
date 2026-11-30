import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/plugins/index.ts'],
  format: ['cjs', 'esm'],
  dts: true,
  // Share one copy of the error classes and utilities between both entry points,
  // so `instanceof` works across `@oxog/config` and `@oxog/config/plugins`.
  splitting: true,
  sourcemap: true,
  clean: true,
  treeshake: {
    moduleSideEffects: false,
    propertyReadSideEffects: false,
  },
  minify: 'terser',
  terserOptions: {
    // Safe transforms only: no `unsafe*`/`pure_getters`, and console calls are kept.
    // Terser writes format-specific defaults into its nested option objects.
    get compress() {
      return { passes: 2 };
    },
    get mangle() {
      return {};
    },
    format: {
      comments: false,
    },
    // Keep class names readable in stack traces and `error.constructor.name`.
    keep_classnames: true,
  },
  onSuccess: 'echo "✅ Build complete!"',
});
