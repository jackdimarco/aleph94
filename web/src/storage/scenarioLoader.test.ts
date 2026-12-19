import { strToU8, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import type { EmscriptenFs } from '../engine/wasmRuntime';
import {
  detectCommonRootPrefix,
  mountScenarioArchiveIntoVfs,
} from './scenarioLoader';

describe('detectCommonRootPrefix', () => {
  it('returns the shared top-level directory when all files live inside one folder', () => {
    expect(
      detectCommonRootPrefix([
        'Marathon/Map.sceA',
        'Marathon/Music/00.ogg',
        'Marathon/Shapes.shps',
      ]),
    ).toBe('Marathon/');
  });

  it('returns empty string when files sit at the archive root or span multiple roots', () => {
    expect(detectCommonRootPrefix(['Map.sceA', 'Music/00.ogg'])).toBe('');
    expect(detectCommonRootPrefix(['A/Map.sceA', 'B/Shapes.shps'])).toBe('');
  });
});

describe('mountScenarioArchiveIntoVfs', () => {
  it('extracts a zipped scenario, strips the top folder, and skips unsafe paths', async () => {
    const archive = zipSync({
      'Marathon/Map.sceA': strToU8('map-bytes'),
      'Marathon/Scripts/Marathon.mml': strToU8('<marathon/>'),
      '../escape.txt': strToU8('blocked'),
    });

    const writtenPaths: string[] = [];
    const createdDirs: string[] = [];
    const fakeFs: EmscriptenFs = {
      analyzePath: vi.fn(() => ({ exists: false })),
      mkdirTree: vi.fn((dir: string) => {
        createdDirs.push(dir);
      }),
      mount: vi.fn(),
      syncfs: vi.fn(),
      writeFile: vi.fn((filePath: string) => {
        writtenPaths.push(filePath);
      }),
    };

    const result = await mountScenarioArchiveIntoVfs(fakeFs, archive, '/scenario');

    expect(result).toEqual({ fileCount: 2, rootDir: '/scenario' });
    expect(writtenPaths.sort()).toEqual([
      '/scenario/Map.sceA',
      '/scenario/Scripts/Marathon.mml',
    ]);
    expect(createdDirs).toContain('/scenario/Scripts');
  });
});
