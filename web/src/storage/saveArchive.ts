const ALLOWED_SCENARIO_EXTENSIONS = ['.zip', '.scea', '.sga'] as const;
const MAX_SCENARIO_BYTES = 512 * 1024 * 1024;

export type ScenarioValidationResult =
  | { readonly ok: true; readonly sanitizedName: string }
  | { readonly ok: false; readonly reason: string };

export function validateScenarioDrop(
  filename: string,
  byteLength: number,
): ScenarioValidationResult {
  const trimmed = filename.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: 'Scenario file has an empty filename.' };
  }

  const lower = trimmed.toLowerCase();
  const hasAllowedExtension = ALLOWED_SCENARIO_EXTENSIONS.some((ext) =>
    lower.endsWith(ext),
  );
  if (!hasAllowedExtension) {
    return {
      ok: false,
      reason: 'Unsupported file type. Drop a .zip scenario archive or .sceA/.sga file.',
    };
  }

  if (byteLength <= 0) {
    return { ok: false, reason: 'Scenario file is empty.' };
  }

  if (byteLength > MAX_SCENARIO_BYTES) {
    return {
      ok: false,
      reason: 'Scenario file exceeds the 512 MB browser cache limit.',
    };
  }

  return {
    ok: true,
    sanitizedName: sanitizeFilename(trimmed),
  };
}

export function sanitizeFilename(rawName: string): string {
  const baseName = rawName.split(/[\\/]/).pop() ?? 'marathon-file';
  const cleaned = baseName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned.length > 0 ? cleaned : 'marathon-file';
}

export function formatBytes(byteLength: number): string {
  if (byteLength <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'] as const;
  const exponent = Math.min(
    Math.floor(Math.log(byteLength) / Math.log(1024)),
    units.length - 1,
  );
  const value = byteLength / 1024 ** exponent;
  const unit = units[exponent] ?? 'B';
  return exponent === 0 ? `${String(Math.round(value))} ${unit}` : `${value.toFixed(1)} ${unit}`;
}
