import { CodeBlockIDE } from '../components/code/CodeBlockIDE';

const cell = 'border border-border px-4 py-2';

const corePlugins: [string, string][] = [
  ['mergePlugin(strategies?)', 'Sets the merge strategy used when loadConfig() gets no mergeStrategy'],
  ['defaultsPlugin(defaults?, required?)', 'Fills missing (nested) values after merging and checks required paths'],
  ['jsonParserPlugin(), envParserPlugin()', 'No-ops kept for compatibility: the parsers are built in'],
];

const optionalPlugins: [string, string][] = [
  ['validationPlugin({ schema, useDefaults? })', 'JSON Schema subset validation; throws ValidationError with every issue'],
  ['encryptionPlugin({ key? })', 'Decrypts ENC: values (AES-256-GCM); key defaults to CONFIG_ENCRYPTION_KEY'],
  ['interpolationPlugin({ env?, allowEnv? })', 'Resolves ${path}, ${env:VAR}, ${x:-fallback}; $${x} for a literal'],
  ['watchPlugin({ debounce?, persistent? })', 'Turns on file watching with these options'],
  ['yamlParserPlugin(), tomlParserPlugin(), iniParserPlugin()', 'No-ops kept for compatibility: the parsers are built in'],
  ['cachePlugin()', 'Deprecated, no effect: values are read from memory'],
];

export function API() {
  return (
    <div className="py-12 max-w-4xl">
      <h1 className="text-5xl font-bold mb-6">API Reference</h1>

      <div className="prose prose-lg dark:prose-invert max-w-none">
        <p className="text-xl text-muted-foreground mb-8">
          Complete API documentation for @oxog/config. All methods, interfaces, and types explained in detail.
        </p>

        {/* loadConfig */}
        <h2 id="loadconfig">loadConfig(options)</h2>
        <p>
          The main entry point for loading configuration. Returns a Promise that resolves to a Config instance
          with all your configuration data loaded and merged. Loading errors are thrown, never logged.
        </p>

        <h3>Type Signature</h3>
        <CodeBlockIDE
          code={`function loadConfig<T = unknown>(options: LoadOptions): Promise<Config<T>>`}
          language="typescript"
          filename="signature.ts"
          showLineNumbers={false}
        />

        <h3>Options</h3>
        <CodeBlockIDE
          code={`interface LoadOptions {
  // Required: file names (<name>.config.*) and default env prefix
  name: string;

  // Extra files, merged after discovered files; must exist (no globs)
  paths?: string[];

  // Directory to search and resolve paths against (default: process.cwd())
  cwd?: string;

  // Current environment (default: NODE_ENV, else 'development')
  env?: string;

  // Allowed environments; others throw INVALID_ENVIRONMENT
  environments?: string[];

  // Env override prefix (default: upper-cased name + '_'); false disables
  envPrefix?: string | false;

  // Nesting separator for env overrides (default: '__')
  envSeparator?: string;

  // Lowest-priority values
  defaults?: Record<string, unknown>;

  // Paths that must exist after loading (RequiredFieldError)
  required?: string[];

  // How to merge configurations from multiple sources
  mergeStrategy?: MergeStrategyOptions;

  // Enable file watching for hot reload
  watch?: boolean;

  // File watching options
  watchOptions?: WatchOptions; // { debounce?: number; persistent?: boolean }

  // Plugins applied to the initial load
  plugins?: ConfigPlugin[];
}`}
          language="typescript"
          filename="LoadOptions.ts"
        />

        <h3>Example Usage</h3>
        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

// Basic usage: myapp.config.* in the current directory
const config = await loadConfig({ name: 'myapp' });

// With environment and defaults
const prodConfig = await loadConfig({
  name: 'myapp',
  env: process.env.NODE_ENV ?? 'development',
  environments: ['development', 'staging', 'production'],
  defaults: {
    port: 3000,
    debug: false,
  },
  required: ['database.host', 'database.port'],
});

// With type safety
interface AppConfig {
  port: number;
  database: {
    host: string;
    port: number;
  };
}

const typedConfig = await loadConfig<AppConfig>({ name: 'myapp' });`}
          language="typescript"
          filename="examples.ts"
        />

        {/* Other entry points */}
        <h3>createConfig(data, plugins?) / defineConfig(data)</h3>
        <p>
          <code>createConfig()</code> builds an in-memory Config from a copy of <code>data</code>; it never reads files
          or environment variables. The plugins' <code>onAfterMerge</code> hooks (interpolation, decryption, validation) run
          on creation and must be synchronous. <code>defineConfig()</code> returns its argument unchanged and is used to type
          configuration modules such as <code>myapp.config.mts</code>.
        </p>
        <CodeBlockIDE
          code={`import { createConfig, defineConfig } from '@oxog/config';

const config = createConfig({ port: 3000, database: { host: 'localhost' } });
config.get('database.host'); // 'localhost'

// myapp.config.mts
export default defineConfig({ port: 3000, database: { host: 'localhost' } });`}
          language="typescript"
          filename="create-config.ts"
        />

        {/* Config Instance */}
        <h2 id="config-instance">Config Instance</h2>
        <p>
          The Config instance provides methods to access and modify configuration values.
        </p>

        <h3 id="get">get(path, defaultValue?)</h3>
        <p>
          Get a configuration value by dot path (<code>a.b</code>, <code>list[0].name</code>). With a typed config, known
          paths are type-checked and their value type is inferred; other paths return <code>unknown</code> or the type of
          the default value.
        </p>

        <CodeBlockIDE
          code={`// Get a simple value
const port = config.get('port'); // 3000

// Get nested values using dot notation
const dbHost = config.get('database.host'); // 'localhost'
const dbPort = config.get('database.port'); // 5432

// Get with default value
const timeout = config.get('server.timeout', 5000); // 5000 if not set

// Get array values
const features = config.get('features'); // ['auth', 'logging']
const firstFeature = config.get('features[0]'); // 'auth'

// Type-safe get (with a typed config)
const typedPort: number = typedConfig.get('port');`}
          language="typescript"
          filename="get-examples.ts"
        />

        <h3 id="set">set(path, value)</h3>
        <p>
          Set a configuration value. Missing parent objects are created. The change is in memory only and is replaced on
          the next reload.
        </p>

        <CodeBlockIDE
          code={`// Set a simple value
config.set('port', 8080);

// Set nested values (creates parent objects automatically)
config.set('database.credentials.password', 'secret');

// Set entire objects
config.set('server', {
  host: '0.0.0.0',
  port: 3000,
  timeout: 30000,
});

// Set array values
config.set('features', ['auth', 'logging', 'caching']);`}
          language="typescript"
          filename="set-examples.ts"
        />

        <h3 id="has">has(path)</h3>
        <p>
          Check if a configuration path exists.
        </p>

        <CodeBlockIDE
          code={`if (config.has('database')) {
  console.log('Database is configured');
}

if (config.has('features[0]')) {
  console.log('At least one feature enabled');
}

// Check before accessing
const timeout = config.has('server.timeout')
  ? config.get('server.timeout')
  : 5000;`}
          language="typescript"
          filename="has-examples.ts"
        />

        <h3 id="delete">delete(path)</h3>
        <p>
          Delete a configuration value. Returns <code>true</code> if something was deleted.
        </p>

        <CodeBlockIDE
          code={`// Delete a value
config.delete('server.debug');

// Delete nested value
const removed = config.delete('database.credentials.password'); // true or false

// Conditional delete
if (process.env.NODE_ENV === 'production') {
  config.delete('debug');
}`}
          language="typescript"
          filename="delete-examples.ts"
        />

        <h3 id="toobject">toObject() / toJSON() / files()</h3>
        <p>
          <code>toObject()</code> and <code>toJSON()</code> return a deep copy as a plain object, so{' '}
          <code>JSON.stringify(config)</code> works. <code>files()</code> lists the loaded files in merge order.
        </p>

        <CodeBlockIDE
          code={`// Get all config as object
const allConfig = config.toObject();
console.log(JSON.stringify(allConfig, null, 2));

// Same result
console.log(JSON.stringify(config, null, 2));

// Which files were loaded?
console.log(config.files());

// Type-safe with generics
const typed: AppConfig = typedConfig.toObject();`}
          language="typescript"
          filename="toObject-examples.ts"
        />

        <h3 id="reload">reload()</h3>
        <p>
          Reload all sources and run the load hooks again. If loading fails, the current configuration is kept and the
          error is thrown.
        </p>

        <CodeBlockIDE
          code={`// Manual reload
await config.reload();
console.log('Configuration reloaded');

// Reload on signal
process.on('SIGHUP', () => {
  config.reload().then(
    () => console.log('Config reloaded via SIGHUP'),
    (error: Error) => console.error('Reload failed, keeping old config:', error.message)
  );
});`}
          language="typescript"
          filename="reload-examples.ts"
        />

        <h3 id="watch">watch() / unwatch()</h3>
        <p>
          Start or stop watching the loaded files. On a change the configuration is reloaded; a failed reload keeps the
          previous configuration and emits an <code>error</code> event.
        </p>

        <CodeBlockIDE
          code={`// Start watching
config.watch();

// Listen for changes (one event per changed path)
config.on('change', (event) => {
  console.log(\`Config changed: \${event.path} = \${String(event.newValue)}\`);
});

config.on('reload', () => {
  console.log('Configuration files reloaded');
});

// Stop watching
config.unwatch();`}
          language="typescript"
          filename="watch-examples.ts"
        />

        <h3 id="destroy">destroy()</h3>
        <p>
          Stops watching, awaits each installed plugin's <code>onDestroy</code> hook (in reverse install order) and removes
          the plugins and event handlers.
        </p>
        <CodeBlockIDE
          code={`await config.destroy();
config.plugins(); // []`}
          language="typescript"
          filename="destroy.ts"
        />

        <h3 id="events">on(event, callback) / off(event, callback)</h3>
        <p>
          Subscribe to configuration events: <code>change</code> (<code>{'{ path, oldValue, newValue, file, timestamp }'}</code>),{' '}
          <code>reload</code> (<code>{'{ oldData, newData }'}</code>), <code>error</code> (<code>Error</code>),{' '}
          <code>watch:start</code> and <code>watch:stop</code>.
        </p>

        <CodeBlockIDE
          code={`import type { ConfigChangeEvent } from '@oxog/config';

// Subscribe to changes
const handleChange = (event: ConfigChangeEvent) => {
  console.log(\`\${event.path} changed from \${String(event.oldValue)} to \${String(event.newValue)}\`);
};
config.on('change', handleChange);

// Subscribe to reload
config.on('reload', ({ oldData, newData }) => {
  console.log('All configuration reloaded', oldData !== newData);
});

// Subscribe to errors
config.on('error', (error) => {
  console.error('Config error:', error.message);
});

// Unsubscribe
config.off('change', handleChange);`}
          language="typescript"
          filename="events-examples.ts"
        />

        {/* Merge Strategies */}
        <h2 id="merge-strategies">Merge Strategies</h2>
        <p>
          Control how configuration from multiple sources is merged.
        </p>

        <CodeBlockIDE
          code={`interface MergeStrategyOptions {
  // Strategy for objects (default: 'merge')
  default?: 'replace' | 'merge';

  // Strategy for arrays (default: 'replace')
  arrays?: 'replace' | 'append' | 'prepend' | 'unique';

  // Path-specific strategies
  paths?: Record<string, 'replace' | 'merge' | 'append' | 'prepend' | 'unique'>;
}`}
          language="typescript"
          filename="MergeStrategyOptions.ts"
        />

        <h3>Strategy Examples</h3>
        <CodeBlockIDE
          code={`// Replace (default for arrays)
// Second value completely replaces first
// { features: ['a'] } + { features: ['b'] } = { features: ['b'] }

// Append
// Arrays are concatenated
// { features: ['a'] } + { features: ['b'] } = { features: ['a', 'b'] }

// Unique
// Arrays are merged with duplicates removed
// { features: ['a', 'b'] } + { features: ['b', 'c'] } = { features: ['a', 'b', 'c'] }

// Usage
const merged = await loadConfig({
  name: 'myapp',
  mergeStrategy: {
    default: 'merge',
    arrays: 'unique',
    paths: {
      'server.plugins': 'append',
      'database.hosts': 'unique',
    },
  },
});`}
          language="typescript"
          filename="merge-examples.ts"
        />

        {/* Plugin System */}
        <h2 id="plugins">Plugin System</h2>
        <p>
          Extend @oxog/config with plugins. See <a href="/docs/plugins">Plugins</a> for details and examples.
        </p>

        <h3>Plugin Interface</h3>
        <CodeBlockIDE
          code={`interface ConfigPlugin {
  // Unique plugin name
  name: string;

  // Plugin version
  version: string;

  // Plugins to install first
  dependencies?: string[];

  // Called when the plugin is installed
  install: (kernel: ConfigKernel) => void;

  // Load hooks, run in the order plugins are listed
  onBeforeLoad?: (options: LoadOptions) => LoadOptions | Promise<LoadOptions>;
  onAfterParse?: (data: unknown, format: string) => unknown | Promise<unknown>;
  onAfterMerge?: (config: unknown) => unknown | Promise<unknown>;

  // Access hooks
  onGet?: (path: string, value: unknown) => unknown;
  onSet?: (path: string, value: unknown) => unknown;

  // Called for each changed path after a watched file changed
  onChange?: (event: ConfigChangeEvent) => void | Promise<void>;

  // Called by config.destroy() and kernel.plugins.unregister()
  onDestroy?: () => void | Promise<void>;
  onError?: (error: Error) => void;
}`}
          language="typescript"
          filename="ConfigPlugin.ts"
        />

        <h3>Using Plugins</h3>
        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import { validationPlugin, encryptionPlugin } from '@oxog/config/plugins';

const config = await loadConfig({
  name: 'myapp',
  plugins: [
    encryptionPlugin({ key: process.env.CONFIG_ENCRYPTION_KEY }),
    validationPlugin({
      schema: {
        type: 'object',
        properties: {
          port: { type: 'integer', minimum: 1, maximum: 65535 },
          database: {
            type: 'object',
            properties: {
              host: { type: 'string' },
              port: { type: 'integer' },
            },
            required: ['host', 'port'],
          },
        },
        required: ['port'],
      },
    }),
  ],
});

// Register plugin at runtime (load hooks apply from the next reload())
config.use(myCustomPlugin);
await config.reload();

// List installed plugins by name
const plugins: string[] = config.plugins(); // ['encryption', 'validation', 'my-custom-plugin']`}
          language="typescript"
          filename="plugin-examples.ts"
        />

        {/* Available Plugins */}
        <h2 id="available-plugins">Available Plugins</h2>
        <p>All plugins are exported from <code>@oxog/config/plugins</code>. None are installed automatically.</p>

        <h3>Core Plugins</h3>
        <div className="not-prose">
          <table className="w-full border-collapse border border-border">
            <thead>
              <tr className="bg-muted">
                <th className="border border-border px-4 py-2 text-left">Plugin</th>
                <th className="border border-border px-4 py-2 text-left">Description</th>
              </tr>
            </thead>
            <tbody>
              {corePlugins.map(([name, description]) => (
                <tr key={name}>
                  <td className={cell}><code>{name}</code></td>
                  <td className={cell}>{description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 className="mt-8">Optional Plugins</h3>
        <div className="not-prose">
          <table className="w-full border-collapse border border-border">
            <thead>
              <tr className="bg-muted">
                <th className="border border-border px-4 py-2 text-left">Plugin</th>
                <th className="border border-border px-4 py-2 text-left">Description</th>
              </tr>
            </thead>
            <tbody>
              {optionalPlugins.map(([name, description]) => (
                <tr key={name}>
                  <td className={cell}><code>{name}</code></td>
                  <td className={cell}>{description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Error Handling */}
        <h2 id="error-handling" className="mt-12">Error Handling</h2>
        <p>
          @oxog/config throws typed errors for different failure scenarios. All of them extend{' '}
          <code>ConfigError</code> and carry a <code>code</code>: <code>ConfigNotFoundError</code>,{' '}
          <code>ParseError</code> (<code>file</code>, <code>line</code>, <code>column</code>),{' '}
          <code>ValidationError</code> (<code>errors</code>), <code>RequiredFieldError</code>,{' '}
          <code>EncryptionError</code> and <code>PluginError</code>.
        </p>

        <CodeBlockIDE
          code={`import {
  loadConfig,
  ConfigError,
  ConfigNotFoundError,
  ValidationError,
  ParseError,
  RequiredFieldError,
} from '@oxog/config';

try {
  const config = await loadConfig({
    name: 'myapp',
    required: ['database.host'],
  });
  console.log(config.get('database.host'));
} catch (error) {
  if (error instanceof ValidationError) {
    console.error('Validation failed:', error.errors);
  } else if (error instanceof ParseError) {
    console.error(\`Parse error in \${error.file}:\${error.line}:\`, error.message);
  } else if (error instanceof ConfigNotFoundError || error instanceof RequiredFieldError) {
    console.error(error.message);
  } else if (error instanceof ConfigError) {
    console.error(\`Config error [\${error.code}]:\`, error.message);
  } else {
    throw error;
  }
}`}
          language="typescript"
          filename="error-handling.ts"
        />

        {/* TypeScript Support */}
        <h2 id="typescript">TypeScript Support</h2>
        <p>
          Pass your configuration interface to <code>loadConfig</code>. Known dot paths are checked and their value types
          are inferred (<code>ConfigPath</code> / <code>ConfigPathValue</code>).
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

// Define your config interface
interface DatabaseConfig {
  host: string;
  port: number;
  name: string;
  credentials?: {
    username: string;
    password: string;
  };
}

interface ServerConfig {
  port: number;
  timeout: number;
  plugins: string[];
}

interface AppConfig {
  database: DatabaseConfig;
  server: ServerConfig;
  features: string[];
  debug: boolean;
}

// Load with type parameter
const config = await loadConfig<AppConfig>({ name: 'myapp' });

// Type-safe access
const port: number = config.get('server.port');
const dbHost: string = config.get('database.host');
const features: string[] = config.get('features');
const user = config.get('database.credentials.username'); // string | undefined

// Unknown paths are not type-checked: they return unknown
const other = config.get('nonexistent'); // unknown`}
          language="typescript"
          filename="typescript-support.ts"
        />
      </div>
    </div>
  );
}
