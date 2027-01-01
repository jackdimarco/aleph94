import { unzip, zipSync } from 'fflate';
import {
  ALEPH_HOME_DIR,
  flushPersistentHome,
  requestPersistentStorage,
  type AlephOneModule,
  type EmscriptenFs,
} from '../engine/wasmRuntime';

// Must match Emscripten IDBFS schema (DB_VERSION = 21, DB_STORE_NAME = "FILE_DATA").
const IDBFS_DB_VERSION = 21;
const IDBFS_STORE_NAME = 'FILE_DATA';
const IDBFS_DIR_MODE = 0o040777;
const IDBFS_FILE_MODE = 0o100666;
const POSIX_FILE_TYPE_MASK = 0o170000;
const POSIX_DIR_TYPE = 0o040000;
const POSIX_FILE_TYPE = 0o100000;

const SAVE_SUBDIRS = ['Quick Saves', 'Saved Games'] as const;
const MAX_IMPORT_UNPACKED_BYTES = 64 * 1024 * 1024;
const MAX_IMPORT_ZIP_BYTES = 64 * 1024 * 1024;

interface IdbfsEntry {
  readonly timestamp: Date;
  readonly mode: number;
  readonly contents?: Uint8Array;
}

export interface SaveExportResult {
  readonly bytes: Uint8Array;
  readonly fileCount: number;
  readonly filename: string;
}

export interface SaveImportResult {
  readonly fileCount: number;
}

function isPosixDir(mode: number): boolean {
  return (mode & POSIX_FILE_TYPE_MASK) === POSIX_DIR_TYPE;
}

function isPosixFile(mode: number): boolean {
  return (mode & POSIX_FILE_TYPE_MASK) === POSIX_FILE_TYPE;
}

function normalizeRelativeSavePath(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (normalized.length === 0 || normalized.endsWith('/')) {
    return null;
  }
  const segments = normalized.split('/');
  if (segments.some((part) => part === '' || part === '.' || part === '..')) {
    return null;
  }
  return segments.join('/');
}

function isAllowedSavePath(relativePath: string): boolean {
  return SAVE_SUBDIRS.some(
    (dir) => relativePath.startsWith(`${dir}/`) && relativePath.length > dir.length + 1,
  );
}

function stripOptionalWrapperFolder(paths: readonly string[]): string {
  if (paths.length === 0) {
    return '';
  }
  if (paths.some((p) => isAllowedSavePath(p))) {
    return '';
  }

  let sharedRoot: string | null = null;
  for (const path of paths) {
    const slash = path.indexOf('/');
    if (slash <= 0) {
      return '';
    }
    const root = path.slice(0, slash + 1);
    if (sharedRoot === null) {
      sharedRoot = root;
    } else if (sharedRoot !== root) {
      return '';
    }
  }

  return sharedRoot ?? '';
}

function unzipAsync(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    unzip(bytes, (err, files) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(files);
    });
  });
}

export function buildSaveBackupFilename(now: Date = new Date()): string {
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `marathon94-saves-${year}-${month}-${day}.zip`;
}

export function packSaveFilesToZip(
  files: Readonly<Record<string, Uint8Array>>,
): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [relativePath, data] of Object.entries(files)) {
    const safePath = normalizeRelativeSavePath(relativePath);
    if (safePath !== null && isAllowedSavePath(safePath)) {
      entries[safePath] = data;
    }
  }
  return zipSync(entries, { level: 6 });
}

export async function unpackSaveBackupZip(
  zipBytes: Uint8Array,
): Promise<Record<string, Uint8Array>> {
  if (zipBytes.byteLength === 0) {
    throw new Error('Save backup file is empty.');
  }
  if (zipBytes.byteLength > MAX_IMPORT_ZIP_BYTES) {
    throw new Error('Save backup exceeds the 64 MB limit.');
  }

  const rawEntries = await unzipAsync(zipBytes);
  const normalized: Array<{ path: string; data: Uint8Array }> = [];
  for (const [rawPath, data] of Object.entries(rawEntries)) {
    const safePath = normalizeRelativeSavePath(rawPath);
    if (safePath !== null) {
      normalized.push({ path: safePath, data });
    }
  }

  const wrapperPrefix = stripOptionalWrapperFolder(normalized.map((entry) => entry.path));
  const result: Record<string, Uint8Array> = {};
  let totalUnpackedBytes = 0;

  for (const entry of normalized) {
    const relativePath = wrapperPrefix
      ? entry.path.slice(wrapperPrefix.length)
      : entry.path;
    if (!isAllowedSavePath(relativePath)) {
      continue;
    }
    totalUnpackedBytes += entry.data.byteLength;
    if (totalUnpackedBytes > MAX_IMPORT_UNPACKED_BYTES) {
      throw new Error('Unpacked save backup exceeds the 64 MB limit.');
    }
    result[relativePath] = entry.data;
  }

  if (Object.keys(result).length === 0) {
    throw new Error(
      'No Marathon saves found in archive. Expected files under Quick Saves/ or Saved Games/.',
    );
  }

  return result;
}

function collectSavesFromVfs(fs: EmscriptenFs): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  if (!fs.readdir || !fs.readFile || !fs.stat) {
    return files;
  }

  const walk = (absDir: string, relPrefix: string): void => {
    if (!fs.analyzePath(absDir).exists) {
      return;
    }
    const entries = fs.readdir?.(absDir) ?? [];
    for (const name of entries) {
      if (name === '.' || name === '..') {
        continue;
      }
      const absPath = `${absDir}/${name}`;
      const relPath = `${relPrefix}/${name}`;
      const stat = fs.stat?.(absPath);
      if (!stat) {
        continue;
      }
      if (isPosixDir(stat.mode)) {
        walk(absPath, relPath);
      } else if (isPosixFile(stat.mode)) {
        const data = fs.readFile?.(absPath);
        if (data) {
          files[relPath] = new Uint8Array(data);
        }
      }
    }
  };

  for (const dir of SAVE_SUBDIRS) {
    walk(`${ALEPH_HOME_DIR}/${dir}`, dir);
  }
  return files;
}

function writeSavesToVfs(
  fs: EmscriptenFs,
  files: Readonly<Record<string, Uint8Array>>,
): void {
  for (const [relativePath, data] of Object.entries(files)) {
    const absPath = `${ALEPH_HOME_DIR}/${relativePath}`;
    const lastSlash = absPath.lastIndexOf('/');
    if (lastSlash > 0) {
      fs.mkdirTree(absPath.slice(0, lastSlash));
    }
    fs.writeFile(absPath, data);
  }
}

function openIdbfsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(ALEPH_HOME_DIR, IDBFS_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      const store = db.objectStoreNames.contains(IDBFS_STORE_NAME)
        ? request.transaction?.objectStore(IDBFS_STORE_NAME)
        : db.createObjectStore(IDBFS_STORE_NAME);
      if (store && !store.indexNames.contains('timestamp')) {
        store.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error ?? new Error('Unable to open browser save storage.'));
    };
  });
}

async function readSavesFromIdbfs(): Promise<Record<string, Uint8Array>> {
  const db = await openIdbfsDb();
  const homePrefix = `${ALEPH_HOME_DIR}/`;

  return new Promise((resolve, reject) => {
    const files: Record<string, Uint8Array> = {};
    const tx = db.transaction([IDBFS_STORE_NAME], 'readonly');
    const store = tx.objectStore(IDBFS_STORE_NAME);
    const cursorReq = store.openCursor();

    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) {
        return;
      }
      const key = typeof cursor.key === 'string' ? cursor.key : '';
      const entry = cursor.value as IdbfsEntry | undefined;
      if (
        key.startsWith(homePrefix) &&
        entry &&
        isPosixFile(entry.mode) &&
        entry.contents instanceof Uint8Array
      ) {
        const relativePath = key.slice(homePrefix.length);
        if (isAllowedSavePath(relativePath)) {
          files[relativePath] = new Uint8Array(entry.contents);
        }
      }
      cursor.continue();
    };

    tx.oncomplete = () => {
      db.close();
      resolve(files);
    };

    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to read browser save storage.'));
    };
  });
}

async function writeSavesToIdbfs(
  files: Readonly<Record<string, Uint8Array>>,
): Promise<void> {
  const db = await openIdbfsDb();
  const now = new Date();
  const dirPaths = new Set<string>();

  for (const relativePath of Object.keys(files)) {
    const segments = relativePath.split('/');
    let current = ALEPH_HOME_DIR;
    for (let i = 0; i < segments.length - 1; i += 1) {
      const segment = segments[i];
      if (!segment) {
        continue;
      }
      current = `${current}/${segment}`;
      dirPaths.add(current);
    }
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction([IDBFS_STORE_NAME], 'readwrite');
    const store = tx.objectStore(IDBFS_STORE_NAME);

    for (const dirPath of Array.from(dirPaths).sort()) {
      const dirEntry: IdbfsEntry = { timestamp: now, mode: IDBFS_DIR_MODE };
      store.put(dirEntry, dirPath);
    }

    for (const [relativePath, contents] of Object.entries(files)) {
      const fileEntry: IdbfsEntry = {
        timestamp: now,
        mode: IDBFS_FILE_MODE,
        contents: new Uint8Array(contents),
      };
      store.put(fileEntry, `${ALEPH_HOME_DIR}/${relativePath}`);
    }

    tx.oncomplete = () => {
      db.close();
      resolve();
    };

    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to write browser save storage.'));
    };
  });
}

export async function exportSavesArchive(
  activeModule: AlephOneModule | null,
): Promise<SaveExportResult> {
  const files = activeModule
    ? collectSavesFromVfs(activeModule.FS)
    : await readSavesFromIdbfs();
  const fileCount = Object.keys(files).length;
  const filename = buildSaveBackupFilename();
  if (fileCount === 0) {
    return { bytes: new Uint8Array(), fileCount: 0, filename };
  }
  return {
    bytes: packSaveFilesToZip(files),
    fileCount,
    filename,
  };
}

export async function importSavesArchive(
  zipBytes: Uint8Array,
  activeModule: AlephOneModule | null,
): Promise<SaveImportResult> {
  const files = await unpackSaveBackupZip(zipBytes);
  requestPersistentStorage();

  if (activeModule) {
    writeSavesToVfs(activeModule.FS, files);
    await flushPersistentHome(activeModule);
  } else {
    await writeSavesToIdbfs(files);
  }

  return { fileCount: Object.keys(files).length };
}
