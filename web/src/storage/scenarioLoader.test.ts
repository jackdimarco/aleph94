import { strToU8, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import type { EmscriptenFs } from '../engine/wasmRuntime';
import {
  buildScenarioArchiveUrl,
  detectCommonRootPrefix,
  modernizeScenarioDefaultPreferences,
  mountScenarioArchiveIntoVfs,
  resolveScenarioBaseUrl,
  TRILOGY_SCENARIOS,
} from './scenarioLoader';

describe('TRILOGY_SCENARIOS', () => {
  it('assigns distinct cache keys, archive paths, and VFS mount points per game', () => {
    const specs = Object.values(TRILOGY_SCENARIOS);
    expect(specs).toHaveLength(3);
    expect(new Set(specs.map((s) => s.cacheKey)).size).toBe(3);
    expect(new Set(specs.map((s) => s.archiveUrl)).size).toBe(3);
    expect(new Set(specs.map((s) => s.vfsDir)).size).toBe(3);
  });

  it('resolves local and CDN scenario base URLs cleanly', () => {
    expect(resolveScenarioBaseUrl(undefined)).toBe('/scenarios');
    expect(resolveScenarioBaseUrl('   ')).toBe('/scenarios');
    expect(resolveScenarioBaseUrl('https://marathon94-assets.jdimarco.com/scenarios///')).toBe(
      'https://marathon94-assets.jdimarco.com/scenarios',
    );
    expect(
      buildScenarioArchiveUrl('Marathon-Data.zip', 'https://marathon94-assets.jdimarco.com/scenarios/'),
    ).toBe('https://marathon94-assets.jdimarco.com/scenarios/Marathon-Data.zip');
  });
});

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

  it('preserves a scenario’s explicit mouse settings', () => {
    const xml = '<mara_prefs><input sens_horizontal="7168" sens_vertical="6144"/></mara_prefs>';
    expect(modernizeScenarioDefaultPreferences(xml)).toBe(xml);
  });

  it('modernizes bundled Default Preferences.xml while preserving film_profile', async () => {
    const defaultPrefs = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<mara_prefs version="20200803">',
      '  <graphics scmode_hud_scale="2" ogl_flags="19073">',
      '    <texture index="0" near_filter="0"/>',
      '  </graphics>',
      '  <environment film_profile="1">',
      '    <disable_plugin path="$default$/Plugins/Enhanced HUD"/>',
      '    <disable_plugin path="$default$/Plugins/Transparent Liquids"/>',
      '  </environment>',
      '</mara_prefs>',
    ].join('\n');
    const archive = zipSync({
      'Marathon 2/Scripts/Default Preferences.xml': strToU8(defaultPrefs),
    });

    const files = new Map<string, Uint8Array>();
    const fakeFs: EmscriptenFs = {
      analyzePath: vi.fn(() => ({ exists: false })),
      mkdirTree: vi.fn(),
      mount: vi.fn(),
      syncfs: vi.fn(),
      writeFile: vi.fn((filePath: string, data: Uint8Array) => {
        files.set(filePath, data);
      }),
    };

    await mountScenarioArchiveIntoVfs(fakeFs, archive, '/scenarios/marathon-2');

    const written = new TextDecoder().decode(
      files.get('/scenarios/marathon-2/Scripts/Default Preferences.xml'),
    );
    expect(written).toContain('film_profile="1"');
    expect(written).toContain('sens_horizontal="8192"');
    expect(written).toContain('sens_vertical="8192"');
    expect(modernizeScenarioDefaultPreferences(written)).toBe(written);
    expect(written).toContain('near_filter="1"');
    expect(written).not.toContain('ogl_flags="19073"');
    expect(written).not.toContain('Enhanced HUD');
    expect(written).not.toContain('Transparent Liquids');
  });
});
