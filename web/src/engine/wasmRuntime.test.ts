import { describe, expect, it, vi } from 'vitest';
import {
  ALEPH_DEFAULT_THEME_XML,
  ALEPH_HOME_DIR,
  flushPersistentHome,
  hasEmbeddedDefaultTheme,
  migrateLegacyBrowserPreferences,
  mountPersistentHome,
  resolveWasmAssetUrl,
  resumeAudioContext,
  type AlephOneModule,
  type EmscriptenFs,
} from './wasmRuntime';

interface FakeHarness {
  readonly module: AlephOneModule;
  readonly mkdirTree: ReturnType<typeof vi.fn>;
  readonly mount: ReturnType<typeof vi.fn>;
  readonly syncfs: ReturnType<typeof vi.fn>;
}

function createFakeHarness(overrides?: Partial<EmscriptenFs>): FakeHarness {
  const mkdirTree = vi.fn();
  const mount = vi.fn();
  const syncfs = vi.fn((_populate: boolean, callback: (err: unknown) => void) => {
    callback(null);
  });

  const fs: EmscriptenFs = {
    analyzePath: vi.fn((path: string) => ({
      exists: path === ALEPH_DEFAULT_THEME_XML,
    })),
    mkdirTree,
    mount,
    syncfs,
    writeFile: vi.fn(),
    ...overrides,
  };

  return {
    module: {
      FS: fs,
      IDBFS: { name: 'IDBFS' },
      callMain: vi.fn(() => 0),
    },
    mkdirTree,
    mount,
    syncfs,
  };
}

describe('wasmRuntime persistence and theme checks', () => {
  it('mounts IDBFS with autoPersist on the Aleph One home directory and populates from IndexedDB', async () => {
    const { module, mkdirTree, mount, syncfs } = createFakeHarness();

    await mountPersistentHome(module);

    expect(mkdirTree).toHaveBeenCalledWith(ALEPH_HOME_DIR);
    expect(mount).toHaveBeenCalledWith(
      module.IDBFS,
      { autoPersist: true },
      ALEPH_HOME_DIR,
    );
    expect(syncfs).toHaveBeenCalledWith(true, expect.any(Function));
  });

  it('flushes virtual filesystem writes back to IndexedDB and serializes concurrent flushes', async () => {
    const callbacks: Array<(err: unknown) => void> = [];
    const customSyncfs = vi.fn(
      (_populate: boolean, callback: (err: unknown) => void) => {
        callbacks.push(callback);
      },
    );
    const { module } = createFakeHarness({
      syncfs: customSyncfs,
    });

    const first = flushPersistentHome(module);
    const second = flushPersistentHome(module);

    expect(customSyncfs).toHaveBeenCalledTimes(1);
    expect(customSyncfs).toHaveBeenCalledWith(false, expect.any(Function));

    callbacks[0]?.(null);
    await first;
    await Promise.resolve();
    await Promise.resolve();
    expect(customSyncfs).toHaveBeenCalledTimes(2);

    callbacks[1]?.(null);
    await second;
  });

  it('propagates syncfs errors cleanly', async () => {
    const { module } = createFakeHarness({
      syncfs: vi.fn((_populate: boolean, callback: (err: unknown) => void) => {
        callback(new Error('Quota exceeded'));
      }),
    });

    await expect(mountPersistentHome(module)).rejects.toThrow('Quota exceeded');
  });

  it('detects the embedded default UI theme plugin', () => {
    const withTheme = createFakeHarness();
    expect(hasEmbeddedDefaultTheme(withTheme.module)).toBe(true);

    const withoutTheme = createFakeHarness({
      analyzePath: vi.fn(() => ({ exists: false })),
    });
    expect(hasEmbeddedDefaultTheme(withoutTheme.module)).toBe(false);
  });

  it('resumes suspended audio contexts without touching already running ones', () => {
    const resumeSuspended = vi.fn(() => Promise.resolve());
    resumeAudioContext({ state: 'suspended', resume: resumeSuspended });
    expect(resumeSuspended).toHaveBeenCalledTimes(1);

    const resumeRunning = vi.fn(() => Promise.resolve());
    resumeAudioContext({ state: 'running', resume: resumeRunning });
    expect(resumeRunning).not.toHaveBeenCalled();
  });

  it('migrates legacy browser preferences to modern WebGL2 and input defaults once', () => {
    const legacyXml = [
      '<mara_prefs>',
      '  <graphics scmode_height="600" scmode_auto_resolution="true" scmode_width="800" scmode_translucent_map="false" scmode_accel="0" ogl_flags="19073" anisotropy_level="0">',
      '    <texture index="0" near_filter="0"/>',
      '  </graphics>',
      '  <input device="0" modifiers="16" sens_horizontal="16384" sens_vertical="16384"/>',
      '  <environment>',
      '    <disable_plugin path="/scenarios/classic-marathon/Plugins/Enhanced HUD"/>',
      '    <disable_plugin path="$default$/Plugins/Transparent Liquids"/>',
      '  </environment>',
      '</mara_prefs>',
    ].join('\n');
    const files = new Map<string, Uint8Array>([
      [`${ALEPH_HOME_DIR}/Marathon Preferences`, new TextEncoder().encode(legacyXml)],
      [`${ALEPH_HOME_DIR}/saved-game.sga`, new Uint8Array([1, 2, 3])],
    ]);
    const storageData = new Map<string, string>();
    const storage = {
      getItem: (key: string) => storageData.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storageData.set(key, value);
      },
    };
    const { module } = createFakeHarness({
      readdir: vi.fn(() => ['.', '..', 'Marathon Preferences', 'saved-game.sga']),
      readFile: vi.fn((path: string) => {
        const data = files.get(path);
        if (!data) {
          throw new Error(`Missing ${path}`);
        }
        return data;
      }),
      writeFile: vi.fn((path: string, data: Uint8Array) => {
        files.set(path, data);
      }),
    });

    expect(migrateLegacyBrowserPreferences(module.FS, storage)).toBe(true);
    const migrated = new TextDecoder().decode(
      files.get(`${ALEPH_HOME_DIR}/Marathon Preferences`),
    );
    expect(migrated).toContain('scmode_width="1920"');
    expect(migrated).toContain('scmode_height="1080"');
    expect(migrated).toContain('scmode_auto_resolution="false"');
    expect(migrated).toContain('scmode_translucent_map="true"');
    expect(migrated).toContain('scmode_accel="1"');
    expect(migrated).toContain('near_filter="1"');
    expect(migrated).toContain('anisotropy_level="8"');
    expect(migrated).toContain('modifiers="49"');
    expect(migrated).toContain('sens_horizontal="8192"');
    expect(migrated).toContain('sens_vertical="8192"');
    expect(migrated).not.toContain('Enhanced HUD');
    expect(migrated).not.toContain('Transparent Liquids');
    const oglFlagsMatch = /ogl_flags="(\d+)"/.exec(migrated);
    expect(oglFlagsMatch).not.toBeNull();
    const migratedFlags = Number.parseInt(oglFlagsMatch?.[1] ?? '0', 10);
    expect(migratedFlags & 0x4000).toBe(0);
    expect(migratedFlags & 0x1000).toBe(0x1000);
    expect(migratedFlags & 0x0100).toBe(0x0100);
    expect(migratedFlags & 0x0008).toBe(0x0008);

    files.set(`${ALEPH_HOME_DIR}/Marathon Preferences`, new TextEncoder().encode(legacyXml));
    expect(migrateLegacyBrowserPreferences(module.FS, storage)).toBe(false);
    expect(new TextDecoder().decode(files.get(`${ALEPH_HOME_DIR}/Marathon Preferences`))).toContain(
      'scmode_accel="0"',
    );
  });

  it.each([
    [9830, 9830, 8192, 8192],
    [9830, 6000, 9830, 6000],
    [5000, 9830, 5000, 9830],
    [16384, 16384, 16384, 16384],
  ])('upgrades only the previous default pair (%i, %i) after v9', (x, y, nextX, nextY) => {
    const prefs = (h: number, v: number): string =>
      `<mara_prefs><graphics scmode_width="800"/><input sens_vertical="${String(v)}" modifiers="16" sens_horizontal="${String(h)}"/></mara_prefs>`;
    const original = new TextEncoder().encode(prefs(x, y));
    let data: Uint8Array = original;
    const { module } = createFakeHarness({
      readdir: () => ['Marathon Preferences'],
      readFile: () => data,
      writeFile: (_, bytes) => {
        data = bytes;
      },
    });
    const keys = new Set(['aleph94:browser-pref-migrated-v9']);
    const storage = {
      getItem: (key: string) => (keys.has(key) ? '1' : null),
      setItem: (key: string) => keys.add(key),
    };

    expect(migrateLegacyBrowserPreferences(module.FS, storage)).toBe(x !== nextX);
    expect(new TextDecoder().decode(data)).toBe(prefs(nextX, nextY));
    data = original;
    expect(migrateLegacyBrowserPreferences(module.FS, storage)).toBe(false);
    expect(data).toBe(original);
  });

  it('resolves local, CDN, and versioned WASM asset URLs cleanly', () => {
    expect(resolveWasmAssetUrl(undefined, 'alephone.wasm')).toBe('/wasm/alephone.wasm');
    expect(resolveWasmAssetUrl('https://marathon94-assets.jdimarco.com/wasm/', 'alephone.wasm')).toBe(
      'https://marathon94-assets.jdimarco.com/wasm/alephone.wasm',
    );
    expect(
      resolveWasmAssetUrl('https://marathon94-assets.jdimarco.com/wasm/', 'alephone.wasm', '2026.12.21'),
    ).toBe('https://marathon94-assets.jdimarco.com/wasm/alephone.wasm?v=2026.12.21');
  });
});
