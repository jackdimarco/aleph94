import { unzip } from 'fflate';
import type { BuiltinScenarioId } from '../engine/types';
import { DEFAULT_MOUSE_SENSITIVITY, type EmscriptenFs } from '../engine/wasmRuntime';
import type { ScenarioCacheStore } from './assetCache';

export const SCENARIO_VFS_DIR = '/scenarios/custom-drop';
export const DEFAULT_SCENARIO_BASE_URL = '/scenarios';

export function resolveScenarioBaseUrl(configured?: string): string {
  const trimmed = configured?.trim();
  if (!trimmed) {
    return DEFAULT_SCENARIO_BASE_URL;
  }
  return trimmed.replace(/\/+$/, '');
}

export function buildScenarioArchiveUrl(archiveName: string, baseUrl?: string): string {
  const cleanBase = resolveScenarioBaseUrl(baseUrl);
  const cleanName = archiveName.replace(/^\/+/, '');
  return `${cleanBase}/${cleanName}`;
}

const SCENARIO_BASE_URL = resolveScenarioBaseUrl(import.meta.env.VITE_SCENARIO_BASE_URL);

export interface BuiltinScenarioSpec {
  readonly id: BuiltinScenarioId;
  readonly title: string;
  readonly year: string;
  readonly cacheKey: string;
  readonly archiveName: string;
  readonly archiveUrl: string;
  readonly vfsDir: string;
}

export const TRILOGY_SCENARIOS: Readonly<
  Record<BuiltinScenarioId, BuiltinScenarioSpec>
> = {
  'classic-marathon': {
    id: 'classic-marathon',
    title: 'MARATHON',
    year: '1994',
    cacheKey: 'classic-marathon-20260930',
    archiveName: 'Marathon-Data.zip',
    archiveUrl: buildScenarioArchiveUrl('Marathon-Data.zip', SCENARIO_BASE_URL),
    vfsDir: '/scenarios/classic-marathon',
  },
  'marathon-2': {
    id: 'marathon-2',
    title: 'MARATHON 2: DURANDAL',
    year: '1995',
    cacheKey: 'marathon-2-20260930',
    archiveName: 'Marathon2-Data.zip',
    archiveUrl: buildScenarioArchiveUrl('Marathon2-Data.zip', SCENARIO_BASE_URL),
    vfsDir: '/scenarios/marathon-2',
  },
  'marathon-infinity': {
    id: 'marathon-infinity',
    title: 'MARATHON INFINITY',
    year: '1996',
    cacheKey: 'marathon-infinity-20260930',
    archiveName: 'MarathonInfinity-Data.zip',
    archiveUrl: buildScenarioArchiveUrl('MarathonInfinity-Data.zip', SCENARIO_BASE_URL),
    vfsDir: '/scenarios/marathon-infinity',
  },
};

export interface ExtractScenarioResult {
  readonly fileCount: number;
  readonly rootDir: string;
}

function normalizeArchivePath(rawPath: string): string | null {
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

export function detectCommonRootPrefix(paths: readonly string[]): string {
  if (paths.length === 0) {
    return '';
  }

  let sharedRoot: string | null = null;
  for (const entryPath of paths) {
    const slashIndex = entryPath.indexOf('/');
    if (slashIndex <= 0) {
      return '';
    }
    const rootSegment = entryPath.slice(0, slashIndex + 1);
    if (sharedRoot === null) {
      sharedRoot = rootSegment;
    } else if (sharedRoot !== rootSegment) {
      return '';
    }
  }

  return sharedRoot ?? '';
}

export function modernizeScenarioDefaultPreferences(xml: string): string {
  const updated = xml
    .replace(/\s*<disable_plugin\b[^>]*Plugins\/(?:Enhanced HUD|Transparent Liquids)"[^>]*\/>/g, '')
    .replace(/\s*\bogl_flags="\d+"/g, '')
    .replaceAll('near_filter="0"', 'near_filter="1"');
  if (/<input\b/.test(updated)) {
    return updated;
  }
  return updated.replace(
    '</mara_prefs>',
    `  <input sens_horizontal="${DEFAULT_MOUSE_SENSITIVITY}" sens_vertical="${DEFAULT_MOUSE_SENSITIVITY}"/>\n</mara_prefs>`,
  );
}

function unzipAsync(archiveBytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    unzip(archiveBytes, (err, files) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(files);
    });
  });
}

export interface ExtractedScenarioEntry {
  readonly relativePath: string;
  readonly data: Uint8Array;
}

export async function extractScenarioArchive(
  archiveBytes: Uint8Array,
): Promise<readonly ExtractedScenarioEntry[]> {
  const rawEntries = await unzipAsync(archiveBytes);

  const normalizedEntries: Array<{ path: string; data: Uint8Array }> = [];
  for (const [rawPath, data] of Object.entries(rawEntries)) {
    const safePath = normalizeArchivePath(rawPath);
    if (safePath !== null) {
      normalizedEntries.push({ path: safePath, data });
    }
  }

  if (normalizedEntries.length === 0) {
    throw new Error('Scenario archive contains no readable files.');
  }

  const commonPrefix = detectCommonRootPrefix(
    normalizedEntries.map((entry) => entry.path),
  );

  return normalizedEntries.map((entry) => ({
    relativePath: commonPrefix ? entry.path.slice(commonPrefix.length) : entry.path,
    data: entry.data,
  }));
}

export function writeExtractedScenarioToVfs(
  fs: EmscriptenFs,
  entries: readonly ExtractedScenarioEntry[],
  targetDir: string = SCENARIO_VFS_DIR,
): ExtractScenarioResult {
  const cleanTarget = targetDir.replace(/\/+$/, '');
  fs.mkdirTree(cleanTarget);

  const decoder = new TextDecoder('utf-8');
  const encoder = new TextEncoder();

  for (const entry of entries) {
    const fullPath = `${cleanTarget}/${entry.relativePath}`;
    const lastSlash = fullPath.lastIndexOf('/');
    if (lastSlash > 0) {
      fs.mkdirTree(fullPath.slice(0, lastSlash));
    }
    const payload =
      entry.relativePath.toLowerCase() === 'scripts/default preferences.xml'
        ? encoder.encode(modernizeScenarioDefaultPreferences(decoder.decode(entry.data)))
        : entry.data;
    fs.writeFile(fullPath, payload);
  }

  return {
    fileCount: entries.length,
    rootDir: cleanTarget,
  };
}

export async function mountScenarioArchiveIntoVfs(
  fs: EmscriptenFs,
  archiveBytes: Uint8Array,
  targetDir: string = SCENARIO_VFS_DIR,
): Promise<ExtractScenarioResult> {
  const entries = await extractScenarioArchive(archiveBytes);
  return writeExtractedScenarioToVfs(fs, entries, targetDir);
}

export async function loadBuiltinScenarioBytes(
  scenario: BuiltinScenarioSpec,
  cache: ScenarioCacheStore,
  onProgress?: (loadedBytes: number, totalBytes: number) => void,
): Promise<Uint8Array> {
  const cached = await cache.get(scenario.cacheKey).catch(() => null);
  if (cached && cached.payload.byteLength > 0) {
    onProgress?.(cached.payload.byteLength, cached.payload.byteLength);
    return new Uint8Array(cached.payload);
  }

  const response = await fetch(scenario.archiveUrl);
  if (!response.ok) {
    throw new Error(
      `Unable to load ${scenario.title} game data (HTTP ${String(response.status)}).`,
    );
  }

  const totalBytes = Number(response.headers.get('content-length') ?? '0');
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    onProgress?.(buffer.byteLength, buffer.byteLength);
    await cache
      .put({
        key: scenario.cacheKey,
        filename: scenario.archiveName,
        updatedAt: Date.now(),
        payload: buffer,
      })
      .catch(() => undefined);
    return new Uint8Array(buffer);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    loadedBytes += value.byteLength;
    onProgress?.(loadedBytes, totalBytes > 0 ? totalBytes : loadedBytes);
  }

  const merged = new Uint8Array(loadedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  await cache
    .put({
      key: scenario.cacheKey,
      filename: scenario.archiveName,
      updatedAt: Date.now(),
      payload: merged.buffer,
    })
    .catch(() => undefined);

  return merged;
}
