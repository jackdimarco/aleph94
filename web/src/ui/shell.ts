import {
  createInitialEngineState,
  transitionEngineState,
} from '../engine/stateMachine';
import type {
  EngineEvent,
  EngineState,
  WasmProbeResult,
} from '../engine/types';
import { probeWasmEngine } from '../engine/wasmProbe';
import {
  flushPersistentHome,
  hasEmbeddedDefaultTheme,
  loadAlephOneModule,
  type AlephOneModule,
} from '../engine/wasmRuntime';
import {
  IndexedDbScenarioCache,
  type ScenarioCacheStore,
} from '../storage/assetCache';
import { formatBytes, validateScenarioDrop } from '../storage/saveArchive';

export interface ShellController {
  dispatch(event: EngineEvent): void;
  getState(): EngineState;
}

const CLASSIC_MARATHON_SCENARIO = {
  id: 'classic-marathon' as const,
  title: 'Classic Marathon (1994)',
  archiveName: 'Marathon-Classic-Data.zip',
  byteLength: 0,
};

function requireElement<T extends HTMLElement>(
  root: ParentNode,
  selector: string,
  ctor: abstract new (...args: never[]) => T,
): T {
  const element = root.querySelector(selector);
  if (!(element instanceof ctor)) {
    throw new Error(`Missing required UI element: ${selector}`);
  }
  return element;
}

export function mountPlayerShell(
  container: HTMLElement,
  cache: ScenarioCacheStore = new IndexedDbScenarioCache(),
): ShellController {
  let state: EngineState = createInitialEngineState();
  let wasmStatus: WasmProbeResult = {
    ready: false,
    detail: 'Checking WebAssembly engine bundle...',
  };
  let cachedScenarioLabel = 'None cached';
  let activeModule: AlephOneModule | null = null;

  container.innerHTML = `
    <div class="m94-root">
      <header class="m94-topbar">
        <div class="m94-brand">
          <span class="m94-sigil" aria-hidden="true"></span>
          <span class="m94-title">MARATHON 94</span>
          <span class="m94-tag">UESC COLONY SHIP TERMINAL</span>
        </div>
        <div class="m94-telemetry">
          <span class="m94-pill" data-role="engine-pill">CHECKING ENGINE</span>
          <span class="m94-pill m94-pill-muted" data-role="phase-pill">IDLE</span>
          <button type="button" class="m94-btn m94-btn-ghost" data-action="fullscreen">
            Fullscreen
          </button>
        </div>
      </header>

      <main class="m94-stage" data-role="stage">
        <canvas
          id="marathon-canvas"
          class="m94-canvas"
          width="960"
          height="600"
          tabindex="0"
          aria-label="Marathon 1994 game viewport"
        ></canvas>

        <section class="m94-overlay" data-role="overlay">
          <div class="m94-panel">
            <div class="m94-panel-header">
              <p class="m94-kicker">TAU CETI IV // 2794.07.25</p>
              <h1>Bungie's Classic Marathon in the Browser</h1>
              <p class="m94-subtitle">
                Lean Aleph One WebAssembly engine with modern WASD + mouse look,
                IndexedDB save persistence, and custom scenario support.
              </p>
            </div>

            <div class="m94-status-banner" data-role="status-banner">
              <span class="m94-dot" data-role="status-dot"></span>
              <span data-role="status-text">Checking WebAssembly engine bundle...</span>
            </div>

            <div class="m94-actions">
              <button type="button" class="m94-btn m94-btn-primary" data-action="launch">
                Launch Classic Marathon
              </button>
              <label class="m94-btn m94-btn-secondary">
                Load Scenario Archive (.zip)
                <input
                  type="file"
                  accept=".zip,.sceA,.sga"
                  hidden
                  data-role="file-input"
                />
              </label>
            </div>

            <div class="m94-dropzone" data-role="dropzone">
              <span>Drop a Marathon scenario .zip or .sceA file here to cache locally</span>
              <span class="m94-cache-meta" data-role="cache-meta">Cached: None</span>
            </div>

            <div class="m94-controls-grid" aria-label="Default controls">
              <div><kbd>W A S D</kbd><span>Move &amp; Strafe</span></div>
              <div><kbd>Mouse</kbd><span>Free Look &amp; Aim</span></div>
              <div><kbd>LMB / RMB</kbd><span>Primary / Secondary Fire</span></div>
              <div><kbd>Tab / E</kbd><span>Action &amp; Terminals</span></div>
              <div><kbd>Shift</kbd><span>Run</span></div>
              <div><kbd>Esc</kbd><span>Release Pointer &amp; Pause</span></div>
            </div>
          </div>
        </section>
      </main>
    </div>
  `;

  const stageEl = requireElement(container, '[data-role="stage"]', HTMLElement);
  const canvasEl = requireElement(container, '#marathon-canvas', HTMLCanvasElement);
  const overlayEl = requireElement(container, '[data-role="overlay"]', HTMLElement);
  const enginePillEl = requireElement(container, '[data-role="engine-pill"]', HTMLElement);
  const phasePillEl = requireElement(container, '[data-role="phase-pill"]', HTMLElement);
  const statusBannerEl = requireElement(container, '[data-role="status-banner"]', HTMLElement);
  const statusTextEl = requireElement(container, '[data-role="status-text"]', HTMLElement);
  const cacheMetaEl = requireElement(container, '[data-role="cache-meta"]', HTMLElement);
  const launchBtn = requireElement(container, '[data-action="launch"]', HTMLButtonElement);
  const fullscreenBtn = requireElement(container, '[data-action="fullscreen"]', HTMLButtonElement);
  const dropzoneEl = requireElement(container, '[data-role="dropzone"]', HTMLElement);
  const fileInputEl = requireElement(container, '[data-role="file-input"]', HTMLInputElement);

  function render(): void {
    phasePillEl.textContent = state.phase.toUpperCase();
    enginePillEl.textContent = wasmStatus.ready ? 'WASM READY' : 'SHELL MODE';
    enginePillEl.classList.toggle('m94-pill-ready', wasmStatus.ready);
    enginePillEl.classList.toggle('m94-pill-warn', !wasmStatus.ready);

    cacheMetaEl.textContent = `Cached: ${cachedScenarioLabel}`;

    statusBannerEl.classList.toggle('is-error', state.phase === 'error');
    statusBannerEl.classList.toggle('is-ready', wasmStatus.ready && state.phase !== 'error');

    if (state.phase === 'error') {
      statusTextEl.textContent = state.message;
    } else if (state.phase === 'loading-assets') {
      const progress =
        state.totalBytes > 0
          ? ` (${formatBytes(state.loadedBytes)} / ${formatBytes(state.totalBytes)})`
          : '';
      statusTextEl.textContent = `Staging ${state.scenario.title}${progress}...`;
    } else if (state.phase === 'booting') {
      statusTextEl.textContent = `Booting ${state.scenario.title}...`;
    } else if (state.phase === 'paused') {
      statusTextEl.textContent = 'Paused. Click Launch or the viewport to resume Pointer Lock.';
    } else {
      statusTextEl.textContent = wasmStatus.detail;
    }

    overlayEl.hidden = state.phase === 'running';
    launchBtn.textContent =
      state.phase === 'paused' ? 'Resume Marathon' : 'Launch Classic Marathon';
  }

  function dispatch(event: EngineEvent): void {
    state = transitionEngineState(state, event);
    render();
  }

  async function handleScenarioFile(file: File): Promise<void> {
    const validation = validateScenarioDrop(file.name, file.size);
    if (!validation.ok) {
      dispatch({ type: 'FAIL', message: validation.reason, recoverable: true });
      return;
    }

    dispatch({
      type: 'LOAD_SCENARIO',
      scenario: {
        id: 'custom-drop',
        title: validation.sanitizedName,
        archiveName: validation.sanitizedName,
        byteLength: file.size,
      },
    });

    try {
      const payload = await file.arrayBuffer();
      await cache.put({
        key: 'active-scenario',
        filename: validation.sanitizedName,
        updatedAt: Date.now(),
        payload,
      });
      cachedScenarioLabel = `${validation.sanitizedName} (${formatBytes(file.size)})`;
      dispatch({ type: 'ASSET_PROGRESS', loadedBytes: file.size, totalBytes: file.size });
      dispatch({ type: 'RESET' });
    } catch (error) {
      const message =
        error instanceof Error
          ? `Failed to cache scenario: ${error.message}`
          : 'Failed to cache scenario in IndexedDB.';
      dispatch({ type: 'FAIL', message, recoverable: true });
    }
  }

  async function bootEngineRuntime(): Promise<void> {
    dispatch({ type: 'LOAD_SCENARIO', scenario: CLASSIC_MARATHON_SCENARIO });
    dispatch({ type: 'ASSETS_READY' });

    try {
      const module =
        activeModule ??
        (await loadAlephOneModule(canvasEl, {
          onLog: (line) => {
            console.info(`[alephone] ${line}`);
          },
          onErrorLog: (line) => {
            console.warn(`[alephone] ${line}`);
          },
        }));
      activeModule = module;

      const themeReady = hasEmbeddedDefaultTheme(module);
      wasmStatus = {
        ready: true,
        detail: themeReady
          ? 'Aleph One WASM initialized (IDBFS mounted, Default_Theme verified). Scenario data loader coming next.'
          : 'Aleph One WASM initialized (IDBFS mounted, Default_Theme missing).',
      };
      dispatch({ type: 'RESET' });
    } catch (error) {
      const message =
        error instanceof Error
          ? `Failed to initialize Aleph One WASM: ${error.message}`
          : 'Failed to initialize Aleph One WASM.';
      dispatch({ type: 'FAIL', message, recoverable: true });
    }
  }

  launchBtn.addEventListener('click', () => {
    if (state.phase === 'paused') {
      void Promise.resolve(canvasEl.requestPointerLock()).catch(() => undefined);
      dispatch({ type: 'RESUME', pointerLocked: document.pointerLockElement === canvasEl });
      return;
    }

    if (!wasmStatus.ready) {
      dispatch({
        type: 'FAIL',
        message: wasmStatus.detail,
        recoverable: true,
      });
      return;
    }

    void bootEngineRuntime();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && activeModule) {
      void flushPersistentHome(activeModule).catch(() => undefined);
    }
  });

  fullscreenBtn.addEventListener('click', () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void stageEl.requestFullscreen();
    }
  });

  document.addEventListener('pointerlockchange', () => {
    dispatch({
      type: 'POINTER_LOCK_CHANGED',
      locked: document.pointerLockElement === canvasEl,
    });
  });

  fileInputEl.addEventListener('change', () => {
    const selected = fileInputEl.files?.[0];
    if (selected) {
      void handleScenarioFile(selected);
      fileInputEl.value = '';
    }
  });

  dropzoneEl.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropzoneEl.classList.add('is-dragover');
  });

  dropzoneEl.addEventListener('dragleave', () => {
    dropzoneEl.classList.remove('is-dragover');
  });

  dropzoneEl.addEventListener('drop', (event) => {
    event.preventDefault();
    dropzoneEl.classList.remove('is-dragover');
    const droppedFile = event.dataTransfer?.files[0];
    if (droppedFile) {
      void handleScenarioFile(droppedFile);
    }
  });

  void Promise.all([
    probeWasmEngine(),
    cache.get('active-scenario').catch(() => null),
  ]).then(([probe, cached]) => {
    wasmStatus = probe;
    if (cached) {
      cachedScenarioLabel = `${cached.filename} (${formatBytes(cached.payload.byteLength)})`;
    }
    render();
  });

  render();

  return {
    dispatch,
    getState: () => state,
  };
}
