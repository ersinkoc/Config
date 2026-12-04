# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed
- A plugin `onError` that threw replaced the error it was handling: `loadConfig()` rejected with the handler's error instead of the `PluginError` for the failing hook, `kernel.plugins.unregister()` threw it instead of the `onDestroy` error, and while watching it stopped the remaining `change` events of a reload. After an async `onDestroy` failed, or with an async `onError` that rejected, it became an unhandled promise rejection. A failing `onError` is now reported as a process warning and the original error is kept.

## [2.2.4] - 2026-12-04

### Fixed
- `selectStrategy()`, `merge()`, `mergeConfigs()` and config loading with `mergeStrategy.paths`: a key named like an `Object.prototype` member (`constructor`, `toString`, `valueOf`, …) matched the inherited member instead of a configured path, so `selectStrategy('constructor', …)` returned the `Object` function and arrays under such a key ignored the `arrays` strategy (`append` became `replace`). Only paths listed in `paths` itself are used now.
- `encryptObject()` and `decryptObject()` assigned an own `__proto__` key (as produced by `JSON.parse`) with plain assignment, so the key disappeared from the result and, for an object value, became the result's prototype (`decryptObject(...).isAdmin` then read the inherited, decrypted value). `__proto__` is now kept as an ordinary own key, as the parsers and `merge()` already do.
- `kernel.events.once()`: a handler that returned a rejected promise escaped as an unhandled promise rejection (which terminates Node.js by default), and a handler that threw stayed subscribed and ran again on the next emit. Once handlers are now removed before they run and their errors are reported like those of `on()` handlers (`process.emitWarning`).

## [2.2.3] - 2026-12-04

### Fixed
- `encrypt()`, `decrypt()`, `encryptObject()`, `decryptObject()`, `validateOptions()` and `encryptionPlugin()`: an option passed as `undefined` (e.g. `encryptionPlugin({ key, marker: process.env.CONFIG_MARKER })` with the variable unset) replaced its default, so the plugin failed with `Could not decrypt '…': Invalid encrypted data format` for every `ENC:` value (`marker` / `encoding`), and `encrypt()` wrote the marker as the text `undefined`. `undefined` options now keep their defaults.
- Parse errors no longer quote configuration values: TOML reported an unquoted value as `Invalid value 'sk_live_…'`, and JSON passed on V8's source excerpt (`..."api_key": sk_live_9f"...`), so a mistyped secret ended up in logs. TOML now says `Invalid value (strings must be quoted)` with the line and column; JSON drops the excerpt.

## [2.2.2] - 2026-12-03

### Fixed
- `.env`: `${VAR}`/`$VAR` expansion read inherited `Object.prototype` members, so `${toString:-x}` expanded to `function toString() { [native code] }` instead of the default (and `$constructor` to `function Object() ...`). Only variables actually set are expanded now.
- `.env`: a `__proto__=...` line was silently dropped; it is now kept as an own key, as the YAML, TOML, INI and JSON parsers already do.
- `interpolationPlugin`: `${env:NAME}` read inherited `Object.prototype` members of the environment object, so `${env:toString:-x}` resolved to a function (a whole-value reference put the function itself into the configuration) instead of the fallback. Only variables actually set are read now.

## [2.2.1] - 2026-12-02

### Documentation
- README examples are now tested (`src/__tests__/readme-examples.test.ts`): each TypeScript block runs against a temporary project directory (the YAML quick-start file and the environment-variable overrides included), and a drift guard fails when the README changes without the test. The "Writing a plugin" example did not compile under `strict`: kernel event payloads are `unknown`, so `kernel.on('config:loaded', ({ files }) => ...)` is now written with an explicit cast.

## [2.2.0] - 2026-12-02

### Fixed
- `.env` (behaviour change): variable expansion now follows dotenv-expand. Single-quoted values are literal (`'$HOME'` stays `$HOME`; it used to expand), `${VAR}`/`$VAR` resolve from variables defined earlier in the same file before `process.env` (it used to read only `process.env`), `\$` is a literal `$`, and substituted text is no longer expanded a second time.
- `.env`: quoted values spanning several lines (for example a PEM key in double quotes), which the documentation lists as supported, threw `Invalid line`. A quote now closes on the first later line that contains it; an unclosed quote keeps the old single-line reading.
- `.env`: `envParser.stringify()` output did not parse back for values with leading or trailing whitespace, newlines, `${VAR}`/`$VAR` text or backslashes. Quoted values now keep their whitespace, and inside double quotes `\\`, `\"` and `\$` read as a literal backslash, quote and `$` (the forms `stringify` now writes).
- `.env` (behaviour change): quoted values keep leading and trailing whitespace (`A=" x "` is `' x '`, it used to be `'x'`), and `\\` inside double quotes is now one backslash.
- INI (behaviour change): a line indented deeper than its key now continues that key's value (multi-line values, as in Python's `configparser`), with the indentation removed. Such a line used to start a new key when it contained `=`, and otherwise kept its indentation. Keys indented to the same depth are unaffected.
- INI: `iniParser.stringify()` output did not parse back for strings with leading or trailing whitespace, strings starting with a quote, or backslashes before a closing quote. Quoted values now keep their exact contents (behaviour change: `a = " x "` is `' x '`, it used to be `'x'`), and `\\` inside double quotes reads as a literal backslash.

## [2.1.1] - 2026-12-02

### Fixed
- INI: a `[__proto__]` (or `[name.__proto__]`) section wrote its keys onto `Object.prototype`, polluting every object in the process. Section and key names are now always stored as own properties of the parsed result.
- INI: `;` and `#` inside quoted values were treated as comment starts, so `password = "p;ss"` parsed as `"p` and `iniParser.stringify()` output did not parse back. Quoted values now keep their contents, a comment after the closing quote is dropped, and `\"` reads as a literal quote.
- INI: `iniParser.stringify()` wrote a key that followed a nested object after that object's `[section]` header, so it parsed back inside the wrong section. Plain keys are now written before nested sections.
- `.env`: a quoted value followed by an inline comment (`HOST="db" # primary`) kept the quotes and the comment in the value, and `\"` written by `envParser.stringify()` was not read back as a quote. Both now parse as expected.

## [2.1.0] - 2026-12-02

### Changed
- `@oxog/config/package.json` is exported, and `typesVersions` maps `@oxog/config/plugins`
  to its declarations for TypeScript's `node10` (`moduleResolution: "node"`) resolution.
  The JavaScript and declaration files are unchanged.

### Internal
- Tooling: adopted oxog-standard. Tests run on vitest 4 instead of jest (same tests,
  same coverage thresholds); lint is typescript-eslint recommended-type-checked; managed CI
  (Node 18 to 26) and Trusted Publishing release workflow; packed-archive checks with
  publint and Are The Types Wrong. The package smoke tests moved to `tests/package/`.

## [2.0.1] - 2026-12-01

### Fixed
- A `.env` file on its own counted as a configuration file: `loadConfig({ name: 'x' })` in a directory with only `.env` resolved to `{}` instead of throwing `ConfigNotFoundError` as documented. A discovered `.env` still supplies environment variables, but no longer counts as a found configuration; files listed in `paths` always count.
- `createConfig(data, plugins)` did not run plugin hooks, so `interpolationPlugin()` left `${env:HOME}` literal and `validationPlugin()` accepted invalid data. The plugins' `onAfterMerge` hooks now run on creation, as in `loadConfig()`; an asynchronous hook throws a `PluginError` pointing to `loadConfig({ defaults })`.
- The `onDestroy` plugin hook was declared but never called. `kernel.plugins.unregister()` now calls it, and the new `config.destroy()` stops watching, awaits every plugin's `onDestroy` (reverse install order) and removes plugins and event handlers.

### Added
- `config.destroy()` and `PluginManager#unregisterAsync()`.

## [2.0.0] - 2026-11-30

Several failures that were previously silent now throw; see Breaking.

### Breaking

- Parse and read errors throw `ParseError` / `ConfigNotFoundError` instead of being logged and skipped. The minified build had stripped those logs, so broken files previously produced partial configuration silently.
- Plugin hook errors propagate (`PluginError`, or the original `ConfigError` such as `ValidationError`). Validation, required fields and decryption failures were previously swallowed.
- Files listed in `paths` must exist.
- `.env` files are environment sources: only entries with the env prefix are applied (`MYAPP_DATABASE__HOST` → `database.host`). Previously every `.env` key was merged into the configuration root.
- Prefixed environment variables override configuration by default (`envPrefix` defaults to `NAME_`; pass `envPrefix: false` to disable).
- `toJSON()` returns a plain object, so `JSON.stringify(config)` no longer double-encodes.
- `createConfig()` copies its input and never reads files or environment variables; `defineConfig()` returns its argument's type.
- Event handler types receive the event payload (`ConfigEventMap`) instead of the event name.

### Added

- Environment variable overrides with type coercion (`envPrefix`, `envSeparator`).
- Typed dot paths: `config.get('database.port')` infers `number` (`ConfigPath`, `ConfigPathValue`).
- `plugins`, `watch`, `watchOptions` (`debounce`, `persistent`) and `environments` load options now take effect.
- `onBeforeLoad`, `onAfterParse`, `onChange` and `onError` plugin hooks are invoked.
- Working `interpolationPlugin` (`${path}`, `${env:VAR}`, `${x:-fallback}`), `encryptionPlugin` (decrypts `ENC:` values) and `watchPlugin`.
- `validationPlugin` supports `integer`, `enum`, `const`, `default`, numeric/string/array bounds, `pattern`, `format`, `additionalProperties`, `anyOf`/`oneOf`/`allOf`/`not`, and reports every issue with its path.
- `change` events per changed path, `files()`, kernel `config:loaded` event, `diffPaths()` and `applyEnvOverrides()` utilities.
- Configuration loads with only `defaults` when no files exist.

### Fixed

- YAML parser rewritten: mappings were returned as arrays of single-key objects.
- TOML parser rewritten for TOML 1.0 (dates, arrays of tables, multi-line strings, redefinition rules).
- Prototype pollution through `set()`, merging, parsed keys and environment variables.
- Path-specific `replace` strategies for objects; `unique` array merging with `bigint` values.
- `.env.<name>` files were discovered but never parsed.
- Validation rejected missing optional properties.
- `defaultsPlugin` fills nested defaults.
- Failed reloads keep the previous configuration; watchers survive atomic file replacement; concurrent reloads are serialized.
- Handler and watcher failures are reported via `error` events or `process.emitWarning` instead of stripped `console` calls.
- Build no longer uses unsafe Terser transforms.

### Deprecated

- `cachePlugin()` has no effect; values are read from memory.

## [1.0.1] - 2026-11-30

### Added

- Load `.ts` and `.mts` configuration modules on Node versions that support type stripping.
- Expose `loadTypeScriptSource()` for loading one configuration file.

### Fixed

- Resolve explicit configuration paths against `cwd` and load them after discovered sources.
- Route ESM and CommonJS consumers to their matching TypeScript declarations.
- Report the npm package version through the library's `VERSION` export.

### Changed

- Run lint, type checking, source tests, bundle size checks and installed-package tests before publication.

## [1.0.0] - 2026-01-04

### Added

#### Core Features
- Multi-format configuration loading (JSON, YAML, TOML, INI, ENV, JavaScript, TypeScript)
- Environment-based configuration overrides with smart resolution
- Deep merging with customizable strategies (replace, merge, append, prepend, unique)
- Plugin-based micro-kernel architecture
- Type-safe configuration access with full TypeScript support

#### Parsers
- Custom YAML parser with full feature support (anchors, aliases, multi-line strings, comments)
- Custom TOML parser with support for tables, arrays, and dates
- Custom INI parser with section nesting and multi-line values
- Custom ENV parser with variable expansion and default values
- Native JSON parser wrapper

#### Plugins
- **Core Plugins** (always loaded):
  - JSON parser plugin
  - ENV parser plugin
  - Merge strategy plugin
  - Defaults plugin

- **Optional Plugins** (opt-in):
  - YAML parser plugin
  - TOML parser plugin
  - INI parser plugin
  - Validation plugin (JSON Schema support)
  - Encryption plugin (AES-256-GCM)
  - Watch plugin (file watching for hot reload)
  - Cache plugin (LRU cache with TTL)
  - Interpolation plugin (variable interpolation)
  - TypeScript plugin (TypeScript config file loading)

#### Utilities
- Path utilities (get, set, has, delete) with dot notation support
- Deep merge implementation with strategy selection
- File system utilities for config file discovery
- Encryption utilities with PBKDF2 key derivation

#### Configuration Management
- Default values with nested path support
- Required field validation
- Environment variable override with custom prefix
- Hot reload with file watching and debouncing
- Encrypted secrets support

#### API
- `loadConfig<T>()` - Load configuration from files
- `createConfig<T>()` - Create configuration programmatically
- `defineConfig<T>()` - Define typed configuration schema

#### Documentation
- Complete API documentation with JSDoc and examples
- 15+ organized examples covering all features
- LLM-optimized llms.txt file
- Interactive documentation website (config.oxog.dev)
- Getting started guide
- Format-specific documentation
- Plugin development guide

#### Testing
- 100% code coverage (lines, branches, functions, statements)
- Unit tests for all components
- Integration tests for workflows
- End-to-end tests for real-world scenarios
- Comprehensive test fixtures

#### Build & Distribution
- ESM and CJS bundle support
- TypeScript declaration files
- Source maps for debugging
- Bundle size: < 5KB core, < 15KB with all plugins

### Technical Specifications
- **Runtime:** Node.js >= 18
- **TypeScript:** >= 5.0 with strict mode
- **Zero Runtime Dependencies:** No external libraries required
- **Architecture:** Micro-kernel plugin system
- **Testing:** Vitest with 100% coverage threshold

### Security
- AES-256-GCM encryption for secrets
- PBKDF2 key derivation
- Random IV generation
- Authentication tag verification
- Input validation and sanitization

### Performance
- Lazy loading of plugins
- Efficient caching with LRU eviction
- Debounced file watching
- Minimal bundle size
- Fast parsing and merging
