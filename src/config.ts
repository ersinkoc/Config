/**
 * Config class - main interface for configuration management.
 */

import { get, set, has, deletePath, deepClone, diffPaths } from './utils/path.js';
import { mergeConfigs } from './utils/deep-merge.js';
import { detectFormat, findConfigFiles, loadTypeScriptSource, resolvePaths } from './utils/file.js';
import { applyEnvOverrides, defaultEnvPrefix } from './utils/env-overrides.js';
import { parserRegistry } from './parsers/index.js';
import { envParser } from './parsers/env.js';
import { createKernel } from './kernel.js';
import { notifyPluginError } from './kernel/plugins.js';
import {
  ConfigError,
  ConfigNotFoundError,
  ParseError,
  PluginError,
  RequiredFieldError,
} from './errors.js';
import type {
  Config,
  ConfigChangeEvent,
  ConfigEvent,
  ConfigEventHandler,
  ConfigEventMap,
  ConfigPath,
  ConfigPathValue,
  ConfigPlugin,
  EventHandler,
  FileWatchEvent,
  LoadOptions,
  WatchOptions,
} from './types.js';
import type { ConfigKernel } from './kernel.js';

type PluginHook = 'onBeforeLoad' | 'onAfterParse' | 'onAfterMerge' | 'onGet' | 'onSet' | 'onChange';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Configuration instance implementation.
 */
export class ConfigImpl<T = unknown> implements Config<T> {
  private data: Record<string, unknown> = {};
  private eventHandlers = new Map<ConfigEvent, Set<EventHandler>>();
  private configFiles: string[] = [];
  private watchedFiles = new Set<string>();
  private isWatching = false;
  private inMemory = false;
  private pending: Promise<unknown> = Promise.resolve();
  private kernel: ConfigKernel;
  private options: LoadOptions;

  constructor(options: LoadOptions) {
    if (!options || typeof options.name !== 'string' || options.name.trim() === '') {
      throw new ConfigError('Option `name` must be a non-empty string', 'INVALID_OPTIONS');
    }

    this.options = options;
    this.kernel = createKernel({
      name: options.name,
      env: options.env || process.env.NODE_ENV || 'development',
      config: this.data,
    });

    for (const plugin of options.plugins ?? []) {
      this.use(plugin);
    }
  }

  /**
   * Creates an in-memory configuration that never reads files or environment variables.
   *
   * @internal Use `createConfig()` instead.
   */
  static fromObject<T>(data: Record<string, unknown>, plugins?: ConfigPlugin[]): ConfigImpl<T> {
    const config = new ConfigImpl<T>({ name: 'app', defaults: data, envPrefix: false, plugins });
    config.inMemory = true;
    // Same post-merge hooks as loadConfig() (interpolation, decryption,
    // validation, defaults), run synchronously since createConfig() is sync.
    config.commit(config.afterMergeSync(deepClone(data)), []);
    return config;
  }

  /**
   * Gets a value at the given path.
   *
   * @example
   * ```typescript
   * const port = config.get('port');
   * const dbHost = config.get('database.host');
   * const timeout = config.get('http.timeout', 5000);
   * ```
   */
  get<P extends ConfigPath<T>>(path: P): ConfigPathValue<T, P>;
  get<V = unknown>(path: string): V;
  get<V = unknown>(path: string, defaultValue: V): V;
  get(path: string, defaultValue?: unknown): unknown {
    let value: unknown = get(this.data, path, defaultValue);

    for (const plugin of this.pluginsWith('onGet')) {
      value = this.runHook(plugin, 'onGet', () => plugin.onGet!(path, value));
    }

    return value;
  }

  /**
   * Sets a value at the given path.
   *
   * @example
   * ```typescript
   * config.set('database.host', 'localhost');
   * ```
   */
  set(path: string, value: unknown): void {
    let processedValue = value;

    for (const plugin of this.pluginsWith('onSet')) {
      processedValue = this.runHook(plugin, 'onSet', () => plugin.onSet!(path, processedValue));
    }

    set(this.data, path, processedValue);
  }

  /**
   * Checks if a path exists in the configuration.
   */
  has(path: string): boolean {
    return has(this.data, path);
  }

  /**
   * Deletes a value at the given path.
   *
   * @returns True if a value was deleted
   */
  delete(path: string): boolean {
    return deletePath(this.data, path);
  }

  /**
   * Gets a deep copy of the entire configuration.
   */
  toObject(): T {
    return deepClone(this.data) as T;
  }

  /**
   * Returns a deep copy of the configuration, so `JSON.stringify(config)` serializes the values.
   */
  toJSON(): T {
    return this.toObject();
  }

  /**
   * Lists the files the configuration was loaded from, in merge order.
   */
  files(): string[] {
    return [...this.configFiles];
  }

  /**
   * Reloads the configuration from its sources.
   *
   * The current configuration is kept when reloading fails.
   *
   * @example
   * ```typescript
   * await config.reload();
   * ```
   */
  async reload(): Promise<void> {
    await this.serialize(() => this.reloadNow());
  }

  private async reloadNow(): Promise<void> {
    const oldData = deepClone(this.data);
    await this.load();
    this.emit('reload', { oldData, newData: deepClone(this.data) });
  }

  /**
   * Registers an event listener.
   *
   * @example
   * ```typescript
   * config.on('change', (event) => {
   *   console.log(`${event.path}: ${event.oldValue} -> ${event.newValue}`);
   * });
   * ```
   */
  on<E extends ConfigEvent>(event: E, handler: ConfigEventHandler<E>): void {
    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, new Set());
    }
    this.eventHandlers.get(event)!.add(handler as EventHandler);
  }

  /**
   * Removes an event listener.
   */
  off<E extends ConfigEvent>(event: E, handler: ConfigEventHandler<E>): void {
    const handlers = this.eventHandlers.get(event);
    if (handlers) {
      handlers.delete(handler as EventHandler);
      if (handlers.size === 0) {
        this.eventHandlers.delete(event);
      }
    }
  }

  /**
   * Starts watching the configuration files and reloads when they change.
   * Emits `change` for every changed path, or `error` when a reload fails.
   */
  watch(): void {
    if (this.isWatching) {
      return;
    }

    this.isWatching = true;
    this.syncWatchers();
    this.emit('watch:start', undefined);
  }

  /**
   * Stops watching configuration files.
   */
  unwatch(): void {
    if (!this.isWatching) {
      return;
    }

    this.isWatching = false;
    this.kernel.fs.close();
    this.watchedFiles.clear();
    this.emit('watch:stop', undefined);
  }

  /**
   * Registers and installs a plugin.
   *
   * Plugins with load hooks (`onBeforeLoad`, `onAfterParse`, `onAfterMerge`) take
   * effect on the next `reload()`; pass them in `LoadOptions.plugins` to apply them
   * to the initial load.
   */
  use(plugin: ConfigPlugin): void {
    this.kernel.plugins.use(plugin);
  }

  /**
   * Lists the installed plugins.
   */
  plugins(): string[] {
    return this.kernel.plugins.listInstalled();
  }

  async destroy(): Promise<void> {
    this.unwatch();
    // Reverse install order, so plugins are torn down before their dependencies.
    const errors: Error[] = [];
    for (const name of this.kernel.plugins.listInstalled().reverse()) {
      try {
        await this.kernel.plugins.unregisterAsync(name);
      } catch (error) {
        errors.push(toError(error));
      }
    }
    this.eventHandlers.clear();
    const firstError = errors[0];
    if (firstError) {
      throw firstError;
    }
  }

  /**
   * Gets the underlying kernel instance.
   */
  getKernel(): ConfigKernel {
    return this.kernel;
  }

  /**
   * Loads the configuration.
   *
   * Merge order (later wins): `defaults`, `<name>.config.*`, `<name>.config.<env>.*`,
   * `<name>.config.local.*`, explicit `paths`, then prefixed environment variables
   * (including those from `.env` files).
   */
  async load(): Promise<void> {
    if (this.inMemory) {
      const data = await this.afterMerge(deepClone(this.options.defaults ?? {}));
      this.commit(data, []);
      return;
    }

    let options = this.options;
    for (const plugin of this.pluginsWith('onBeforeLoad')) {
      const next = await this.runHookAsync(plugin, 'onBeforeLoad', () =>
        plugin.onBeforeLoad!({ ...options })
      );
      if (next !== undefined) {
        options = next;
      }
    }

    const cwd = options.cwd || process.cwd();
    const env = options.env || process.env.NODE_ENV || 'development';

    if (
      options.environments &&
      options.environments.length > 0 &&
      !options.environments.includes(env)
    ) {
      throw new ConfigError(
        `Unknown environment '${env}'. Expected one of: ${options.environments.join(', ')}`,
        'INVALID_ENVIRONMENT',
        { env, environments: options.environments }
      );
    }

    const explicitFiles = [...new Set(resolvePaths(options.paths ?? [], cwd))];
    const explicitSet = new Set(explicitFiles);
    const discovered = findConfigFiles(options.name, cwd, env).filter(
      (file) => !explicitSet.has(file)
    );
    const files = [...discovered, ...explicitFiles];

    // A discovered .env only adds environment variables; on its own it is not
    // a configuration file.
    const foundConfig =
      explicitFiles.length > 0 || discovered.some((file) => detectFormat(file) !== 'env');
    if (!foundConfig && !options.defaults) {
      throw new ConfigNotFoundError(`${cwd} (no ${options.name}.config.* files and no defaults)`);
    }

    const layers: Record<string, unknown>[] = options.defaults ? [deepClone(options.defaults)] : [];
    const dotenv: Record<string, string> = {};

    for (const file of files) {
      const { format, data } = await this.loadFile(file);
      if (format === 'env') {
        for (const [key, value] of Object.entries(data)) {
          dotenv[key] = typeof value === 'string' ? value : JSON.stringify(value);
        }
        continue;
      }
      layers.push(data);
    }

    let data = mergeConfigs(layers, options.mergeStrategy ?? this.kernel.context.mergeStrategies);

    const prefix =
      options.envPrefix === false ? '' : (options.envPrefix ?? defaultEnvPrefix(options.name));
    applyEnvOverrides(data, { ...dotenv, ...process.env }, prefix, options.envSeparator);

    data = await this.afterMerge(data);

    for (const field of options.required ?? []) {
      if (!has(data, field)) {
        throw new RequiredFieldError(field);
      }
    }

    this.kernel.context.env = env;
    this.commit(data, files);
    this.kernel.emit('config:loaded', { config: deepClone(data), files: [...files], env });

    if (this.isWatching) {
      this.syncWatchers();
    } else if (options.watch || this.kernel.context.watch) {
      this.watch();
    }
  }

  private commit(data: Record<string, unknown>, files: string[]): void {
    this.data = data;
    this.configFiles = files;
    this.kernel.context.config = data;
  }

  private afterMergeSync(input: Record<string, unknown>): Record<string, unknown> {
    let data = input;
    for (const plugin of this.pluginsWith('onAfterMerge')) {
      const result: unknown = this.runHook(plugin, 'onAfterMerge', () =>
        plugin.onAfterMerge!(data)
      );
      if (
        result instanceof Promise ||
        (typeof result === 'object' &&
          result !== null &&
          typeof (result as { then?: unknown }).then === 'function')
      ) {
        // Avoid an unhandled rejection from the hook we cannot wait for.
        void Promise.resolve(result).catch(() => undefined);
        throw new PluginError(
          `Plugin '${plugin.name}' has an asynchronous onAfterMerge hook; createConfig() is synchronous. ` +
            `Use loadConfig({ name, defaults, envPrefix: false, plugins }) instead.`,
          plugin.name
        );
      }
      if (result === undefined) {
        continue;
      }
      if (!isPlainObject(result)) {
        throw new PluginError(
          `Plugin '${plugin.name}' onAfterMerge must return an object`,
          plugin.name
        );
      }
      data = result;
    }
    return data;
  }

  private async afterMerge(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    let data = input;
    for (const plugin of this.pluginsWith('onAfterMerge')) {
      const result = await this.runHookAsync(plugin, 'onAfterMerge', () =>
        plugin.onAfterMerge!(data)
      );
      if (result === undefined) {
        continue;
      }
      if (!isPlainObject(result)) {
        throw new PluginError(
          `Plugin '${plugin.name}' onAfterMerge must return an object`,
          plugin.name
        );
      }
      data = result;
    }
    return data;
  }

  /**
   * Reads, parses and post-processes a single configuration file.
   */
  private async loadFile(file: string): Promise<{ format: string; data: Record<string, unknown> }> {
    const format = detectFormat(file);
    const parser = format === 'env' ? envParser : parserRegistry.detect(file);
    let parsed: unknown;

    if (!parser && (format === 'typescript' || format === 'javascript')) {
      parsed = await loadTypeScriptSource(file);
    } else if (!parser) {
      throw new ParseError('Unsupported configuration format', file);
    } else {
      const content = await this.kernel.fs.readFile(file);
      try {
        parsed = parser.parse(content, file);
      } catch (error) {
        if (error instanceof ConfigError) {
          throw error;
        }
        throw new ParseError(describe(error), file);
      }
    }

    for (const plugin of this.pluginsWith('onAfterParse')) {
      const current = parsed;
      const result = await this.runHookAsync(plugin, 'onAfterParse', () =>
        plugin.onAfterParse!(current, format)
      );
      if (result !== undefined) {
        parsed = result;
      }
    }

    if (parsed === null || parsed === undefined) {
      return { format, data: {} };
    }
    if (!isPlainObject(parsed)) {
      throw new ParseError('Configuration root must be an object', file);
    }
    return { format, data: parsed };
  }

  private pluginsWith(hook: PluginHook): ConfigPlugin[] {
    const plugins: ConfigPlugin[] = [];
    for (const name of this.kernel.plugins.listInstalled()) {
      const plugin = this.kernel.getPlugin(name);
      if (plugin && typeof plugin[hook] === 'function') {
        plugins.push(plugin);
      }
    }
    return plugins;
  }

  private wrapPluginError(plugin: ConfigPlugin, hook: PluginHook, error: unknown): Error {
    if (error instanceof Error) {
      notifyPluginError(plugin, error);
    }
    if (error instanceof ConfigError) {
      return error;
    }
    const wrapped = new PluginError(
      `Plugin '${plugin.name}' failed in ${hook}: ${describe(error)}`,
      plugin.name
    );
    (wrapped as Error & { cause?: unknown }).cause = error;
    return wrapped;
  }

  private runHook<R>(plugin: ConfigPlugin, hook: PluginHook, run: () => R): R {
    try {
      return run();
    } catch (error) {
      throw this.wrapPluginError(plugin, hook, error);
    }
  }

  private async runHookAsync<R>(
    plugin: ConfigPlugin,
    hook: PluginHook,
    run: () => R | Promise<R>
  ): Promise<R> {
    try {
      return await run();
    } catch (error) {
      throw this.wrapPluginError(plugin, hook, error);
    }
  }

  private watchOptions(): WatchOptions {
    return { ...this.kernel.context.watch, ...this.options.watchOptions };
  }

  /**
   * Watches every current configuration file, re-arming watchers when requested.
   */
  private syncWatchers(rearm: string[] = []): void {
    const current = new Set(this.configFiles);
    for (const file of this.watchedFiles) {
      if (!current.has(file)) {
        this.kernel.fs.unwatchFile(file);
        this.watchedFiles.delete(file);
      }
    }
    for (const file of this.configFiles) {
      if (!this.watchedFiles.has(file) || rearm.includes(file)) {
        this.kernel.fs.watchFile(
          file,
          (event) => void this.handleFileChange(event),
          this.watchOptions()
        );
        this.watchedFiles.add(file);
      }
    }
  }

  private serialize<R>(task: () => Promise<R>): Promise<R> {
    const run = this.pending.then(task, task);
    this.pending = run.catch(() => undefined);
    return run;
  }

  /**
   * Reloads after a file change and emits one `change` event per changed path.
   */
  private async handleFileChange(event: FileWatchEvent): Promise<void> {
    if (event.type === 'error') {
      this.emit('error', toError(event.metadata?.error ?? `Watching ${event.path} failed`));
      return;
    }

    await this.serialize(() => this.applyFileChange(event));
  }

  private async applyFileChange(event: FileWatchEvent): Promise<void> {
    try {
      const oldData = deepClone(this.data);
      await this.reloadNow();
      if (!this.isWatching) {
        return;
      }
      if (event.type === 'rename') {
        // Editors often replace files atomically; the old watcher no longer sees updates.
        this.syncWatchers([event.path]);
      }

      for (const path of diffPaths(oldData, this.data)) {
        const change: ConfigChangeEvent = {
          path,
          file: event.path,
          oldValue: get(oldData, path),
          newValue: deepClone(get(this.data, path)),
          timestamp: event.timestamp,
        };
        this.emit('change', change);
        for (const plugin of this.pluginsWith('onChange')) {
          try {
            await plugin.onChange!(change);
          } catch (error) {
            this.emit('error', this.wrapPluginError(plugin, 'onChange', error));
          }
        }
      }
    } catch (error) {
      this.emit('error', toError(error));
    }
  }

  /**
   * Emits an event. Handler failures are routed to `error` listeners, or reported
   * as a process warning when nobody listens.
   */
  private emit<E extends ConfigEvent>(event: E, payload: ConfigEventMap[E]): void {
    const data: unknown = payload;
    const handlers = this.eventHandlers.get(event);
    if (!handlers || handlers.size === 0) {
      if (event === 'error') {
        process.emitWarning(`Unhandled @oxog/config error: ${describe(data)}`);
      }
      return;
    }

    const report = (error: unknown): void => {
      if (event !== 'error' && this.eventHandlers.get('error')?.size) {
        this.emit('error', toError(error));
      } else {
        process.emitWarning(`@oxog/config '${event}' handler failed: ${describe(error)}`);
      }
    };

    for (const handler of [...handlers]) {
      try {
        const result = handler(data);
        if (result instanceof Promise) {
          result.catch(report);
        }
      } catch (error) {
        report(error);
      }
    }
  }
}

// Export factory function
export function createConfigInstance<T>(options: LoadOptions): ConfigImpl<T> {
  return new ConfigImpl<T>(options);
}
