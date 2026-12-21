/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SCENARIO_BASE_URL?: string;
  readonly VITE_WASM_BASE_URL?: string;
  readonly VITE_WASM_VERSION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
