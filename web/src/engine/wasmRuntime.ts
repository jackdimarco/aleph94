export interface EmscriptenFs {
  analyzePath(path: string): { readonly exists: boolean };
  mkdirTree(path: string): void;
  mount(type: unknown, opts: Record<string, unknown>, mountpoint: string): void;
  readdir?(path: string): string[];
  readFile?(path: string): Uint8Array;
  stat?(path: string): { readonly mode: number };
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
export const DEFAULT_MOUSE_SENSITIVITY = '8192';
const LEGACY_PREF_MIGRATION_KEY = 'aleph94:browser-pref-migrated-v9';
const BROWSER_PREF_MIGRATION_KEY = 'aleph94:browser-pref-migrated-v10';
const OGL_FLAG_FOG = 0x0008;
const OGL_FLAG_LIQ_SEETHRU = 0x0100;
const OGL_FLAG_BLUR = 0x1000;
const OGL_FLAG_MIMIC_SW = 0x4000;
const INPUTMOD_INTERCHANGE_RUN_WALK = 0x0001;
const INPUTMOD_DONT_AUTO_RECENTER = 0x0020;

function upgradeMouseSensitivity(content: string, legacy: boolean): string {
  return content.replace(/<input\b[^>]*>/g, (input) => {
    const horizontal = /\bsens_horizontal="(\d+)"/.exec(input)?.[1];
    const vertical = /\bsens_vertical="(\d+)"/.exec(input)?.[1];
    if (!horizontal || horizontal !== vertical) {
      return input;
    }
    const legacyDefault = legacy && ['16384', '3276', '13107'].includes(horizontal);
    if (horizontal !== '9830' && !legacyDefault) {
      return input;
    }
    return input.replace(
      /\b(sens_horizontal|sens_vertical)="\d+"/g,
      `$1="${DEFAULT_MOUSE_SENSITIVITY}"`,
    );
  });
}

function upgradePreferencesXml(content: string): string {
  let updated = content
    .replaceAll('scmode_accel="0"', 'scmode_accel="1"')
    .replaceAll('scmode_auto_resolution="true"', 'scmode_auto_resolution="false"')
    .replaceAll('scmode_translucent_map="false"', 'scmode_translucent_map="true"')
    .replaceAll('near_filter="0"', 'near_filter="1"')
    .replace(/\s*<disable_plugin\b[^>]*Plugins\/(?:Enhanced HUD|Transparent Liquids)"[^>]*\/>/g, '')
    .replace(/\bscmode_width="\d+"/g, 'scmode_width="1920"')
    .replace(/\bscmode_height="\d+"/g, 'scmode_height="1080"');

  updated = updated.replace(/ogl_flags="(\d+)"/g, (_match, rawValue: string) => {
    const flags = Number.parseInt(rawValue, 10);
    if (Number.isNaN(flags)) {
      return `ogl_flags="${rawValue}"`;
    }
    const nextFlags =
      (flags & ~OGL_FLAG_MIMIC_SW) | OGL_FLAG_FOG | OGL_FLAG_BLUR | OGL_FLAG_LIQ_SEETHRU;
    return `ogl_flags="${String(nextFlags)}"`;
  });

  updated = updated.replace(/anisotropy_level="0(?:\.0+)?"/g, 'anisotropy_level="8"');

  updated = updated.replace(
    /(<input\b[^>]*\bmodifiers=")(\d+)(")/g,
    (_match, prefix: string, rawValue: string, suffix: string) => {
      const modifiers = Number.parseInt(rawValue, 10);
      if (Number.isNaN(modifiers)) {
        return `${prefix}${rawValue}${suffix}`;
      }
      return `${prefix}${String(modifiers | INPUTMOD_DONT_AUTO_RECENTER | INPUTMOD_INTERCHANGE_RUN_WALK)}${suffix}`;
    },
  );

  return updated;
}

export function migrateLegacyBrowserPreferences(
  fs: EmscriptenFs,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined'
    ? localStorage
    : null,
): boolean {
  if (!fs.readdir || !fs.readFile) {
    return false;
  }
  let legacy: boolean;
  try {
    if (storage?.getItem(BROWSER_PREF_MIGRATION_KEY) === '1') {
      return false;
    }
    legacy = storage?.getItem(LEGACY_PREF_MIGRATION_KEY) !== '1';
  } catch {
    return false;
  }

  let migrated = false;
  const decoder = new TextDecoder('utf-8');
  const encoder = new TextEncoder();

  for (const entry of fs.readdir(ALEPH_HOME_DIR)) {
    if (!entry.includes('Preferences')) {
      continue;
    }
    const filePath = `${ALEPH_HOME_DIR}/${entry}`;
    try {
      const content = decoder.decode(fs.readFile(filePath));
      const prefs = legacy ? upgradePreferencesXml(content) : content;
      const updated = upgradeMouseSensitivity(prefs, legacy);
      if (updated === content) {
        continue;
      }
      fs.writeFile(filePath, encoder.encode(updated));
      migrated = true;
    } catch {
      continue;
    }
  }

  try {
    storage?.setItem(BROWSER_PREF_MIGRATION_KEY, '1');
  } catch {
    return migrated;
  }

  return migrated;
}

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

export function requestPersistentStorage(): void {
  if (typeof navigator === 'undefined') {
    return;
  }
  const storage = navigator.storage as
    | (StorageManager & { persist?: () => Promise<boolean> })
    | undefined;
  if (!storage || typeof storage.persist !== 'function') {
    return;
  }
  void storage.persist().catch(() => undefined);
}

const flushChains = new WeakMap<AlephOneModule, Promise<void>>();

export async function mountPersistentHome(module: AlephOneModule): Promise<void> {
  module.FS.mkdirTree(ALEPH_HOME_DIR);
  module.FS.mount(module.IDBFS, { autoPersist: true }, ALEPH_HOME_DIR);
  requestPersistentStorage();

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

export function flushPersistentHome(module: AlephOneModule): Promise<void> {
  const runSync = (): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      module.FS.syncfs(false, (err) => {
        if (err) {
          reject(toError(err, 'Failed to flush IndexedDB filesystem.'));
          return;
        }
        resolve();
      });
    });

  const previous = flushChains.get(module);
  const next = previous ? previous.then(runSync, runSync) : runSync();
  const cleanup = (): void => {
    if (flushChains.get(module) === tracked) {
      flushChains.delete(module);
    }
  };
  const tracked = next.then(cleanup, cleanup);
  flushChains.set(module, tracked);
  return next;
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

export const DEFAULT_WASM_BASE_URL = '/wasm';

export function resolveWasmAssetUrl(
  baseUrl: string | undefined,
  filename: string,
  version?: string,
): string {
  const trimmedBase = baseUrl?.trim();
  const cleanBase = (trimmedBase && trimmedBase.length > 0 ? trimmedBase : DEFAULT_WASM_BASE_URL)
    .replace(/\/+$/, '');
  const cleanFile = filename.replace(/^\/+/, '');
  const trimmedVersion = version?.trim();
  if (!trimmedVersion) {
    return `${cleanBase}/${cleanFile}`;
  }
  return `${cleanBase}/${cleanFile}?v=${encodeURIComponent(trimmedVersion)}`;
}

export async function loadAlephOneModule(
  canvas: HTMLCanvasElement,
  options?: {
    readonly baseUrl?: string;
    readonly version?: string;
    readonly audioContext?: AudioContext | null;
    readonly onLog?: (line: string) => void;
    readonly onErrorLog?: (line: string) => void;
  },
): Promise<AlephOneModule> {
  const baseUrl = options?.baseUrl ?? import.meta.env.VITE_WASM_BASE_URL;
  const version = options?.version ?? import.meta.env.VITE_WASM_VERSION;
  const factory = await loadFactoryScript(resolveWasmAssetUrl(baseUrl, 'alephone.js', version));

  const config: AlephOneModuleConfig = {
    canvas,
    locateFile: (file: string) => resolveWasmAssetUrl(baseUrl, file, version),
    ...(options?.audioContext ? { SDL2: { audioContext: options.audioContext } } : {}),
    ...(options?.onLog ? { print: options.onLog } : {}),
    ...(options?.onErrorLog ? { printErr: options.onErrorLog } : {}),
  };

  const module = await factory(config);
  await mountPersistentHome(module);
  if (migrateLegacyBrowserPreferences(module.FS)) {
    await flushPersistentHome(module).catch(() => undefined);
  }
  return module;
}
