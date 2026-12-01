import { CodeBlockIDE } from '../../components/code/CodeBlockIDE';

const cell = 'border border-border px-4 py-2';

export function Plugins() {
  return (
    <div className="py-12 max-w-4xl">
      <h1 className="text-5xl font-bold mb-6">Plugins</h1>

      <div className="prose prose-lg dark:prose-invert max-w-none">
        <p className="text-xl text-muted-foreground mb-8">
          @oxog/config uses a plugin architecture that lets you validate, transform and react to
          configuration while it is loaded, read and changed.
        </p>

        {/* Plugin System Overview */}
        <h2>Plugin System Overview</h2>
        <p>
          Loading, parsing and merging are built into the config instance. Plugins hook into that process.
          Pass plugins in <code>loadConfig({'{ plugins: [...] }'})</code> so they apply to the initial load;
          their hooks run in the order the plugins are listed. A plugin added later with{' '}
          <code>config.use()</code> only takes part from the next <code>reload()</code>. Errors thrown by hooks
          propagate as <code>PluginError</code> (configuration errors such as <code>ValidationError</code> pass through
          unchanged).
        </p>

        <div className="not-prose my-8 p-6 rounded-lg border border-border bg-card">
          <h3 className="font-semibold mb-4">Plugin Lifecycle Hooks</h3>
          <div className="space-y-2 text-sm">
            <div className="flex items-center gap-3">
              <span className="px-2 py-1 rounded bg-blue-500/10 text-blue-500 font-mono">install</span>
              <span className="text-muted-foreground">Called once when the plugin is installed, with the kernel</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="px-2 py-1 rounded bg-blue-500/10 text-blue-500 font-mono">onBeforeLoad</span>
              <span className="text-muted-foreground">Before each load or reload; may return adjusted load options</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="px-2 py-1 rounded bg-green-500/10 text-green-500 font-mono">onAfterParse</span>
              <span className="text-muted-foreground">After each file is parsed; may return transformed data</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="px-2 py-1 rounded bg-green-500/10 text-green-500 font-mono">onAfterMerge</span>
              <span className="text-muted-foreground">After all sources and env overrides are merged; may return a new object</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="px-2 py-1 rounded bg-purple-500/10 text-purple-500 font-mono">onGet / onSet</span>
              <span className="text-muted-foreground">On every <code>get()</code> / <code>set()</code>; may replace the value</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="px-2 py-1 rounded bg-yellow-500/10 text-yellow-500 font-mono">onChange</span>
              <span className="text-muted-foreground">For each changed path after a watched file changed</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="px-2 py-1 rounded bg-red-500/10 text-red-500 font-mono">onError</span>
              <span className="text-muted-foreground">When one of this plugin's hooks throws</span>
            </div>
          </div>
        </div>

        {/* Plugin Interface */}
        <h2>Plugin Interface</h2>
        <p>Every plugin implements the <code>ConfigPlugin</code> interface:</p>

        <CodeBlockIDE
          code={`interface ConfigPlugin {
  // Unique plugin name
  name: string;

  // Semantic version (e.g., '1.0.0')
  version: string;

  // Names of plugins to install first
  dependencies?: string[];

  // Called when the plugin is installed
  install: (kernel: ConfigKernel) => void;

  // Load hooks (async allowed)
  onBeforeLoad?: (options: LoadOptions) => LoadOptions | Promise<LoadOptions>;
  onAfterParse?: (data: unknown, format: string) => unknown | Promise<unknown>;
  onAfterMerge?: (config: unknown) => unknown | Promise<unknown>;

  // Access hooks
  onGet?: (path: string, value: unknown) => unknown;
  onSet?: (path: string, value: unknown) => unknown;

  // Hot reload
  onChange?: (event: ConfigChangeEvent) => void | Promise<void>;

  // Called by config.destroy() and kernel.plugins.unregister()
  onDestroy?: () => void | Promise<void>;
  onError?: (error: Error) => void;
}`}
          language="typescript"
          filename="types.ts"
        />

        {/* Built-in Plugins */}
        <h2>Built-in Plugins</h2>
        <p>
          Import them from <code>@oxog/config/plugins</code>. The parser plugins (<code>yamlParserPlugin</code>,{' '}
          <code>tomlParserPlugin</code>, <code>iniParserPlugin</code>, ...) are kept for compatibility: every
          parser is built in, so they are not needed.
        </p>

        <h3>Validation Plugin</h3>
        <p>
          Validate configuration against a JSON Schema subset. On failure it throws one{' '}
          <code>ValidationError</code> listing every issue (<code>error.errors[i].path</code>,{' '}
          <code>.message</code>). <code>default</code> values in the schema are filled in
          (<code>useDefaults</code>, on by default).
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import { validationPlugin } from '@oxog/config/plugins';

const config = await loadConfig({
  name: 'myapp',
  plugins: [
    validationPlugin({
      schema: {
        type: 'object',
        properties: {
          port: {
            type: 'integer',
            minimum: 1,
            maximum: 65535,
          },
          database: {
            type: 'object',
            properties: {
              host: { type: 'string', format: 'hostname' },
              port: { type: 'integer' },
              ssl: { type: 'boolean', default: false },
            },
            required: ['host', 'port'],
          },
        },
        required: ['port', 'database'],
      },
    }),
  ],
});

// Supported keywords: type (incl. integer and type arrays), enum, const, default,
// minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf, minLength,
// maxLength, pattern, format (email, uri/url, hostname, ipv4, port, date-time),
// items, minItems, maxItems, uniqueItems, properties, required,
// additionalProperties, anyOf, oneOf, allOf, not`}
          language="typescript"
          filename="validation-plugin.ts"
        />

        <h3>Encryption Plugin</h3>
        <p>
          Decrypt AES-256-GCM encrypted values. Encrypt a secret once with <code>encrypt()</code> and paste the{' '}
          <code>ENC:...</code> string into your config file. The plugin decrypts every <code>ENC:</code> string after
          merging; a wrong key throws <code>EncryptionError</code>.
        </p>

        <CodeBlockIDE
          code={`import { loadConfig, encrypt } from '@oxog/config';
import { encryptionPlugin } from '@oxog/config/plugins';

// Step 1: Encrypt your secrets (one-time setup)
const key = process.env.CONFIG_ENCRYPTION_KEY!;
const encryptedPassword = encrypt('my-db-password', key);
console.log(encryptedPassword); // 'ENC:...' -> store it in myapp.config.yaml

// Step 2: Load config with automatic decryption
const config = await loadConfig({
  name: 'myapp',
  plugins: [
    // key defaults to process.env.CONFIG_ENCRYPTION_KEY
    encryptionPlugin({ key }),
  ],
});

// Access decrypted values normally
const dbPassword = config.get('database.password'); // 'my-db-password'`}
          language="typescript"
          filename="encryption-plugin.ts"
        />

        <h3>Interpolation Plugin</h3>
        <p>Reference other configuration values and environment variables:</p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import { interpolationPlugin } from '@oxog/config/plugins';

// myapp.config.yaml:
// app:
//   name: myapp
// paths:
//   base: /var/data
//   logs: \${paths.base}/logs
//   cache: \${paths.base}/cache/\${app.name}
// database:
//   host: \${env:DATABASE_HOST:-localhost}
//   url: postgres://\${database.host}:5432
// price: $\${literal}

const config = await loadConfig({
  name: 'myapp',
  plugins: [
    interpolationPlugin({
      // Allow \${env:VAR} references (default: true)
      allowEnv: true,
      // Variables for \${env:VAR} (default: process.env)
      env: process.env,
    }),
  ],
});

// Variables are resolved
console.log(config.get('paths.logs'));    // /var/data/logs
console.log(config.get('paths.cache'));   // /var/data/cache/myapp
console.log(config.get('database.host')); // localhost (or DATABASE_HOST)

// A value that is exactly one reference keeps the referenced type.
// Unresolved references and cycles throw (INTERPOLATION_ERROR).`}
          language="typescript"
          filename="interpolation-plugin.ts"
        />

        <h3>Watch Plugin</h3>
        <p>
          <code>watchPlugin(options)</code> turns on watching with the given options, the same as{' '}
          <code>watch: true</code> plus <code>watchOptions</code>:
        </p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import { watchPlugin } from '@oxog/config/plugins';

const config = await loadConfig({
  name: 'myapp',
  plugins: [
    watchPlugin({
      // Debounce delay in ms
      debounce: 100,
    }),
  ],
});

// Subscribe to reload events
config.on('reload', () => {
  console.log('Config reloaded!');
  // Restart services, update caches, etc.
});

// Subscribe to individual changes
config.on('change', (event) => {
  console.log(\`Changed: \${event.path}\`);
});

// Cleanup when done
process.on('SIGTERM', () => {
  config.unwatch();
});`}
          language="typescript"
          filename="watch-plugin.ts"
        />

        <h3>Cache Plugin (deprecated)</h3>
        <p>
          <code>cachePlugin()</code> has no effect in 2.0: values are always read from memory. It is kept so
          existing code still compiles.
        </p>

        {/* Creating Custom Plugins */}
        <h2>Creating Custom Plugins</h2>
        <p>Create your own plugins to extend functionality:</p>

        <h3>Simple Logging Plugin</h3>
        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import type { ConfigPlugin } from '@oxog/config';

const loggingPlugin: ConfigPlugin = {
  name: 'logging',
  version: '1.0.0',

  install(kernel) {
    kernel.on('config:loaded', (event) => {
      const { files } = event as { files: string[] };
      console.log('[Config] Loaded files:', files);
    });
  },

  onAfterMerge(config) {
    console.log('[Config] Merged:', Object.keys(config as object).length, 'keys');
    // Returning undefined keeps the data unchanged
  },

  onChange(event) {
    console.log(\`[Config] Changed: \${event.path}\`);
    console.log(\`  From: \${JSON.stringify(event.oldValue)}\`);
    console.log(\`  To: \${JSON.stringify(event.newValue)}\`);
  },
};

// Use the plugin
const config = await loadConfig({
  name: 'myapp',
  plugins: [loggingPlugin],
});`}
          language="typescript"
          filename="logging-plugin.ts"
        />

        <h3>Environment-Specific Defaults Plugin</h3>
        <CodeBlockIDE
          code={`import { loadConfig, mergeConfigs } from '@oxog/config';
import type { ConfigPlugin } from '@oxog/config';

interface EnvDefaultsOptions {
  development?: Record<string, unknown>;
  staging?: Record<string, unknown>;
  production?: Record<string, unknown>;
}

function envDefaultsPlugin(options: EnvDefaultsOptions): ConfigPlugin {
  return {
    name: 'env-defaults',
    version: '1.0.0',
    install() {},

    onAfterMerge(data) {
      const env = process.env.NODE_ENV || 'development';
      const defaults = options[env as keyof EnvDefaultsOptions] || {};

      // Loaded values win over the environment defaults
      return mergeConfigs([defaults, data as Record<string, unknown>]);
    },
  };
}

// Usage
const config = await loadConfig({
  name: 'myapp',
  plugins: [
    envDefaultsPlugin({
      development: {
        debug: true,
        database: { host: 'localhost' },
      },
      production: {
        debug: false,
        database: { host: 'db.prod.example.com' },
      },
    }),
  ],
});`}
          language="typescript"
          filename="env-defaults-plugin.ts"
        />

        <h3>Computed Values Plugin</h3>
        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import type { ConfigPlugin } from '@oxog/config';

interface DatabaseSettings {
  host?: string;
  port?: number;
  name?: string;
}

function computedPlugin(): ConfigPlugin {
  return {
    name: 'computed',
    version: '1.0.0',
    install() {},

    // List this plugin last so it sees the final values
    onAfterMerge(data) {
      const config = data as Record<string, unknown>;
      const db = (config.database ?? {}) as DatabaseSettings;

      return {
        ...config,
        computed: {
          // Build connection URL
          databaseUrl: \`postgresql://\${db.host}:\${db.port}/\${db.name}\`,

          // Environment flags
          isDevelopment: process.env.NODE_ENV === 'development',
          isProduction: process.env.NODE_ENV === 'production',

          // Timestamp
          loadedAt: new Date().toISOString(),
        },
      };
    },
  };
}

// Usage
const config = await loadConfig({
  name: 'myapp',
  plugins: [computedPlugin()],
});

console.log(config.get('computed.databaseUrl'));
console.log(config.get('computed.isDevelopment'));`}
          language="typescript"
          filename="computed-plugin.ts"
        />

        <h3>Secrets Manager Plugin</h3>
        <CodeBlockIDE
          code={`import { loadConfig, get, set } from '@oxog/config';
import type { ConfigPlugin } from '@oxog/config';

interface SecretsOptions {
  provider: 'aws' | 'azure' | 'gcp';
  paths: string[];
}

function secretsManagerPlugin(options: SecretsOptions): ConfigPlugin {
  return {
    name: 'secrets-manager',
    version: '1.0.0',
    install() {},

    async onAfterMerge(data) {
      const result = { ...(data as Record<string, unknown>) };

      for (const path of options.paths) {
        const value = get(result, path);

        if (typeof value === 'string' && value.startsWith('secret:')) {
          const secretId = value.slice(7);
          const secret = await fetchSecret(options.provider, secretId);
          set(result, path, secret);
        }
      }

      return result;
    },
  };
}

async function fetchSecret(provider: string, secretId: string): Promise<string> {
  // Implement based on provider
  // AWS: SecretsManager.getSecretValue()
  // Azure: KeyVault.getSecret()
  // GCP: SecretManager.accessSecretVersion()
  return \`fetched-\${provider}-\${secretId}\`;
}

// Usage
const config = await loadConfig({
  name: 'myapp',
  plugins: [
    secretsManagerPlugin({
      provider: 'aws',
      paths: ['database.password', 'api.key'],
    }),
  ],
});`}
          language="typescript"
          filename="secrets-plugin.ts"
        />

        {/* Plugin Best Practices */}
        <h2>Plugin Best Practices</h2>

        <ul>
          <li>
            <strong>Return new data or nothing:</strong> <code>onAfterParse</code> and <code>onAfterMerge</code> may return
            transformed data; returning <code>undefined</code> keeps the data unchanged. <code>onAfterMerge</code> must return
            a plain object if it returns anything.
          </li>
          <li>
            <strong>Order plugins on purpose:</strong> Hooks run in the order plugins are listed. Put interpolation and
            decryption before validation, and computed values last.
          </li>
          <li>
            <strong>Handle async operations:</strong> Load hooks (<code>onBeforeLoad</code>, <code>onAfterParse</code>,{' '}
            <code>onAfterMerge</code>, <code>onChange</code>) can be async. <code>onGet</code> and <code>onSet</code> are synchronous.
          </li>
          <li>
            <strong>Provide meaningful names:</strong> Plugin names should be unique and descriptive.
            They are listed by <code>config.plugins()</code> and used in <code>PluginError</code> messages.
          </li>
          <li>
            <strong>Document dependencies:</strong> If your plugin depends on another, declare it in the{' '}
            <code>dependencies</code> array; dependencies are installed first.
          </li>
          <li>
            <strong>Throw on bad input:</strong> A hook that throws stops the load (the previous configuration is kept on
            reload), so invalid configuration never reaches your application.
          </li>
        </ul>

        {/* Plugin Order */}
        <h2>Plugin Order</h2>
        <p>
          There is no priority setting: hooks run in the order plugins appear in <code>plugins</code>, followed by
          plugins added with <code>use()</code>. A typical order:
        </p>

        <div className="not-prose my-8">
          <table className="w-full border-collapse border border-border">
            <thead>
              <tr className="bg-muted">
                <th className="border border-border px-4 py-2 text-left">Position</th>
                <th className="border border-border px-4 py-2 text-left">Plugins</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className={cell}>1</td>
                <td className={cell}>Logging, options adjustments (<code>onBeforeLoad</code>)</td>
              </tr>
              <tr>
                <td className={cell}>2</td>
                <td className={cell}>Secret fetching, external data</td>
              </tr>
              <tr>
                <td className={cell}>3</td>
                <td className={cell}><code>interpolationPlugin()</code>, <code>encryptionPlugin()</code></td>
              </tr>
              <tr>
                <td className={cell}>4</td>
                <td className={cell}><code>validationPlugin()</code></td>
              </tr>
              <tr>
                <td className={cell}>5</td>
                <td className={cell}>Computed values</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
