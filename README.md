# @oxog/config

Zero-dependency configuration loader for Node.js: JSON, YAML, TOML, INI, `.env` and TypeScript files, environment variable overrides, schema validation, encrypted secrets and hot reload.

[![npm version](https://img.shields.io/npm/v/@oxog/config.svg)](https://www.npmjs.com/package/@oxog/config)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org/)

## Features

- **Every common format, no dependencies** – JSON, YAML (1.2 core schema: anchors, block scalars, flow collections), TOML 1.0, INI, `.env`, and TypeScript/JavaScript modules.
- **Layered sources** – defaults → base file → environment file → local file → explicit paths → environment variables.
- **Environment variable overrides** – `MYAPP_DATABASE__HOST=db` overrides `database.host`, coerced to the existing type.
- **Typed access** – `config.get('database.port')` is typed from your configuration shape.
- **Fails loudly** – syntax errors, missing explicit files, bad env values and schema violations throw descriptive errors instead of silently producing partial config.
- **Plugins** – validation (JSON Schema subset), interpolation (`${db.host}`, `${env:HOME}`), AES-256-GCM decryption, file watching, and your own hooks.
- **Hot reload** – per-path `change` events; a broken edit keeps the last good configuration.
- **Safe** – prototype-pollution resistant parsing, merging and path access.

## Installation

```bash
npm install @oxog/config
```

## Quick start

```yaml
# myapp.config.yaml
port: 3000
database:
  host: localhost
  port: 5432
```

```typescript
import { loadConfig } from '@oxog/config';

interface AppConfig {
  port: number;
  database: { host: string; port: number };
}

const config = await loadConfig<AppConfig>({ name: 'myapp' });

config.get('port');          // number
config.get('database.host'); // string
config.get('cache.ttl', 60); // untyped paths accept a default
```

## Where configuration comes from

For `name: 'myapp'` and environment `production`, sources are merged in this order (later wins):

| Order | Source | Notes |
|-------|--------|-------|
| 1 | `defaults` option | |
| 2 | `myapp.config.{yaml,yml,json,toml,ini,ts,mts}` | in `cwd` |
| 3 | `myapp.config.production.*` | environment from `env`, else `NODE_ENV`, else `development` |
| 4 | `myapp.config.local.*` | keep out of version control |
| 5 | `paths` option | resolved against `cwd`; **must exist** |
| 6 | Environment variables | from `process.env` and `.env` / `.env.myapp` files |

Loading throws `ConfigNotFoundError` when no configuration files are found and no `defaults` were given. A `.env` file on its own does not count (it only supplies environment variables); files listed in `paths` always do.

### Environment variables

Variables starting with the prefix (default: upper-cased `name` + `_`, so `my-app` → `MY_APP_`) override configuration values. `__` separates nested keys, and keys match case-insensitively ignoring `_`/`-`:

```bash
MYAPP_PORT=8080                       # port: 8080 (number, because port is a number)
MYAPP_DATABASE__HOST=db.internal      # database.host
MYAPP_DATABASE__MAX_CONNECTIONS=20    # database.maxConnections
MYAPP_FEATURES='["a","b"]'            # arrays accept JSON or comma-separated values
```

Values are coerced to the type of the value they replace; an impossible conversion (e.g. `MYAPP_PORT=eighty`) throws a `ConfigError` with code `ENV_COERCION`. New keys infer `true`/`false` and plain numbers, otherwise strings.

`.env` files in `cwd` are read as additional variables (`process.env` wins); only prefixed entries are applied. Use `envPrefix: 'CUSTOM_'`, `envSeparator: '_'`, or `envPrefix: false` to customize or disable this.

### `.env` and INI syntax

```bash
# .env
HOST=db.local                       # unquoted: trimmed; ` #` starts a comment
URL="postgres://${HOST}:5432"       # → postgres://db.local:5432
LITERAL='$HOME stays as written'    # single quotes: no expansion, no escapes
PRICE="\$5, a \"quote\", C:\\dir"  # double quotes: \$  \"  \\ are escapes
KEY="-----BEGIN KEY-----
...
-----END KEY-----"                  # quoted values may span lines
```

- **Expansion** (`.env`): `$VAR`, `${VAR}` and `${VAR:-default}` resolve from variables defined earlier in the same file, then from `process.env`; missing or empty values become the default or `''`. Substituted text is not expanded again, and `\$` is a literal `$` outside single quotes.
- **Multi-line values**: in `.env`, a quoted value continues until the first later line containing its closing quote (an unclosed quote is read as plain text). In INI, a line indented deeper than its key continues the value (as in Python's `configparser`); indentation is removed.
- **Comments**: `.env` lines starting with `#`, or ` #` after a value; INI lines starting with `;` or `#`, or `;`/`#` after a value. Inside quotes, `;` and `#` are text, and a comment may follow the closing quote.
- **INI quoting**: `"..."` (escapes `\"` and `\\`) or `'...'` (no escapes). Quoted values keep leading and trailing whitespace; unquoted values are trimmed.
- **Types**: `true`/`false` (and in INI `yes`/`no`/`on`/`off`) become booleans and plain numbers become numbers, quoted or not (`PORT="8080"` is `8080`). Everything else is a string.
- **Round-trip**: `parse(stringify(data))` returns `data` for strings with spaces, quotes, `;`, `#`, `=`, `$`, backslashes, newlines (`.env` only) and unicode, and for numbers and booleans. Strings that look like numbers or booleans come back converted, INI has no arrays or multi-line strings (arrays are written comma-separated and read back as one string), and `.env` is flat.

### TypeScript configuration

```typescript
// myapp.config.mts
import { defineConfig } from '@oxog/config';

export default defineConfig({ port: 3000, database: { host: 'localhost' } });
```

TypeScript files use Node's built-in type stripping (default on Node 22.18+, 24 and later). Use erasable type syntax and include file extensions in relative imports. JavaScript modules (`.js`, `.mjs`, `.cjs`) can be listed in `paths`.

## Merge strategies

```typescript
const config = await loadConfig({
  name: 'myapp',
  mergeStrategy: {
    default: 'merge',                 // or 'replace'
    arrays: 'unique',                 // 'replace' (default) | 'append' | 'prepend' | 'unique'
    paths: {
      'server.plugins': 'append',
      'server.tls': 'replace',        // objects at this path are replaced, not merged
    },
  },
});
```

## Plugins

Pass plugins in `plugins` so they apply to the initial load. Load hooks run in the order the plugins are listed.

```typescript
import { loadConfig } from '@oxog/config';
import { encryptionPlugin, interpolationPlugin, validationPlugin } from '@oxog/config/plugins';

const config = await loadConfig({
  name: 'myapp',
  plugins: [
    interpolationPlugin(),
    encryptionPlugin({ key: process.env.CONFIG_ENCRYPTION_KEY }),
    validationPlugin({
      schema: {
        type: 'object',
        required: ['port', 'database'],
        properties: {
          port: { type: 'integer', minimum: 1, maximum: 65535 },
          database: {
            type: 'object',
            required: ['host'],
            properties: { host: { type: 'string', format: 'hostname' }, pool: { type: 'integer', default: 10 } },
          },
        },
      },
    }),
  ],
});
```

### Validation

Throws a `ValidationError` listing every issue (`error.errors[i].path`, `.message`). Supported keywords: `type` (incl. `integer` and type arrays), `enum`, `const`, `default`, `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `minLength`, `maxLength`, `pattern`, `format` (`email`, `uri`/`url`, `hostname`, `ipv4`, `port`, `date-time`), `items`, `minItems`, `maxItems`, `uniqueItems`, `properties`, `required`, `additionalProperties`, `anyOf`, `oneOf`, `allOf`, `not`.

### Interpolation

| Syntax | Result |
|--------|--------|
| `${database.host}` | another configuration value |
| `${env:HOME}` | an environment variable |
| `${name:-fallback}` | `fallback` when missing or empty |
| `$${literal}` | the text `${literal}` |

A string that is exactly one reference keeps the referenced type (`port: '${defaults.port}'` stays a number). Unresolved references and cycles throw (`INTERPOLATION_ERROR`).

### Encryption

```typescript
import { encrypt } from '@oxog/config';

encrypt('s3cret', key); // 'ENC:...' – paste into your config file
```

`encryptionPlugin({ key })` decrypts every `ENC:` string after merging (key defaults to `CONFIG_ENCRYPTION_KEY`). A wrong key throws `EncryptionError`.

### Writing a plugin

```typescript
import type { ConfigPlugin } from '@oxog/config';

const stamp: ConfigPlugin = {
  name: 'stamp',
  version: '1.0.0',
  install(kernel) {
    kernel.on('config:loaded', data => {
      const { files } = data as { files: string[] }; // event payloads are `unknown`
      console.log('loaded', files);
    });
  },
  onBeforeLoad: options => options,                 // adjust load options
  onAfterParse: (data, format) => data,             // per file
  onAfterMerge: config => ({ ...(config as object), loadedAt: Date.now() }),
  onGet: (path, value) => value,
  onSet: (path, value) => value,
  onChange: event => {},                            // after a watched file changed
};
```

Errors thrown by hooks propagate as `PluginError` (configuration errors such as `ValidationError` pass through unchanged), after being passed to the plugin's `onError`. Errors nobody can catch (an `onChange` hook or a `config.on()` handler that throws or rejects) go to `error` listeners; with none, or when `onError` or an `error` listener itself fails, they are reported as a process warning (`process.emitWarning`).

## Watching for changes

```typescript
const config = await loadConfig({ name: 'myapp', watch: true, watchOptions: { debounce: 200 } });

config.on('change', ({ path, oldValue, newValue, file }) => {
  console.log(`${path}: ${oldValue} → ${newValue} (${file})`);
});
config.on('error', error => {
  console.error('Reload failed; keeping the previous configuration:', error.message);
});

// later
config.unwatch();
```

One `change` event is emitted per changed path. Atomic saves (write to a temp file, then rename) are followed.

## API

### `loadConfig<T>(options): Promise<Config<T>>`

| Option | Type | Description |
|--------|------|-------------|
| `name` | `string` | Application name: file names and env prefix (required) |
| `cwd` | `string` | Directory to search (default `process.cwd()`) |
| `env` | `string` | Environment (default `NODE_ENV` or `development`) |
| `environments` | `string[]` | Allowed environments; others throw `INVALID_ENVIRONMENT` |
| `paths` | `string[]` | Extra files, merged after discovered files |
| `defaults` | `object` | Lowest-priority values |
| `required` | `string[]` | Paths that must exist (`RequiredFieldError`) |
| `envPrefix` | `string \| false` | Env override prefix (default `NAME_`) |
| `envSeparator` | `string` | Nesting separator (default `__`) |
| `mergeStrategy` | `MergeStrategyOptions` | See above |
| `watch` / `watchOptions` | `boolean` / `{ debounce?, persistent? }` | Hot reload |
| `plugins` | `ConfigPlugin[]` | Plugins applied to the initial load |

### `Config<T>`

| Method | Description |
|--------|-------------|
| `get(path, default?)` | Value at a dot path (`a.b`, `list[0].name`) |
| `set(path, value)` / `has(path)` / `delete(path)` | Modify or inspect |
| `toObject()` / `toJSON()` | Deep copy (`JSON.stringify(config)` works) |
| `files()` | Loaded files in merge order |
| `reload()` | Reload all sources; keeps current data on failure |
| `watch()` / `unwatch()` | Start / stop hot reload |
| `on(event, handler)` / `off(event, handler)` | `change`, `reload`, `error`, `watch:start`, `watch:stop` |
| `use(plugin)` / `plugins()` | Install / list plugins (load hooks apply from the next `reload()`) |
| `destroy()` | Stop watching, await each plugin's `onDestroy` (reverse install order), remove plugins and handlers |

### Other exports

`createConfig(data, plugins?)` builds an in-memory config (no files, no env); the plugins' `onAfterMerge` hooks (interpolation, decryption, validation) run on creation and must be synchronous. `defineConfig(data)` types configuration modules. Parsers (`yamlParser`, `tomlParser`, `iniParser`, `envParser`, `jsonParser`) expose `parse` and `stringify`. Utilities: `encrypt`, `decrypt`, `get`, `set`, `deepClone`, `mergeConfigs`, `diffPaths`, `applyEnvOverrides`.

### Errors

All errors extend `ConfigError` (with a `code`): `ConfigNotFoundError`, `ParseError` (`file`, `line`, `column`), `ValidationError` (`errors`), `RequiredFieldError`, `EncryptionError`, `PluginError`.

## License

MIT © Ersin Koç
