import { strToU8, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import {
  ALEPH_HOME_DIR,
  type AlephOneModule,
  type EmscriptenFs,
} from '../engine/wasmRuntime';
import {
  buildSaveBackupFilename,
  exportSavesArchive,
  importSavesArchive,
  packSaveFilesToZip,
  unpackSaveBackupZip,
} from './saveBackup';

function createMemoryModule(
  initialFiles: Record<string, Uint8Array>,
): {
  readonly module: AlephOneModule;
  readonly files: Map<string, Uint8Array>;
  readonly dirs: Set<string>;
  readonly syncfs: ReturnType<typeof vi.fn>;
} {
  const files = new Map<string, Uint8Array>();
  const dirs = new Set<string>([ALEPH_HOME_DIR]);

  const addDirTree = (dirPath: string): void => {
    const parts = dirPath.split('/').filter(Boolean);
    let current = '';
    for (const part of parts) {
      current = `${current}/${part}`;
      dirs.add(current);
    }
  };

  for (const [path, data] of Object.entries(initialFiles)) {
    const lastSlash = path.lastIndexOf('/');
    if (lastSlash > 0) {
      addDirTree(path.slice(0, lastSlash));
    }
    files.set(path, data);
  }

  const syncfs = vi.fn((_populate: boolean, cb: (err: unknown) => void) => {
    cb(null);
  });

  const fs: EmscriptenFs = {
    analyzePath: (path: string) => ({
      exists: dirs.has(path) || files.has(path),
    }),
    mkdirTree: (dirPath: string) => {
      addDirTree(dirPath);
    },
    mount: vi.fn(),
    readdir: (dirPath: string) => {
      const prefix = `${dirPath}/`;
      const children = new Set<string>(['.', '..']);
      for (const candidate of [...dirs, ...files.keys()]) {
        if (!candidate.startsWith(prefix)) {
          continue;
        }
        const rest = candidate.slice(prefix.length);
        const firstSlash = rest.indexOf('/');
        children.add(firstSlash === -1 ? rest : rest.slice(0, firstSlash));
      }
      return Array.from(children);
    },
    readFile: (path: string) => {
      const data = files.get(path);
      if (!data) {
        throw new Error(`Missing file: ${path}`);
      }
      return data;
    },
    stat: (path: string) => ({
      mode: dirs.has(path) ? 0o040777 : 0o100666,
    }),
    syncfs,
    writeFile: (path: string, data: Uint8Array) => {
      files.set(path, new Uint8Array(data));
    },
  };

  return {
    module: {
      FS: fs,
      IDBFS: { name: 'IDBFS' },
      callMain: vi.fn(() => 0),
    },
    files,
    dirs,
    syncfs,
  };
}

describe('saveBackup archive round-trip and validation', () => {
  it('formats backup filenames with local YYYY-MM-DD dates', () => {
    expect(buildSaveBackupFilename(new Date(2026, 11, 27))).toBe(
      'marathon94-saves-2026-12-27.zip',
    );
  });

  it('packs only save directories and safely unpacks valid backups with optional wrapper folder', async () => {
    const packed = packSaveFilesToZip({
      'Quick Saves/Marathon/1700000000.sgaA': strToU8('m1-save'),
      'Saved Games/custom.sgaA': strToU8('manual-save'),
      'Marathon Preferences': strToU8('ignored'),
    });

    const unpacked = await unpackSaveBackupZip(packed);
    expect(Object.keys(unpacked).sort()).toEqual([
      'Quick Saves/Marathon/1700000000.sgaA',
      'Saved Games/custom.sgaA',
    ]);
    expect(new TextDecoder().decode(unpacked['Quick Saves/Marathon/1700000000.sgaA'])).toBe(
      'm1-save',
    );

    const wrapped = zipSync({
      'backup-folder/Quick Saves/Marathon 2/1700000001.sgaA': strToU8('m2-save'),
      '../escape.sgaA': strToU8('blocked'),
    });
    const unpackedWrapped = await unpackSaveBackupZip(wrapped);
    expect(Object.keys(unpackedWrapped)).toEqual([
      'Quick Saves/Marathon 2/1700000001.sgaA',
    ]);
  });

  it('rejects empty archives or archives with no Marathon saves', async () => {
    await expect(unpackSaveBackupZip(new Uint8Array())).rejects.toThrow('empty');
    const unrelated = zipSync({ 'notes/readme.txt': strToU8('hello') });
    await expect(unpackSaveBackupZip(unrelated)).rejects.toThrow('No Marathon saves found');
  });

  it('exports and imports saves through an active VFS module and flushes to IDBFS', async () => {
    const source = createMemoryModule({
      [`${ALEPH_HOME_DIR}/Quick Saves/Marathon/100.sgaA`]: strToU8('save-m1'),
      [`${ALEPH_HOME_DIR}/Quick Saves/Marathon Infinity/200.sgaA`]: strToU8('save-m3'),
      [`${ALEPH_HOME_DIR}/Marathon Preferences`]: strToU8('prefs'),
    });

    const exported = await exportSavesArchive(source.module);
    expect(exported.fileCount).toBe(2);
    expect(exported.bytes.byteLength).toBeGreaterThan(0);

    const target = createMemoryModule({});
    const imported = await importSavesArchive(exported.bytes, target.module);
    expect(imported.fileCount).toBe(2);
    expect(target.syncfs).toHaveBeenCalledWith(false, expect.any(Function));
    expect(
      new TextDecoder().decode(
        target.files.get(`${ALEPH_HOME_DIR}/Quick Saves/Marathon/100.sgaA`),
      ),
    ).toBe('save-m1');
    expect(
      new TextDecoder().decode(
        target.files.get(`${ALEPH_HOME_DIR}/Quick Saves/Marathon Infinity/200.sgaA`),
      ),
    ).toBe('save-m3');
  });

  it('returns zero fileCount when an active module has no saves yet', async () => {
    const empty = createMemoryModule({});
    const exported = await exportSavesArchive(empty.module);
    expect(exported.fileCount).toBe(0);
    expect(exported.bytes.byteLength).toBe(0);
  });
});
