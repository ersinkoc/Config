import { CodeBlockIDE } from '../code/CodeBlockIDE';

export function QuickStart() {
  const basicCode = `import { loadConfig } from '@oxog/config';

interface AppConfig {
  port: number;
  database: { host: string; port: number; name: string };
}

// Loads myapp.config.yaml, then myapp.config.<env>.yaml and
// myapp.config.local.yaml if present, then MYAPP_* environment variables
const config = await loadConfig<AppConfig>({ name: 'myapp' });

// Typed access with dot paths
const port = config.get('port');            // number
const dbHost = config.get('database.host'); // string

// Untyped paths accept a default
const timeout = config.get('server.timeout', 5000);`;

  const yamlConfig = `port: 3000
database:
  host: localhost
  port: 5432
  name: myapp
server:
  plugins:
    - auth
    - cors`;

  return (
    <section className="container mx-auto px-4 py-20">
      <div className="text-center mb-16">
        <h2 className="text-4xl font-bold mb-4">Quick Start</h2>
        <p className="text-xl text-muted-foreground">
          Get up and running in seconds
        </p>
      </div>

      <div className="max-w-4xl mx-auto space-y-8">
        <div>
          <h3 className="text-2xl font-semibold mb-4">1. Install</h3>
          <CodeBlockIDE
            code="npm install @oxog/config"
            language="bash"
            filename="terminal"
            showLineNumbers={false}
          />
        </div>

        <div>
          <h3 className="text-2xl font-semibold mb-4">2. Create a config file</h3>
          <CodeBlockIDE
            code={yamlConfig}
            language="yaml"
            filename="myapp.config.yaml"
          />
        </div>

        <div>
          <h3 className="text-2xl font-semibold mb-4">3. Load and use</h3>
          <CodeBlockIDE
            code={basicCode}
            language="typescript"
            filename="app.ts"
          />
        </div>
      </div>
    </section>
  );
}
