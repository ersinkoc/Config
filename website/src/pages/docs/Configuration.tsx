import { CodeBlockIDE } from '../../components/code/CodeBlockIDE';

const cell = 'border border-border px-4 py-2';

export function Configuration() {
  return (
    <div className="py-12 max-w-4xl">
      <h1 className="text-5xl font-bold mb-6">Configuration Options</h1>

      <div className="prose prose-lg dark:prose-invert max-w-none">
        <p className="text-xl text-muted-foreground mb-8">
          Complete guide to all configuration options available in @oxog/config.
          Learn how to customize file loading, environment handling, and more.
        </p>

        {/* LoadOptions */}
        <h2>Load Options</h2>
        <p>
          The <code>loadConfig()</code> function accepts an options object that controls
          how configuration is loaded and processed.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  // Required: file names (myapp.config.*) and env prefix (MYAPP_)
  name: 'myapp',

  // File loading
  cwd: process.cwd(),
  paths: ['./config/secrets.json'],

  // Environment
  env: process.env.NODE_ENV ?? 'development',
  environments: ['development', 'staging', 'production'],
  envPrefix: 'MYAPP_',
  envSeparator: '__',

  // Defaults and required paths
  defaults: { port: 3000 },
  required: ['database.host', 'database.port'],

  // Merging
  mergeStrategy: {
    default: 'merge',
    arrays: 'unique',
  },

  // File watching
  watch: true,
  watchOptions: { debounce: 100 },

  // Plugins
  plugins: [],
});`}
          language="typescript"
          filename="load-options.ts"
        />

        {/* name */}
        <h3 id="name">name (required)</h3>
        <p>
          The application name. It decides which files are discovered in <code>cwd</code>{' '}
          (<code>&lt;name&gt;.config.*</code>) and the default environment variable prefix
          (upper-cased name + <code>_</code>, so <code>my-app</code> → <code>MY_APP_</code>).
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

// Reads myapp.config.yaml (or .yml/.json/.toml/.ini/.ts/.mts), MYAPP_* variables
const config = await loadConfig({ name: 'myapp' });

// Two independent configurations
const appConfig = await loadConfig({ name: 'app' });       // app.config.*, APP_*
const dbConfig = await loadConfig({ name: 'database' });   // database.config.*, DATABASE_*`}
          language="typescript"
          filename="name-option.ts"
        />

        {/* discovered files */}
        <h3 id="files">Discovered files</h3>
        <p>
          For <code>name: 'myapp'</code> and environment <code>production</code>, these files are loaded from{' '}
          <code>cwd</code> when they exist, in this order:
        </p>
        <CodeBlockIDE
          code={`myapp.config.yaml              # base (.yaml, .yml, .json, .toml, .ini, .ts, .mts)
myapp.config.production.yaml   # environment-specific overrides
myapp.config.local.yaml        # local overrides (keep out of version control)
.env, .env.myapp               # read as environment variables (only MYAPP_* entries apply)`}
          language="text"
          filename="discovery.txt"
          showLineNumbers={false}
        />
        <p>
          Loading throws <code>ConfigNotFoundError</code> when no configuration files are found and no{' '}
          <code>defaults</code> were given. A <code>.env</code> file on its own does not count (it only supplies environment
          variables); files listed in <code>paths</code> always do.
        </p>

        {/* paths */}
        <h3 id="paths">paths</h3>
        <p>
          Extra files to load after the discovered ones, in order; later files override earlier ones.
          Paths are resolved against <code>cwd</code>. Every listed file <strong>must exist</strong>
          (<code>ConfigNotFoundError</code> otherwise); glob patterns are not expanded. Besides the config
          formats, <code>.js</code>, <code>.mjs</code> and <code>.cjs</code> modules can be listed.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  paths: [
    './config/base.yaml',
    './config/overrides.json',  // overrides base.yaml
    './config/secrets.toml',    // overrides both
  ],
});

console.log(config.files()); // every loaded file, in merge order`}
          language="typescript"
          filename="paths-option.ts"
        />

        {/* cwd */}
        <h3 id="cwd">cwd</h3>
        <p>
          Directory searched for <code>&lt;name&gt;.config.*</code> and <code>.env</code> files and used to
          resolve relative <code>paths</code>. Defaults to <code>process.cwd()</code>.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import { fileURLToPath } from 'node:url';

// Reads /etc/myapp/myapp.config.yaml and /etc/myapp/extra.yaml
const config = await loadConfig({
  name: 'myapp',
  cwd: '/etc/myapp',
  paths: ['./extra.yaml'],
});

// Relative to the current module
const serviceConfig = await loadConfig({
  name: 'service',
  cwd: fileURLToPath(new URL('../config', import.meta.url)),
});`}
          language="typescript"
          filename="cwd-option.ts"
        />

        {/* env */}
        <h3 id="env">env</h3>
        <p>
          Current environment name, used to discover <code>&lt;name&gt;.config.&lt;env&gt;.*</code>.
          Defaults to <code>NODE_ENV</code>, else <code>development</code>.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  env: 'staging',
});

// What happens:
// 1. Load myapp.config.yaml (base config)
// 2. Load myapp.config.staging.yaml (if it exists, merged over the base)
// Files listed in paths have no environment variants.`}
          language="typescript"
          filename="env-option.ts"
        />

        {/* environments */}
        <h3 id="environments">environments</h3>
        <p>
          List of valid environment names. If specified, any other environment throws a{' '}
          <code>ConfigError</code> with code <code>INVALID_ENVIRONMENT</code>.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  env: 'production',
  environments: ['development', 'staging', 'production'],
  // 'production' is valid, proceeds normally
});

// With env: 'test':
// ConfigError [INVALID_ENVIRONMENT]: Unknown environment 'test'.
//   Expected one of: development, staging, production`}
          language="typescript"
          filename="environments-option.ts"
        />

        {/* envPrefix */}
        <h3 id="envprefix">envPrefix / envSeparator</h3>
        <p>
          Environment variables starting with the prefix override configuration values, after all files are merged.
          The prefix defaults to the upper-cased <code>name</code> + <code>_</code>; pass <code>envPrefix: false</code>{' '}
          to disable overrides. <code>envSeparator</code> (default <code>__</code>) separates nested keys.
          Keys match case-insensitively, ignoring <code>_</code> and <code>-</code>.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp', // envPrefix defaults to 'MYAPP_'
});

// Environment variables:
// MYAPP_PORT=8080                     -> config.get('port') = 8080
// MYAPP_DATABASE__HOST=db             -> config.get('database.host') = 'db'
// MYAPP_DATABASE__MAX_CONNECTIONS=20  -> config.get('database.maxConnections') = 20
// MYAPP_DATABASE_PORT=5433            -> config.get('database_port') (single _ does not nest)

// Disable environment overrides
const fileOnly = await loadConfig({ name: 'myapp', envPrefix: false });`}
          language="typescript"
          filename="envprefix-option.ts"
        />

        {/* defaults */}
        <h3 id="defaults">defaults</h3>
        <p>
          Default values with the lowest priority, overridden by any file or environment variable.
          With <code>defaults</code> set, loading also works when no config file exists.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  defaults: {
    port: 3000,
    debug: false,
    database: {
      host: 'localhost',
      port: 5432,
      pool: {
        min: 2,
        max: 10,
      },
    },
    features: ['auth'],
  },
});

// If myapp.config.yaml only has:
//   port: 8080
//
// Result:
//   port: 8080 (from file)
//   debug: false (from defaults)
//   database.host: 'localhost' (from defaults)
//   database.port: 5432 (from defaults)
//   ...`}
          language="typescript"
          filename="defaults-option.ts"
        />

        {/* required */}
        <h3 id="required">required</h3>
        <p>
          Paths that must exist after loading, merging and plugin processing. The first missing path throws a{' '}
          <code>RequiredFieldError</code>.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  required: [
    'database.host',
    'database.port',
    'api.key',
    'features[0]', // array elements use [index] (features.0 also works)
  ],
});

// If 'api.key' is missing:
// RequiredFieldError [REQUIRED_MISSING]: Required field missing: api.key`}
          language="typescript"
          filename="required-option.ts"
        />

        {/* mergeStrategy */}
        <h3 id="mergestrategy">mergeStrategy</h3>
        <p>
          Controls how configurations from multiple sources are merged together.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  mergeStrategy: {
    // Objects: 'merge' (default) or 'replace'
    default: 'merge',

    // Arrays: 'replace' (default) | 'append' | 'prepend' | 'unique'
    arrays: 'unique',

    // Path-specific strategies (override the defaults above)
    paths: {
      'server.plugins': 'append', // always append plugins
      'database.hosts': 'replace', // replace hosts entirely
      'server.tls': 'replace',     // objects at this path are replaced, not merged
    },
  },
});

// Strategy examples:
// replace (default for arrays): ['a', 'b'] + ['c']      = ['c']
// append:                       ['a', 'b'] + ['c']      = ['a', 'b', 'c']
// prepend:                      ['a', 'b'] + ['c']      = ['c', 'a', 'b']
// unique:                       ['a', 'b'] + ['b', 'c'] = ['a', 'b', 'c']
// merge (objects): { a: 1, b: 2 } + { b: 3, c: 4 } = { a: 1, b: 3, c: 4 }`}
          language="typescript"
          filename="mergestrategy-option.ts"
        />

        {/* watch */}
        <h3 id="watch">watch</h3>
        <p>
          Watch every loaded file and reload when one changes. If a reload fails (for example a syntax error
          in the edited file), the previous configuration is kept and an <code>error</code> event is emitted.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  watch: true,
});

// Whole reload
config.on('reload', ({ oldData, newData }) => {
  console.log('Config reloaded', Object.keys(newData));
});

// One event per changed path
config.on('change', (event) => {
  console.log(\`\${event.path}: \${String(event.oldValue)} -> \${String(event.newValue)} (\${event.file})\`);
});

config.on('error', (error) => {
  console.error('Reload failed; keeping the previous configuration:', error.message);
});

// Stop watching when done
config.unwatch();`}
          language="typescript"
          filename="watch-option.ts"
        />

        {/* watchOptions */}
        <h3 id="watchoptions">watchOptions</h3>
        <p>
          Fine-tune file watching behavior.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  watch: true,
  watchOptions: {
    // Debounce delay in milliseconds
    // Prevents multiple reloads during rapid changes
    debounce: 100,

    // Keep the process alive while watching (fs.watch persistent flag)
    persistent: false,
  },
});`}
          language="typescript"
          filename="watchoptions-option.ts"
        />

        {/* plugins */}
        <h3 id="plugins">plugins</h3>
        <p>
          Plugins to install before the initial load. Their load hooks run in the order they are listed.
          Plugins added later with <code>config.use()</code> only take part from the next <code>reload()</code>.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import type { ConfigPlugin } from '@oxog/config';
import { interpolationPlugin, encryptionPlugin, validationPlugin } from '@oxog/config/plugins';

const stampPlugin: ConfigPlugin = {
  name: 'stamp',
  version: '1.0.0',
  install() {},
  onAfterMerge: (config) => ({ ...(config as object), loadedAt: Date.now() }),
};

const config = await loadConfig({
  name: 'myapp',
  plugins: [
    // Resolve \${path} and \${env:VAR} references
    interpolationPlugin(),

    // Decrypt ENC: values (key defaults to CONFIG_ENCRYPTION_KEY)
    encryptionPlugin({ key: process.env.CONFIG_ENCRYPTION_KEY }),

    // Validate the result
    validationPlugin({
      schema: { type: 'object', required: ['port'], properties: { port: { type: 'integer' } } },
    }),

    // Custom plugin
    stampPlugin,
  ],
});`}
          language="typescript"
          filename="plugins-option.ts"
        />

        {/* Config File Formats */}
        <h2>Configuration File Formats</h2>
        <p>
          @oxog/config detects the file format from the extension.
          All formats are parsed with built-in, zero-dependency implementations.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-border">
            <thead>
              <tr className="bg-muted">
                <th className="border border-border px-4 py-2 text-left">Extension</th>
                <th className="border border-border px-4 py-2 text-left">Format</th>
                <th className="border border-border px-4 py-2 text-left">Features</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className={cell}><code>.json</code></td>
                <td className={cell}>JSON</td>
                <td className={cell}>Standard JSON (no comments)</td>
              </tr>
              <tr>
                <td className={cell}><code>.yaml</code>, <code>.yml</code></td>
                <td className={cell}>YAML 1.2 core schema</td>
                <td className={cell}>Anchors, aliases, block scalars, flow collections</td>
              </tr>
              <tr>
                <td className={cell}><code>.toml</code></td>
                <td className={cell}>TOML 1.0</td>
                <td className={cell}>Tables, arrays of tables, inline tables, dates</td>
              </tr>
              <tr>
                <td className={cell}><code>.ini</code></td>
                <td className={cell}>INI</td>
                <td className={cell}>Sections, key-value pairs, quoted values, indented multi-line values</td>
              </tr>
              <tr>
                <td className={cell}><code>.env</code></td>
                <td className={cell}>dotenv</td>
                <td className={cell}>Read as environment variables: only prefixed entries are applied</td>
              </tr>
              <tr>
                <td className={cell}><code>.ts</code>, <code>.mts</code>, <code>.js</code>, <code>.mjs</code>, <code>.cjs</code></td>
                <td className={cell}>Modules</td>
                <td className={cell}>Default export; TypeScript uses Node's type stripping (Node 22.18+, 24+)</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Environment Variable Parsing */}
        <h2>Environment Variable Parsing</h2>
        <p>
          Values are coerced to the type of the value they replace. An impossible conversion throws a{' '}
          <code>ConfigError</code> with code <code>ENV_COERCION</code>. New keys become booleans for{' '}
          <code>true</code>/<code>false</code>, numbers for plain numbers, and strings otherwise.
        </p>

        <CodeBlockIDE
          code={`# Existing values (from files or defaults) decide the type
MYAPP_PORT=3000                 # port: 3000 -> number 3000
MYAPP_PORT=eighty               # throws ConfigError [ENV_COERCION]
MYAPP_DEBUG=yes                 # debug: false -> boolean true (true/false/1/0/yes/no/on/off)
MYAPP_HOSTS='["a","b"]'         # hosts: [...] -> array ['a', 'b'] (JSON)
MYAPP_FEATURES=auth,cache       # features: [...] -> array ['auth', 'cache'] (comma-separated)
MYAPP_DATABASE__HOST=db         # database.host -> 'db'

# New keys
MYAPP_VERBOSE=true              # verbose: true (boolean)
MYAPP_RETRIES=3                 # retries: 3 (number)
MYAPP_REGION=eu-west-1          # region: 'eu-west-1' (string)`}
          language="bash"
          filename="env-parsing.txt"
        />

        {/* File Resolution Order */}
        <h2>File Resolution Order</h2>
        <p>
          Configuration is loaded and merged in a specific order. Later sources
          override earlier ones.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  env: 'production',
  paths: ['./secrets.yaml'],
  defaults: { port: 3000 },
});

// Resolution order (lowest to highest priority):
// 1. defaults                      { port: 3000 }
// 2. myapp.config.yaml             { port: 8080, db: 'localhost' }
// 3. myapp.config.production.yaml  { db: 'prod.example.com' }
// 4. myapp.config.local.yaml       (if present)
// 5. ./secrets.yaml                (paths)
// 6. environment variables         MYAPP_PORT=9000

// Final result:
// {
//   port: 9000,            // from env var (highest priority)
//   db: 'prod.example.com' // from production config
// }`}
          language="typescript"
          filename="resolution-order.ts"
        />
      </div>
    </div>
  );
}
