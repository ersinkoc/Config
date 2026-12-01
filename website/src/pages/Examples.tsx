import { CodeBlockIDE } from '../components/code/CodeBlockIDE';

export function Examples() {
  return (
    <div className="py-12 max-w-4xl">
      <h1 className="text-5xl font-bold mb-6">Examples</h1>

      <div className="prose prose-lg dark:prose-invert max-w-none">
        <p className="text-xl text-muted-foreground mb-8">
          Real-world examples showing how to use @oxog/config in your applications.
          From basic usage to advanced patterns.
        </p>

        {/* Express.js Server */}
        <h2>Express.js Server</h2>
        <p>Complete example of configuring an Express.js server with database and middleware settings:</p>

        <CodeBlockIDE
          code={`# myapp.config.yaml
server:
  port: 3000
  host: localhost
  cors:
    origin: "*"
    credentials: true

database:
  host: localhost
  port: 5432
  name: myapp_db
  pool:
    min: 2
    max: 10

logging:
  level: info
  format: json`}
          language="yaml"
          filename="myapp.config.yaml"
        />

        <CodeBlockIDE
          code={`import express from 'express';
import cors from 'cors';
import { loadConfig } from '@oxog/config';

interface ServerConfig {
  server: {
    port: number;
    host: string;
    cors: { origin: string; credentials: boolean };
  };
  database: {
    host: string;
    port: number;
    name: string;
    pool: { min: number; max: number };
  };
  logging: {
    level: string;
    format: string;
  };
}

async function bootstrap() {
  // Loads myapp.config.yaml, myapp.config.<env>.yaml and MYAPP_* variables
  const config = await loadConfig<ServerConfig>({ name: 'myapp' });

  const app = express();

  // Configure CORS from config
  app.use(cors({
    origin: config.get('server.cors.origin'),
    credentials: config.get('server.cors.credentials'),
  }));

  // Use config values
  const port = config.get('server.port');
  const host = config.get('server.host');

  app.listen(port, host, () => {
    console.log(\`Server running at http://\${host}:\${port}\`);
  });
}

bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});`}
          language="typescript"
          filename="server.ts"
        />

        {/* Environment-Based Configuration */}
        <h2>Environment-Based Configuration</h2>
        <p>
          Environment-specific settings are merged automatically. The loader merges{' '}
          <code>myapp.config.yaml</code> with <code>myapp.config.production.yaml</code> when{' '}
          <code>NODE_ENV=production</code> (or <code>env: 'production'</code>).
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <CodeBlockIDE
              code={`# myapp.config.yaml (base)
port: 3000
debug: true

database:
  host: localhost
  port: 5432

logging:
  level: debug`}
              language="yaml"
              filename="myapp.config.yaml"
            />
          </div>
          <div>
            <CodeBlockIDE
              code={`# myapp.config.production.yaml
port: 8080
debug: false

database:
  host: db.example.com
  ssl: true

logging:
  level: error`}
              language="yaml"
              filename="myapp.config.production.yaml"
            />
          </div>
        </div>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  env: process.env.NODE_ENV ?? 'development',
  environments: ['development', 'staging', 'production'],
});

// In development: port = 3000, debug = true
// In production:  port = 8080, debug = false, database.ssl = true
console.log(config.get('port'));
console.log(config.get('database.host'));`}
          language="typescript"
          filename="env-config.ts"
        />

        {/* Hot Reload */}
        <h2>Hot Reload with File Watching</h2>
        <p>Automatically reload configuration when files change:</p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  watch: true,
  watchOptions: {
    debounce: 100, // Wait 100ms before reloading
  },
});

// One event per changed path
config.on('change', (event) => {
  console.log(\`Config changed: \${event.path}\`);
  console.log(\`  Old value: \${JSON.stringify(event.oldValue)}\`);
  console.log(\`  New value: \${JSON.stringify(event.newValue)}\`);
});

config.on('reload', () => {
  console.log('Configuration reloaded from files');
  // Restart services, update caches, etc.
  restartDatabaseConnection(config.get('database'));
});

// A broken edit keeps the previous configuration
config.on('error', (error) => {
  console.error('Reload failed:', error.message);
});

// Stop watching when done
process.on('SIGTERM', () => {
  config.unwatch();
  process.exit(0);
});`}
          language="typescript"
          filename="hot-reload.ts"
        />

        {/* Encrypted Secrets */}
        <h2>Encrypted Secrets</h2>
        <p>Store sensitive values securely with AES-256-GCM encryption:</p>

        <CodeBlockIDE
          code={`import { encrypt } from '@oxog/config';

// First, encrypt your secrets (run once)
const key = process.env.CONFIG_ENCRYPTION_KEY!;
const encrypted = encrypt('my-api-secret-key', key);
console.log(encrypted); // 'ENC:...' -> save this to your config file

// myapp.config.yaml with encrypted values
// database:
//   password: "ENC:..."  # encrypted value
// api:
//   key: "ENC:..."       # encrypted value`}
          language="typescript"
          filename="encrypt-secrets.ts"
        />

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import { encryptionPlugin } from '@oxog/config/plugins';

// Load config with automatic decryption of every ENC: value
const config = await loadConfig({
  name: 'myapp',
  plugins: [
    // key defaults to process.env.CONFIG_ENCRYPTION_KEY
    encryptionPlugin({ key: process.env.CONFIG_ENCRYPTION_KEY }),
  ],
});

// Values are automatically decrypted (a wrong key throws EncryptionError)
const dbPassword = config.get('database.password');
const apiKey = config.get('api.key');`}
          language="typescript"
          filename="decrypt-config.ts"
        />

        {/* Variable Interpolation */}
        <h2>Variable Interpolation</h2>
        <p>Reference other config values and environment variables:</p>

        <CodeBlockIDE
          code={`# myapp.config.yaml
app:
  name: myapp
  version: 1.0.0

paths:
  data: /var/data/\${app.name}
  logs: /var/log/\${app.name}
  cache: \${paths.data}/cache

database:
  host: \${env:DATABASE_HOST:-localhost}
  port: \${env:DATABASE_PORT:-5432}
  url: postgresql://\${database.host}:\${database.port}/\${app.name}`}
          language="yaml"
          filename="myapp.config.yaml"
        />

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import { interpolationPlugin } from '@oxog/config/plugins';

const config = await loadConfig({
  name: 'myapp',
  plugins: [interpolationPlugin()],
});

// Variables are resolved
console.log(config.get('paths.data'));   // /var/data/myapp
console.log(config.get('paths.cache'));  // /var/data/myapp/cache
console.log(config.get('database.url')); // postgresql://localhost:5432/myapp`}
          language="typescript"
          filename="interpolation.ts"
        />

        {/* Schema Validation */}
        <h2>Schema Validation</h2>
        <p>Validate configuration with JSON Schema and get detailed error messages:</p>

        <CodeBlockIDE
          code={`import { loadConfig, ValidationError } from '@oxog/config';
import { validationPlugin, type ValidationSchema } from '@oxog/config/plugins';

const schema: ValidationSchema = {
  type: 'object',
  properties: {
    port: {
      type: 'integer',
      minimum: 1,
      maximum: 65535,
      description: 'Server port number',
    },
    database: {
      type: 'object',
      properties: {
        host: { type: 'string', minLength: 1 },
        port: { type: 'integer' },
        name: { type: 'string', pattern: '^[a-z_]+$' },
      },
      required: ['host', 'port', 'name'],
    },
    features: {
      type: 'array',
      items: { type: 'string' },
      uniqueItems: true,
    },
  },
  required: ['port', 'database'],
};

try {
  const config = await loadConfig({
    name: 'myapp',
    plugins: [validationPlugin({ schema })],
  });
  console.log('Config is valid:', config.get('port'));
} catch (error) {
  if (error instanceof ValidationError) {
    console.error('Config validation failed:');
    error.errors.forEach((issue) => {
      console.error(\`  - \${issue.path}: \${issue.message}\`);
    });
    process.exit(1);
  }
  throw error;
}`}
          language="typescript"
          filename="validation.ts"
        />

        {/* Multiple Config Sources */}
        <h2>Multiple Configuration Sources</h2>
        <p>Merge configuration from multiple files with different priorities:</p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

const config = await loadConfig({
  name: 'myapp',
  // Loaded after myapp.config.* (and its env/local variants); must exist
  paths: [
    './config/default.yaml',     // Base configuration
    './config/overrides.yaml',   // Team overrides
    './config/secrets.yaml',     // Secrets file (gitignored)
  ],
  // Environment variables take highest priority (this is the default prefix)
  envPrefix: 'MYAPP_',
  // Merge strategies
  mergeStrategy: {
    default: 'merge',           // Deep merge objects
    arrays: 'unique',           // Merge arrays, remove duplicates
    paths: {
      'server.plugins': 'append', // Always append plugins
      'database.hosts': 'replace', // Replace hosts array entirely
    },
  },
});

// Resolution order (highest to lowest):
// 1. Environment variables (MYAPP_PORT, MYAPP_DATABASE__HOST, etc.)
// 2. secrets.yaml
// 3. overrides.yaml
// 4. default.yaml
// 5. myapp.config.local.*, myapp.config.<env>.*, myapp.config.* (if present)`}
          language="typescript"
          filename="multi-source.ts"
        />

        {/* Custom Plugin */}
        <h2>Creating a Custom Plugin</h2>
        <p>Extend functionality with your own plugins:</p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import type { ConfigPlugin } from '@oxog/config';

// Plugin that logs loading and changes
const loggingPlugin: ConfigPlugin = {
  name: 'logging-plugin',
  version: '1.0.0',

  install() {
    console.log('Logging plugin installed');
  },

  onAfterMerge(data) {
    console.log('Config loaded:', Object.keys(data as object));
    // Returning nothing keeps the data unchanged
  },

  onChange(event) {
    console.log(\`Config changed: \${event.path}\`);
    console.log(\`  From: \${JSON.stringify(event.oldValue)}\`);
    console.log(\`  To: \${JSON.stringify(event.newValue)}\`);
  },
};

interface Database {
  host?: string;
  port?: number;
  name?: string;
}

// Plugin that adds computed values
const computedPlugin: ConfigPlugin = {
  name: 'computed-plugin',
  version: '1.0.0',
  install() {},

  onAfterMerge(data) {
    const config = data as { database?: Database };
    return {
      ...config,
      computed: {
        dbUrl: \`postgresql://\${config.database?.host}:\${config.database?.port}/\${config.database?.name}\`,
        isProduction: process.env.NODE_ENV === 'production',
        startedAt: new Date().toISOString(),
      },
    };
  },
};

// Use the plugins (hooks run in this order)
const config = await loadConfig({
  name: 'myapp',
  plugins: [loggingPlugin, computedPlugin],
});

console.log(config.get('computed.dbUrl'));
console.log(config.get('computed.isProduction'));`}
          language="typescript"
          filename="custom-plugin.ts"
        />

        {/* Configuration Formats */}
        <h2>Configuration Formats</h2>
        <p>All supported configuration formats:</p>

        <h3>JSON</h3>
        <CodeBlockIDE
          code={`{
  "port": 3000,
  "database": {
    "host": "localhost",
    "port": 5432,
    "name": "myapp_db"
  },
  "features": ["auth", "logging", "caching"]
}`}
          language="json"
          filename="myapp.config.json"
        />

        <h3>YAML</h3>
        <CodeBlockIDE
          code={`# Application configuration
port: 3000

database:
  host: localhost
  port: 5432
  name: myapp_db

features:
  - auth
  - logging
  - caching`}
          language="yaml"
          filename="myapp.config.yaml"
        />

        <h3>TOML</h3>
        <CodeBlockIDE
          code={`# Application configuration
port = 3000
features = ["auth", "logging", "caching"]

[database]
host = "localhost"
port = 5432
name = "myapp_db"`}
          language="toml"
          filename="myapp.config.toml"
        />

        <h3>INI</h3>
        <CodeBlockIDE
          code={`port = 3000

[database]
host = localhost
port = 5432
name = myapp_db`}
          language="ini"
          filename="myapp.config.ini"
        />

        <h3>ENV</h3>
        <CodeBlockIDE
          code={`# Read as environment variables: only MYAPP_* entries are applied,
# with __ separating nested keys (process.env wins over .env)
MYAPP_PORT=3000
MYAPP_DATABASE__HOST=localhost
MYAPP_DATABASE__PORT=5432
MYAPP_DATABASE__NAME=myapp_db
MYAPP_FEATURES=auth,logging,caching`}
          language="bash"
          filename=".env"
        />

        {/* More Examples */}
        <h2>More Examples</h2>
        <p>Check out the examples directory in the repository for more detailed examples:</p>
        <ul>
          <li><a href="https://github.com/ersinkoc/config/tree/main/examples" className="text-primary hover:underline">GitHub Examples Repository</a></li>
        </ul>
      </div>
    </div>
  );
}
