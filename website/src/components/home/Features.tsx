import { FileText, Layers, Puzzle, Shield, Zap, Settings } from 'lucide-react';

const features = [
  {
    icon: FileText,
    title: 'Multi-Format Support',
    description: 'JSON, YAML, TOML, INI, .env and TypeScript/JavaScript modules, detected by file extension',
  },
  {
    icon: Layers,
    title: 'Layered Sources',
    description: 'defaults, base file, environment file, local file, explicit paths, then prefixed environment variables',
  },
  {
    icon: Puzzle,
    title: 'Plugin Architecture',
    description: 'Validation, interpolation, secret decryption and file watching as plugins, plus your own load hooks',
  },
  {
    icon: Settings,
    title: 'Deep Merging',
    description: 'Merge or replace objects; replace, append, prepend or unique arrays; per-path strategies',
  },
  {
    icon: Zap,
    title: 'Hot Reload',
    description: 'Watch files, get one change event per changed path; a broken edit keeps the last good configuration',
  },
  {
    icon: Shield,
    title: 'Type Safety',
    description: "Typed dot paths: config.get('database.port') is a number when your config type says so",
  },
];

export function Features() {
  return (
    <section className="container mx-auto px-4 py-20">
      <div className="text-center mb-16">
        <h2 className="text-4xl font-bold mb-4">Everything you need</h2>
        <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
          A powerful, flexible configuration loader designed for modern applications
        </p>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
        {features.map((feature) => {
          const Icon = feature.icon;
          return (
            <div
              key={feature.title}
              className="p-6 rounded-xl border border-border bg-card hover:border-primary/50 transition-colors"
            >
              <div className="w-12 h-12 rounded-lg bg-primary/10 flex items-center justify-center mb-4">
                <Icon className="w-6 h-6 text-primary" />
              </div>
              <h3 className="text-xl font-semibold mb-2">{feature.title}</h3>
              <p className="text-muted-foreground">{feature.description}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
