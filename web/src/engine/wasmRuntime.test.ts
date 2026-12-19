import { describe, expect, it, vi } from 'vitest';
import {
  ALEPH_DEFAULT_THEME_XML,
  ALEPH_HOME_DIR,
  flushPersistentHome,
  hasEmbeddedDefaultTheme,
  mountPersistentHome,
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
  it('mounts IDBFS on the Aleph One home directory and populates from IndexedDB', async () => {
    const { module, mkdirTree, mount, syncfs } = createFakeHarness();

    await mountPersistentHome(module);

    expect(mkdirTree).toHaveBeenCalledWith(ALEPH_HOME_DIR);
    expect(mount).toHaveBeenCalledWith(module.IDBFS, {}, ALEPH_HOME_DIR);
    expect(syncfs).toHaveBeenCalledWith(true, expect.any(Function));
  });

  it('flushes virtual filesystem writes back to IndexedDB', async () => {
    const { module, syncfs } = createFakeHarness();

    await flushPersistentHome(module);

    expect(syncfs).toHaveBeenCalledWith(false, expect.any(Function));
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
});
