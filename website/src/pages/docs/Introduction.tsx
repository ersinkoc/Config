import { CodeBlockIDE } from '../../components/code/CodeBlockIDE';
import { Link } from 'react-router-dom';

export function Introduction() {
  return (
    <div className="py-12 max-w-4xl">
      <h1 className="text-5xl font-bold mb-6">Introduction</h1>

      <div className="prose prose-lg dark:prose-invert max-w-none">
        <p className="text-xl text-muted-foreground mb-8">
          @oxog/config is a zero-dependency configuration loader for Node.js. It loads JSON, YAML, TOML, INI,
          .env and TypeScript files, layers them with defaults and environment variables, and gives you typed
          access, schema validation, interpolation, encrypted secrets and hot reload.
        </p>

        {/* Motivation */}
        <h2>Motivation</h2>
        <p>
          Configuration management is a fundamental part of every application, yet most solutions
          either lack features or come with heavy dependencies. We built @oxog/config to solve this:
        </p>
        <ul>
          <li><strong>No dependency bloat:</strong> no runtime dependencies, only Node.js built-ins</li>
          <li><strong>One library, all formats:</strong> one loader for JSON, YAML, TOML, INI, .env and TypeScript files</li>
          <li><strong>Fails loudly:</strong> syntax errors, missing files, bad environment values and schema violations throw instead of producing partial configuration</li>
          <li><strong>TypeScript-first:</strong> typed dot paths, so <code>config.get('database.port')</code> is a <code>number</code></li>
        </ul>

        {/* Key Features */}
        <h2>Key Features</h2>

        <div className="not-prose grid grid-cols-1 md:grid-cols-2 gap-4 my-8">
          <div className="p-4 rounded-lg border border-border bg-card">
            <h3 className="font-semibold mb-2">Zero Dependencies</h3>
            <p className="text-sm text-muted-foreground">
              No runtime dependencies. Everything is implemented from scratch in pure TypeScript.
              Your bundle stays small and your security footprint stays minimal.
            </p>
          </div>
          <div className="p-4 rounded-lg border border-border bg-card">
            <h3 className="font-semibold mb-2">Multi-Format Support</h3>
            <p className="text-sm text-muted-foreground">
              JSON, YAML, TOML, INI and .env files, plus TypeScript/JavaScript modules, with the
              format detected from the file extension.
            </p>
          </div>
          <div className="p-4 rounded-lg border border-border bg-card">
            <h3 className="font-semibold mb-2">Layered Sources</h3>
            <p className="text-sm text-muted-foreground">
              Defaults, <code>myapp.config.yaml</code>, <code>myapp.config.production.yaml</code>,{' '}
              <code>myapp.config.local.yaml</code>, explicit paths and <code>MYAPP_*</code> environment
              variables are merged in that order.
            </p>
          </div>
          <div className="p-4 rounded-lg border border-border bg-card">
            <h3 className="font-semibold mb-2">Plugin Architecture</h3>
            <p className="text-sm text-muted-foreground">
              Validation, interpolation, secret decryption and file watching are plugins. Your own
              plugins can hook into loading, parsing, merging, get/set and change events.
            </p>
          </div>
          <div className="p-4 rounded-lg border border-border bg-card">
            <h3 className="font-semibold mb-2">Type Safety</h3>
            <p className="text-sm text-muted-foreground">
              Pass your config interface to <code>loadConfig&lt;T&gt;()</code> and dot paths are
              type-checked, with the value type inferred.
            </p>
          </div>
          <div className="p-4 rounded-lg border border-border bg-card">
            <h3 className="font-semibold mb-2">Hot Reload</h3>
            <p className="text-sm text-muted-foreground">
              Watch configuration files and reload on change. One <code>change</code> event per changed
              path; a broken edit keeps the last good configuration.
            </p>
          </div>
        </div>

        {/* Architecture */}
        <h2>Architecture</h2>
        <p>
          @oxog/config follows a micro-kernel architecture. The kernel provides plugin management, an event bus,
          file access and a value cache; the config instance loads and merges sources and runs plugin hooks.
        </p>

        <CodeBlockIDE
          code={`┌─────────────────────────────────────────────────────────────────┐
│                         User Application                         │
├─────────────────────────────────────────────────────────────────┤
│                       Config Instance API                        │
│        get() · set() · has() · delete() · watch() · reload()    │
├─────────────────────────────────────────────────────────────────┤
│                        Plugin Registry                           │
│           use() · register() · unregister() · list()            │
├──────────┬──────────┬──────────┬──────────┬────────────────────┤
│  JSON    │  YAML    │  TOML    │  INI     │  .env Parser       │
│  Parser  │  Parser  │  Parser  │  Parser  │  + Env Overrides   │
├──────────┴──────────┴──────────┴──────────┴────────────────────┤
│                      Optional Plugins                            │
│        Validation · Encryption · Interpolation · Watch         │
├─────────────────────────────────────────────────────────────────┤
│                        Micro Kernel                              │
│        Event Bus · Plugin Manager · File Access · Cache         │
└─────────────────────────────────────────────────────────────────┘`}
          language="text"
          filename="architecture.txt"
          showLineNumbers={false}
        />

        <h3>Core Components</h3>
        <ul>
          <li>
            <strong>Micro Kernel:</strong> Manages plugin installation and provides the event bus
            (e.g. <code>config:loaded</code>), file access and a value cache.
          </li>
          <li>
            <strong>Plugin Registry:</strong> Keeps the installed plugins. Their hooks run in the order the
            plugins were listed; errors thrown by a hook propagate as <code>PluginError</code>.
          </li>
          <li>
            <strong>Config Instance:</strong> The public API you interact with. Provides methods to access,
            modify, and watch configuration values.
          </li>
          <li>
            <strong>Parsers:</strong> Each file format has a built-in parser, selected by file extension.
          </li>
        </ul>

        {/* How It Works */}
        <h2>How It Works</h2>
        <p>When you call <code>loadConfig()</code>, the following happens:</p>

        <ol>
          <li><strong>Before Load:</strong> Each plugin's <code>onBeforeLoad</code> hook may adjust the load options</li>
          <li><strong>Check Environment:</strong> The environment is <code>env</code>, else <code>NODE_ENV</code>, else <code>development</code>; with <code>environments</code> set, other values throw</li>
          <li><strong>Discover Files:</strong> <code>&lt;name&gt;.config.*</code>, <code>&lt;name&gt;.config.&lt;env&gt;.*</code>, <code>&lt;name&gt;.config.local.*</code> and <code>.env</code> files in <code>cwd</code>, then the <code>paths</code> you list (which must exist)</li>
          <li><strong>Parse Files:</strong> Each file is parsed by its format's parser, then passed through <code>onAfterParse</code> hooks; syntax errors throw <code>ParseError</code></li>
          <li><strong>Merge:</strong> <code>defaults</code> and the files are merged in order using <code>mergeStrategy</code></li>
          <li><strong>Environment Overrides:</strong> Prefixed variables from <code>process.env</code> and <code>.env</code> files override values</li>
          <li><strong>After Merge:</strong> <code>onAfterMerge</code> hooks run (interpolation, decryption, validation), then <code>required</code> paths are checked</li>
          <li><strong>Return Instance:</strong> The Config instance is returned; with <code>watch</code> enabled, files are watched</li>
        </ol>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';
import { validationPlugin } from '@oxog/config/plugins';

const config = await loadConfig({
  name: 'myapp',                                   // myapp.config.* files, MYAPP_ variables
  env: 'production',                               // also loads myapp.config.production.*
  environments: ['development', 'production'],     // any other env throws
  paths: ['./secrets.json'],                       // extra file, must exist
  defaults: { port: 3000 },                        // lowest priority
  plugins: [validationPlugin({ schema: { type: 'object', required: ['port'] } })],
});

// Merge order (later wins):
// 1. defaults
// 2. myapp.config.yaml           (base)
// 3. myapp.config.production.yaml (environment)
// 4. myapp.config.local.yaml     (local, keep out of version control)
// 5. ./secrets.json              (paths)
// 6. MYAPP_* environment variables (process.env and .env files)`}
          language="typescript"
          filename="loading-process.ts"
        />

        {/* Built-in Implementations */}
        <h2>What We Built From Scratch</h2>
        <p>
          Unlike other configuration libraries that rely on external dependencies, we implemented
          everything from scratch to keep the bundle small and secure:
        </p>

        <ul>
          <li>
            <strong>YAML Parser:</strong> YAML 1.2 core schema with anchors and aliases, block scalars and
            flow collections. No js-yaml dependency.
          </li>
          <li>
            <strong>TOML Parser:</strong> TOML 1.0 with tables, arrays of tables, inline tables, dates and
            multi-line strings. No @iarna/toml dependency.
          </li>
          <li>
            <strong>INI Parser:</strong> Sections (nested with dots), quoted values, comments and indented
            multi-line values.
          </li>
          <li>
            <strong>.env Parser:</strong> Quoted and multi-line values, <code>export</code> lines, comments and
            <code>$VAR</code> / <code>{'${VAR:-default}'}</code> expansion (earlier variables in the file first, then
            the environment; single-quoted values are literal).
          </li>
          <li>
            <strong>Deep Merge:</strong> Intelligent deep merge with configurable strategies for objects,
            arrays, and specific paths. No lodash.merge dependency.
          </li>
          <li>
            <strong>File Watcher:</strong> <code>fs.watch</code>-based watching with debouncing that follows
            atomic saves. No chokidar dependency.
          </li>
          <li>
            <strong>AES-256-GCM Encryption:</strong> Secure encryption for sensitive configuration values
            using Node.js crypto module.
          </li>
          <li>
            <strong>Schema Validation:</strong> A JSON Schema subset (types, enum, const, default, bounds,
            pattern, format, required, additionalProperties, anyOf/oneOf/allOf/not) that reports every issue.
            No ajv dependency.
          </li>
        </ul>

        {/* Installation */}
        <h2>Installation</h2>
        <p>Install @oxog/config using your preferred package manager:</p>

        <CodeBlockIDE
          code={`# npm
npm install @oxog/config

# yarn
yarn add @oxog/config

# pnpm
pnpm add @oxog/config`}
          language="bash"
          filename="terminal"
          showLineNumbers={false}
        />

        {/* Quick Start */}
        <h2>Quick Start</h2>
        <p>Here's a minimal example to get you started:</p>

        <CodeBlockIDE
          code={`import { loadConfig } from '@oxog/config';

// Define your config type (optional but recommended)
interface AppConfig {
  port: number;
  database: {
    host: string;
    port: number;
    name: string;
  };
}

// Load myapp.config.yaml (plus environment and local files, if present)
const config = await loadConfig<AppConfig>({ name: 'myapp' });

// Access values with dot notation (typed from AppConfig)
const port = config.get('port');            // number
const dbHost = config.get('database.host'); // string

// Paths outside AppConfig accept a default
const timeout = config.get('server.timeout', 5000);

// Check existence
if (config.has('database')) {
  console.log('Database configured!');
}

console.log(\`Server starting on port \${port}...\`);`}
          language="typescript"
          filename="app.ts"
        />

        <p>
          Create a <code>myapp.config.yaml</code> file next to it:
        </p>

        <CodeBlockIDE
          code={`port: 3000

database:
  host: localhost
  port: 5432
  name: myapp_db

server:
  timeout: 30000`}
          language="yaml"
          filename="myapp.config.yaml"
        />

        {/* Next Steps */}
        <h2>Next Steps</h2>
        <p>Now that you understand the basics, explore these topics:</p>

        <div className="not-prose grid grid-cols-1 md:grid-cols-2 gap-4 my-8">
          <Link
            to="/docs/installation"
            className="p-4 rounded-lg border border-border bg-card hover:border-primary/50 transition-colors"
          >
            <h3 className="font-semibold mb-2">Installation Guide</h3>
            <p className="text-sm text-muted-foreground">
              Detailed installation instructions and TypeScript configuration.
            </p>
          </Link>
          <Link
            to="/api"
            className="p-4 rounded-lg border border-border bg-card hover:border-primary/50 transition-colors"
          >
            <h3 className="font-semibold mb-2">API Reference</h3>
            <p className="text-sm text-muted-foreground">
              Complete API documentation with all methods and options.
            </p>
          </Link>
          <Link
            to="/examples"
            className="p-4 rounded-lg border border-border bg-card hover:border-primary/50 transition-colors"
          >
            <h3 className="font-semibold mb-2">Examples</h3>
            <p className="text-sm text-muted-foreground">
              Real-world examples from Express.js servers to encrypted secrets.
            </p>
          </Link>
          <Link
            to="/playground"
            className="p-4 rounded-lg border border-border bg-card hover:border-primary/50 transition-colors"
          >
            <h3 className="font-semibold mb-2">Playground</h3>
            <p className="text-sm text-muted-foreground">
              Try the parsers interactively in your browser.
            </p>
          </Link>
        </div>
      </div>
    </div>
  );
}
