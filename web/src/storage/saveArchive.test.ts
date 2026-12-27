import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  sanitizeFilename,
  validateScenarioDrop,
} from './saveArchive';

describe('validateScenarioDrop', () => {
  it('accepts valid scenario archives and sanitizes unsafe characters', () => {
    const result = validateScenarioDrop('../Classic Marathon (1994).zip', 2048);
    expect(result).toEqual({
      ok: true,
      sanitizedName: 'Classic_Marathon__1994_.zip',
    });
  });

  it('rejects unsupported extensions and empty or oversized files', () => {
    expect(validateScenarioDrop('readme.txt', 100).ok).toBe(false);
    expect(validateScenarioDrop('Map.sceA', 100).ok).toBe(false);
    expect(validateScenarioDrop('save.sga', 100).ok).toBe(false);
    expect(validateScenarioDrop('marathon.zip', 0).ok).toBe(false);
    expect(validateScenarioDrop('huge.zip', 600 * 1024 * 1024).ok).toBe(false);
  });
});

describe('sanitizeFilename and formatBytes', () => {
  it('strips directory traversal and leading dots', () => {
    expect(sanitizeFilename('C:\\temp\\..secret.sga')).toBe('secret.sga');
    expect(sanitizeFilename('...')).toBe('marathon-file');
  });

  it('formats byte counts cleanly across units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(15 * 1024 * 1024)).toBe('15.0 MB');
  });
});
