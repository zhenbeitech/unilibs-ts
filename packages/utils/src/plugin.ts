export interface PluginMetadata {
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  icon?: string;
  homepage?: string;
  minAppVersion?: string;
  maxAppVersion?: string;
  dependencies?: Array<string>;
  keywords?: Array<string>;
  category?: string;
  enabled?: boolean;
}

// enum → const 对象 + 字面量联合：erasableSyntaxOnly 消费方不允许 enum，
// 字符串枚举语义等价（PluginStatus.ACTIVE 等成员访问与类型收窄均不变）
export const PluginStatus = {
  UNLOADED: 'unloaded',
  LOADING: 'loading',
  LOADED: 'loaded',
  ACTIVATING: 'activating',
  ACTIVE: 'active',
  DEACTIVATING: 'deactivating',
  INACTIVE: 'inactive',
  ERROR: 'error',
} as const;
export type PluginStatus = (typeof PluginStatus)[keyof typeof PluginStatus];

export interface PluginLogger {
  debug: (message: string, data?: unknown) => void;
  info: (message: string, data?: unknown) => void;
  warn: (message: string, data?: unknown) => void;
  error: (message: string, error?: unknown) => void;
}

export interface StorageAdapter {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  keys: () => Array<string>;
}

export interface PluginContext {
  metadata: PluginMetadata;
  status: PluginStatus;
  config: Record<string, any>;
  state: Map<string, any>;
  eventBus: EventBus;
  registerCommand: (id: string, handler: CommandHandler) => void;
  executeCommand: (id: string, ...args: Array<any>) => Promise<any>;
  unregisterCommand: (id: string) => void;
  storage: PluginStorage;
  logger: {
    info: (message: string, data?: any) => void;
    warn: (message: string, data?: any) => void;
    error: (message: string, error?: Error) => void;
  };
}

export interface PluginLifecycle {
  onLoad?: (context: PluginContext) => void | Promise<void>;
  onActivate?: (context: PluginContext) => void | Promise<void>;
  onDeactivate?: (context: PluginContext) => void | Promise<void>;
  onUnload?: (context: PluginContext) => void | Promise<void>;
  onConfigChange?: (context: PluginContext, newConfig: Record<string, any>) => void | Promise<void>;
}

export interface Plugin extends PluginLifecycle, PluginMetadata {
  setup?: (context: PluginContext) => void | Promise<void>;
}

export type CommandHandler = (...args: Array<any>) => any | Promise<any>;

export interface Command {
  id: string;
  title: string;
  description?: string;
  handler: CommandHandler;
  pluginId: string;
}

export interface EventBus {
  on: (event: string, handler: (...args: Array<any>) => void) => void;
  once: (event: string, handler: (...args: Array<any>) => void) => void;
  off: (event: string, handler?: (...args: Array<any>) => void) => void;
  emit: (event: string, ...args: Array<any>) => void;
  clear: () => void;
}

export interface PluginStorage {
  get: <T = any>(key: string) => T | undefined;
  set: (key: string, value: any) => void;
  delete: (key: string) => void;
  clear: () => void;
  keys: () => Array<string>;
  has: (key: string) => boolean;
}

export interface PluginManagerOptions {
  storagePrefix?: string;
  enableCache?: boolean;
  loadTimeout?: number;
  logger?: Partial<PluginLogger>;
  storage?: StorageAdapter;
}

interface ResolvedPluginManagerOptions {
  storagePrefix: string;
  enableCache: boolean;
  loadTimeout: number;
  logger: PluginLogger;
  storage: StorageAdapter;
}

export interface PluginInfo {
  metadata: PluginMetadata;
  status: PluginStatus;
  instance?: Plugin;
  error?: Error;
  loadTime?: number;
  activeTime?: number;
}

const noop = () => {};

const DEFAULT_OPTIONS = {
  storagePrefix: 'plugin:',
  enableCache: true,
  loadTimeout: 30000,
} as const;

export function createNoopPluginLogger(): PluginLogger {
  return {
    debug: noop,
    info: noop,
    warn: noop,
    error: noop,
  };
}

export function createMemoryStorageAdapter(initialEntries?: Record<string, string>): StorageAdapter {
  const storage = new Map(Object.entries(initialEntries ?? {}));

  return {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
    keys: () => Array.from(storage.keys()),
  };
}

function resolveLogger(logger?: Partial<PluginLogger>): PluginLogger {
  const fallback = createNoopPluginLogger();

  return {
    debug: logger?.debug ?? fallback.debug,
    info: logger?.info ?? fallback.info,
    warn: logger?.warn ?? fallback.warn,
    error: logger?.error ?? fallback.error,
  };
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

export class PluginManager {
  private plugins: Map<string, PluginInfo> = new Map();
  private commands: Map<string, Command> = new Map();
  private eventListeners: Map<string, Set<(...args: Array<any>) => void>> = new Map();
  private options: ResolvedPluginManagerOptions;
  private globalEventBus: EventBus;

  constructor(options: PluginManagerOptions = {}) {
    this.options = {
      storagePrefix: options.storagePrefix ?? DEFAULT_OPTIONS.storagePrefix,
      enableCache: options.enableCache ?? DEFAULT_OPTIONS.enableCache,
      loadTimeout: options.loadTimeout ?? DEFAULT_OPTIONS.loadTimeout,
      logger: resolveLogger(options.logger),
      storage: options.storage ?? createMemoryStorageAdapter(),
    };
    this.globalEventBus = this.createEventBus();
  }

  register(plugin: Plugin): void {
    const { id } = plugin;

    if (this.plugins.has(id)) {
      throw new Error(`Plugin "${id}" is already registered`);
    }

    this.plugins.set(id, {
      metadata: plugin,
      status: PluginStatus.UNLOADED,
    });
    this.options.logger.info(`Plugin registered: ${id} v${plugin.version}`);
  }

  async unregister(id: string): Promise<void> {
    const info = this.plugins.get(id);

    if (!info) {
      throw new Error(`Plugin "${id}" is not registered`);
    }

    if (info.status === PluginStatus.ACTIVE) {
      await this.deactivate(id);
    }

    if (info.instance && info.status !== PluginStatus.UNLOADED) {
      const context = this.createContext(info);
      await this.safeCall(id, 'onUnload', () => info.instance!.onUnload?.(context));
    }

    this.commands.forEach((command, commandId) => {
      if (command.pluginId === id) {
        this.commands.delete(commandId);
      }
    });

    this.plugins.delete(id);
    this.options.logger.info(`Plugin unregistered: ${id}`);
  }

  async load(id: string): Promise<void> {
    const info = this.plugins.get(id);

    if (!info) {
      throw new Error(`Plugin "${id}" is not registered`);
    }

    if (info.status !== PluginStatus.UNLOADED) {
      this.options.logger.warn(`Plugin "${id}" is already loaded`);
      return;
    }

    info.status = PluginStatus.LOADING;
    const startTime = Date.now();

    try {
      await Promise.race([
        this.doLoad(info),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Plugin "${id}" load timeout`)), this.options.loadTimeout),
        ),
      ]);

      info.loadTime = Date.now() - startTime;
      info.status = PluginStatus.LOADED;
      this.options.logger.info(`Plugin loaded: ${id} (${info.loadTime}ms)`);
    } catch (error) {
      info.status = PluginStatus.ERROR;
      info.error = toError(error);
      this.options.logger.error(`Plugin load failed: ${id}`, info.error);
      throw info.error;
    }
  }

  async activate(id: string): Promise<void> {
    const info = this.plugins.get(id);

    if (!info) {
      throw new Error(`Plugin "${id}" is not registered`);
    }

    if (info.status === PluginStatus.ACTIVE) {
      this.options.logger.warn(`Plugin "${id}" is already active`);
      return;
    }

    if (info.status === PluginStatus.UNLOADED) {
      await this.load(id);
    }

    info.status = PluginStatus.ACTIVATING;
    const startTime = Date.now();

    try {
      const context = this.createContext(info);
      await this.safeCall(id, 'onActivate', () => info.instance!.onActivate?.(context));

      info.activeTime = Date.now() - startTime;
      info.status = PluginStatus.ACTIVE;
      this.globalEventBus.emit('plugin:activated', { id });
      this.options.logger.info(`Plugin activated: ${id} (${info.activeTime}ms)`);
    } catch (error) {
      info.status = PluginStatus.ERROR;
      info.error = toError(error);
      this.options.logger.error(`Plugin activation failed: ${id}`, info.error);
      throw info.error;
    }
  }

  async deactivate(id: string): Promise<void> {
    const info = this.plugins.get(id);

    if (!info) {
      throw new Error(`Plugin "${id}" is not registered`);
    }

    if (info.status !== PluginStatus.ACTIVE) {
      this.options.logger.warn(`Plugin "${id}" is not active`);
      return;
    }

    info.status = PluginStatus.DEACTIVATING;

    try {
      const context = this.createContext(info);
      await this.safeCall(id, 'onDeactivate', () => info.instance!.onDeactivate?.(context));

      info.status = PluginStatus.INACTIVE;
      this.globalEventBus.emit('plugin:deactivated', { id });
      this.options.logger.info(`Plugin deactivated: ${id}`);
    } catch (error) {
      info.status = PluginStatus.ERROR;
      info.error = toError(error);
      this.options.logger.error(`Plugin deactivation failed: ${id}`, info.error);
      throw info.error;
    }
  }

  getPlugin(id: string): PluginInfo | undefined {
    return this.plugins.get(id);
  }

  getAllPlugins(): Array<PluginInfo> {
    return Array.from(this.plugins.values());
  }

  getActivePlugins(): Array<PluginInfo> {
    return this.getAllPlugins().filter((plugin) => plugin.status === PluginStatus.ACTIVE);
  }

  registerCommand(id: string, pluginId: string, handler: CommandHandler): void {
    if (this.commands.has(id)) {
      throw new Error(`Command "${id}" is already registered`);
    }

    this.commands.set(id, {
      id,
      title: id,
      handler,
      pluginId,
    });
    this.options.logger.debug(`Command registered: ${id} (by ${pluginId})`);
  }

  async executeCommand(id: string, ...args: Array<any>): Promise<any> {
    const command = this.commands.get(id);

    if (!command) {
      throw new Error(`Command "${id}" not found`);
    }

    const pluginInfo = this.plugins.get(command.pluginId);
    if (!pluginInfo || pluginInfo.status !== PluginStatus.ACTIVE) {
      throw new Error(`Plugin "${command.pluginId}" is not active`);
    }

    try {
      return await command.handler(...args);
    } catch (error) {
      this.options.logger.error(`Command execution failed: ${id}`, error);
      throw error;
    }
  }

  unregisterCommand(id: string): void {
    if (!this.commands.delete(id)) {
      this.options.logger.warn(`Command "${id}" not found`);
    }
  }

  on(event: string, handler: (...args: Array<any>) => void): void {
    this.globalEventBus.on(event, handler);
  }

  once(event: string, handler: (...args: Array<any>) => void): void {
    this.globalEventBus.once(event, handler);
  }

  off(event: string, handler?: (...args: Array<any>) => void): void {
    this.globalEventBus.off(event, handler);
  }

  emit(event: string, ...args: Array<any>): void {
    this.globalEventBus.emit(event, ...args);
  }

  async dispose(): Promise<void> {
    await Promise.all(this.getActivePlugins().map((plugin) => this.deactivate(plugin.metadata.id)));
    this.globalEventBus.clear();
    this.commands.clear();
    this.plugins.clear();
    this.options.logger.info('Plugin manager disposed');
  }

  private async doLoad(info: PluginInfo): Promise<void> {
    const context = this.createContext(info);

    await this.safeCall(info.metadata.id, 'setup', () => (info.metadata as any).setup?.(context));
    await this.safeCall(info.metadata.id, 'onLoad', () => (info.metadata as any).onLoad?.(context));

    info.instance = info.metadata as Plugin;
  }

  private createContext(info: PluginInfo): PluginContext {
    return {
      metadata: info.metadata,
      status: info.status,
      config: {},
      state: new Map(),
      eventBus: this.createEventBus(),
      storage: this.createStorage(info.metadata.id),
      registerCommand: (id, handler) => this.registerCommand(id, info.metadata.id, handler),
      executeCommand: (id, ...args) => this.executeCommand(id, ...args),
      unregisterCommand: (id) => this.unregisterCommand(id),
      logger: {
        info: (message, data) => this.options.logger.info(`[${info.metadata.id}] ${message}`, data),
        warn: (message, data) => this.options.logger.warn(`[${info.metadata.id}] ${message}`, data),
        error: (message, error) => this.options.logger.error(`[${info.metadata.id}] ${message}`, error),
      },
    };
  }

  private createEventBus(): EventBus {
    return {
      on: (event, handler) => {
        if (!this.eventListeners.has(event)) {
          this.eventListeners.set(event, new Set());
        }
        this.eventListeners.get(event)!.add(handler);
      },
      once: (event, handler) => {
        const wrapper = (...args: Array<any>) => {
          handler(...args);
          this.off(event, wrapper);
        };
        this.on(event, wrapper);
      },
      off: (event, handler) => {
        const listeners = this.eventListeners.get(event);
        if (!listeners) {
          return;
        }

        if (handler) {
          listeners.delete(handler);
          return;
        }

        listeners.clear();
      },
      emit: (event, ...args) => {
        const listeners = this.eventListeners.get(event);
        if (!listeners) {
          return;
        }

        listeners.forEach((handler) => {
          try {
            handler(...args);
          } catch (error) {
            this.options.logger.error(`Event handler error: ${event}`, error);
          }
        });
      },
      clear: () => {
        this.eventListeners.clear();
      },
    };
  }

  private createStorage(pluginId: string): PluginStorage {
    const prefix = `${this.options.storagePrefix}${pluginId}:`;
    const storage = this.options.storage;

    return {
      get: <T = any>(key: string) => {
        const value = storage.getItem(prefix + key);
        return value ? (JSON.parse(value) as T) : undefined;
      },
      set: (key: string, value: any) => {
        storage.setItem(prefix + key, JSON.stringify(value));
      },
      delete: (key: string) => {
        storage.removeItem(prefix + key);
      },
      clear: () => {
        for (const key of storage.keys().filter((storageKey) => storageKey.startsWith(prefix))) {
          storage.removeItem(key);
        }
      },
      keys: () => storage.keys().filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length)),
      has: (key: string) => storage.getItem(prefix + key) !== null,
    };
  }

  private async safeCall(pluginId: string, method: string, fn: () => void | Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (error) {
      this.options.logger.error(`Plugin ${pluginId}.${method} error:`, error);
      throw error;
    }
  }
}

export const pluginManager = new PluginManager();

export function createPluginManager(options?: PluginManagerOptions): PluginManager {
  return new PluginManager(options);
}

export default pluginManager;
