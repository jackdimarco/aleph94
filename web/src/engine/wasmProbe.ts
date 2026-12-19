import type { WasmProbeResult } from './types';

export async function probeWasmEngine(
  baseUrl: string = '/wasm',
): Promise<WasmProbeResult> {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const wasmUrl = `${normalizedBase}/alephone.wasm`;

  try {
    const response = await fetch(wasmUrl, { method: 'HEAD' });
    const contentType = response.headers.get('content-type') ?? '';
    if (!response.ok || contentType.includes('text/html')) {
      return {
        ready: false,
        detail:
          'WASM engine binary not compiled yet. Run "npm run engine:build" with Docker Desktop to generate web/public/wasm/alephone.wasm.',
      };
    }

    return {
      ready: true,
      detail: 'Aleph One WebAssembly module detected and ready.',
    };
  } catch {
    return {
      ready: false,
      detail: 'Unable to probe /wasm/alephone.wasm from local server.',
    };
  }
}
