export interface EmscriptenFs {
  analyzePath(path: string): { readonly exists: boolean };
  mkdirTree(path: string): void;
  mount(type: unknown, opts: Record<string, unknown>, mountpoint: string): void;
  syncfs(populate: boolean, callback: (err: unknown) => void): void;
  writeFile(path: string, data: Uint8Array): void;
}

export interface AlephOneModule {
  readonly FS: EmscriptenFs;
  readonly IDBFS: unknown;
  readonly SDL2?: {
    readonly audioContext?: AudioContext;
  };
  callMain(args?: string[]): number;
  _aleph94_wants_pointer_lock?: () => number;
  _aleph94_set_pointer_locked?: (locked: number) => void;
  _aleph94_request_pause_prompt?: () => void;
}

export interface AlephOneModuleConfig {
  readonly canvas: HTMLCanvasElement;
  readonly locateFile: (path: string) => string;
  readonly SDL2?: {
    readonly audioContext: AudioContext;
  };
  readonly print?: (line: string) => void;
  readonly printErr?: (line: string) => void;
}

export type AlephOneModuleFactory = (
  config: AlephOneModuleConfig,
) => Promise<AlephOneModule>;

export const ALEPH_HOME_DIR = '/home/web_user/.alephone';
export const ALEPH_DEFAULT_THEME_XML =
  '/usr/local/share/AlephOne/Plugins/Default_Theme/Plugin.xml';

function toError(err: unknown, fallback: string): Error {
  if (err instanceof Error) {
    return err;
  }
  if (typeof err === 'string' && err.length > 0) {
    return new Error(err);
  }
  return new Error(fallback);
}

export function createUnlockedAudioContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') {
    return null;
  }
  try {
    const context = new AudioContext();
    if (context.state === 'suspended') {
      void context.resume().catch(() => undefined);
    }
    return context;
  } catch {
    return null;
  }
}

export function resumeAudioContext(
  context: Pick<AudioContext, 'state' | 'resume'> | null | undefined,
): void {
  if (!context || context.state === 'running') {
    return;
  }
  void context.resume().catch(() => undefined);
}

export async function mountPersistentHome(module: AlephOneModule): Promise<void> {
  module.FS.mkdirTree(ALEPH_HOME_DIR);
  module.FS.mount(module.IDBFS, {}, ALEPH_HOME_DIR);

  await new Promise<void>((resolve, reject) => {
    module.FS.syncfs(true, (err) => {
      if (err) {
        reject(toError(err, 'Failed to populate IndexedDB filesystem.'));
        return;
      }
      resolve();
    });
  });
}

export async function flushPersistentHome(module: AlephOneModule): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    module.FS.syncfs(false, (err) => {
      if (err) {
        reject(toError(err, 'Failed to flush IndexedDB filesystem.'));
        return;
      }
      resolve();
    });
  });
}

export function hasEmbeddedDefaultTheme(module: AlephOneModule): boolean {
  return module.FS.analyzePath(ALEPH_DEFAULT_THEME_XML).exists;
}

declare global {
  interface Window {
    createAlephOneModule?: AlephOneModuleFactory;
  }
}

let pendingFactoryScript: Promise<AlephOneModuleFactory> | null = null;

function loadFactoryScript(scriptUrl: string): Promise<AlephOneModuleFactory> {
  if (typeof window.createAlephOneModule === 'function') {
    return Promise.resolve(window.createAlephOneModule);
  }
  if (pendingFactoryScript) {
    return pendingFactoryScript;
  }

  pendingFactoryScript = new Promise<AlephOneModuleFactory>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;

    script.onload = () => {
      const factory = window.createAlephOneModule;
      if (typeof factory !== 'function') {
        pendingFactoryScript = null;
        reject(new Error('Loaded alephone.js without createAlephOneModule factory.'));
        return;
      }
      resolve(factory);
    };

    script.onerror = () => {
      pendingFactoryScript = null;
      reject(new Error(`Failed to load ${scriptUrl}.`));
    };

    document.head.append(script);
  });

  return pendingFactoryScript;
}

export async function loadAlephOneModule(
  canvas: HTMLCanvasElement,
  options?: {
    readonly baseUrl?: string;
    readonly audioContext?: AudioContext | null;
    readonly onLog?: (line: string) => void;
    readonly onErrorLog?: (line: string) => void;
  },
): Promise<AlephOneModule> {
  const baseUrl = (options?.baseUrl ?? '/wasm').replace(/\/+$/, '');
  const factory = await loadFactoryScript(`${baseUrl}/alephone.js`);

  const config: AlephOneModuleConfig = {
    canvas,
    locateFile: (file: string) => `${baseUrl}/${file}`,
    ...(options?.audioContext ? { SDL2: { audioContext: options.audioContext } } : {}),
    ...(options?.onLog ? { print: options.onLog } : {}),
    ...(options?.onErrorLog ? { printErr: options.onErrorLog } : {}),
  };

  const module = await factory(config);
  await mountPersistentHome(module);
  return module;
}
