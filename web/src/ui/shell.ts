import {
  createInitialEngineState,
  transitionEngineState,
} from '../engine/stateMachine';
import type { EngineEvent, EngineState } from '../engine/types';
import {
  flushPersistentHome,
  loadAlephOneModule,
  type AlephOneModule,
} from '../engine/wasmRuntime';
import {
  IndexedDbScenarioCache,
  type ScenarioCacheStore,
} from '../storage/assetCache';
import { formatBytes, validateScenarioDrop } from '../storage/saveArchive';
import {
  loadClassicScenarioBytes,
  mountScenarioArchiveIntoVfs,
  SCENARIO_VFS_DIR,
} from '../storage/scenarioLoader';
import { computeFittedViewport } from './viewportFit';

export interface ShellController {
  dispatch(event: EngineEvent): void;
  getState(): EngineState;
}

const APP_TITLE = 'Aleph94';

const CLASSIC_MARATHON_SCENARIO = {
  id: 'classic-marathon' as const,
  title: 'Classic Marathon',
  archiveName: 'Marathon-Data.zip',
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

function lockDocumentTitle(title: string): void {
  document.title = title;
  const titleEl = document.querySelector('title');
  if (!titleEl) {
    return;
  }
  const observer = new MutationObserver(() => {
    if (document.title !== title) {
      document.title = title;
    }
  });
  observer.observe(titleEl, { childList: true });
}

export function mountPlayerShell(
  container: HTMLElement,
  cache: ScenarioCacheStore = new IndexedDbScenarioCache(),
): ShellController {
  let state: EngineState = createInitialEngineState();
  let activeModule: AlephOneModule | null = null;
  let controlsOpen = false;
  let dragDepth = 0;

  lockDocumentTitle(APP_TITLE);

  container.innerHTML = `
    <div class="a94-root">
      <header class="a94-bar">
        <div class="a94-brand">
          <svg class="a94-mark" viewBox="0 0 64 64" aria-hidden="true">
            <path
              fill="currentColor"
              fill-rule="evenodd"
              d="M32,4 L39,25 L60,32 L39,39 L32,60 L25,39 L4,32 L25,25 Z M32,24 L40,32 L32,40 L24,32 Z"
            />
          </svg>
          <span>ALEPH94</span>
        </div>
        <nav class="a94-nav" aria-label="Player actions">
          <button type="button" class="a94-link" data-action="controls">Controls</button>
          <label class="a94-link">
            Load Scenario
            <input type="file" accept=".zip" hidden data-role="file-input" />
          </label>
          <button type="button" class="a94-link" data-action="fullscreen">Fullscreen</button>
        </nav>
      </header>

      <main class="a94-stage" data-role="stage">
        <canvas
          id="canvas"
          class="a94-canvas"
          width="640"
          height="480"
          tabindex="0"
          aria-label="Classic Marathon game screen"
        ></canvas>

        <section class="a94-launch" data-role="launch-overlay">
          <div class="a94-launch-inner">
            <h1 class="a94-wordmark">MARATHON</h1>
            <p class="a94-sub">1994</p>

            <button type="button" class="a94-play" data-action="launch">
              PLAY
            </button>

            <div class="a94-progress" data-role="progress" hidden>
              <div class="a94-progress-track">
                <div class="a94-progress-fill" data-role="progress-fill"></div>
              </div>
              <p class="a94-progress-label" data-role="progress-label"></p>
            </div>

            <p class="a94-error" data-role="error-text" hidden></p>
          </div>

          <p class="a94-footnote">
            Unofficial browser port powered by Aleph One. Not affiliated with Bungie.
          </p>
        </section>

        <aside class="a94-drawer" data-role="controls-drawer" hidden>
          <div class="a94-drawer-head">
            <span>CONTROLS</span>
            <button type="button" class="a94-link" data-action="close-controls">Close</button>
          </div>
          <dl class="a94-keys">
            <div><dt>W A S D</dt><dd>Move &amp; Strafe</dd></div>
            <div><dt>Mouse</dt><dd>Look &amp; Aim</dd></div>
            <div><dt>Left / Right Click</dt><dd>Primary / Secondary Fire</dd></div>
            <div><dt>Tab / E</dt><dd>Action &amp; Terminals</dd></div>
            <div><dt>Shift</dt><dd>Run</dd></div>
            <div><dt>M</dt><dd>Map</dd></div>
            <div><dt>Esc</dt><dd>Menu / Release Cursor</dd></div>
          </dl>
        </aside>

        <div class="a94-drop-cover" data-role="drop-cover" hidden>
          <span>DROP SCENARIO .ZIP TO PLAY</span>
        </div>
      </main>
    </div>
  `;

  const stageEl = requireElement(container, '[data-role="stage"]', HTMLElement);
  const canvasEl = requireElement(container, '#canvas', HTMLCanvasElement);
  const launchOverlayEl = requireElement(container, '[data-role="launch-overlay"]', HTMLElement);
  const launchBtn = requireElement(container, '[data-action="launch"]', HTMLButtonElement);
  const progressEl = requireElement(container, '[data-role="progress"]', HTMLElement);
  const progressFillEl = requireElement(container, '[data-role="progress-fill"]', HTMLElement);
  const progressLabelEl = requireElement(container, '[data-role="progress-label"]', HTMLElement);
  const errorTextEl = requireElement(container, '[data-role="error-text"]', HTMLElement);
  const controlsBtn = requireElement(container, '[data-action="controls"]', HTMLButtonElement);
  const closeControlsBtn = requireElement(
    container,
    '[data-action="close-controls"]',
    HTMLButtonElement,
  );
  const controlsDrawerEl = requireElement(
    container,
    '[data-role="controls-drawer"]',
    HTMLElement,
  );
  const fullscreenBtn = requireElement(
    container,
    '[data-action="fullscreen"]',
    HTMLButtonElement,
  );
  const fileInputEl = requireElement(container, '[data-role="file-input"]', HTMLInputElement);
  const dropCoverEl = requireElement(container, '[data-role="drop-cover"]', HTMLElement);

  function syncCanvasViewport(): void {
    const stageRect = stageEl.getBoundingClientRect();
    const paddingPx = document.fullscreenElement ? 0 : 28;
    const fitted = computeFittedViewport(
      stageRect.width,
      stageRect.height,
      canvasEl.width,
      canvasEl.height,
      paddingPx,
    );
    if (fitted.width <= 0 || fitted.height <= 0) {
      return;
    }
    const targetWidth = `${String(fitted.width)}px`;
    const targetHeight = `${String(fitted.height)}px`;
    if (canvasEl.style.width !== targetWidth) {
      canvasEl.style.width = targetWidth;
    }
    if (canvasEl.style.height !== targetHeight) {
      canvasEl.style.height = targetHeight;
    }
  }

  const stageResizeObserver = new ResizeObserver(() => {
    document.addEventListener('fullscreenchange', () => {
    syncCanvasViewport();
  });

  syncCanvasViewport();
  });
  stageResizeObserver.observe(stageEl);

  const canvasAttributeObserver = new MutationObserver(() => {
    document.addEventListener('fullscreenchange', () => {
    syncCanvasViewport();
  });

  syncCanvasViewport();
  });
  canvasAttributeObserver.observe(canvasEl, {
    attributes: true,
    attributeFilter: ['width', 'height', 'style'],
  });

  document.addEventListener('fullscreenchange', () => {
    syncCanvasViewport();
  });

  syncCanvasViewport();

  function render(): void {
    const busy = state.phase === 'loading-assets' || state.phase === 'booting';
    const running = state.phase === 'running' || state.phase === 'paused';

    launchOverlayEl.hidden = running;
    launchBtn.hidden = busy;
    launchBtn.disabled = busy;
    launchBtn.textContent = state.phase === 'error' ? 'RETRY' : 'PLAY';

    progressEl.hidden = !busy;
    if (state.phase === 'loading-assets') {
      const pct =
        state.totalBytes > 0
          ? Math.min(100, Math.round((state.loadedBytes / state.totalBytes) * 100))
          : 0;
      progressFillEl.style.width = `${String(pct)}%`;
      progressLabelEl.textContent =
        state.totalBytes > 0
          ? `LOADING ${formatBytes(state.loadedBytes)} / ${formatBytes(state.totalBytes)}`
          : 'LOADING...';
    } else if (state.phase === 'booting') {
      progressFillEl.style.width = '100%';
      progressLabelEl.textContent = 'STARTING...';
    }

    errorTextEl.hidden = state.phase !== 'error';
    errorTextEl.textContent = state.phase === 'error' ? state.message : '';

    controlsDrawerEl.hidden = !controlsOpen;
  }

  function dispatch(event: EngineEvent): void {
    state = transitionEngineState(state, event);
    render();
  }

  async function bootWithScenarioBytes(
    archiveBytes: Uint8Array,
    scenarioTitle: string,
    archiveName: string,
  ): Promise<void> {
    if (activeModule) {
      dispatch({
        type: 'FAIL',
        message: 'Reload the page to switch scenarios.',
        recoverable: true,
      });
      return;
    }

    dispatch({
      type: 'LOAD_SCENARIO',
      scenario: {
        id: 'custom-drop',
        title: scenarioTitle,
        archiveName,
        byteLength: archiveBytes.byteLength,
      },
    });
    dispatch({
      type: 'ASSET_PROGRESS',
      loadedBytes: archiveBytes.byteLength,
      totalBytes: archiveBytes.byteLength,
    });
    dispatch({ type: 'ASSETS_READY' });

    try {
      const module = await loadAlephOneModule(canvasEl, {
        onLog: (line) => {
          console.info(`[aleph94] ${line}`);
        },
        onErrorLog: (line) => {
          console.warn(`[aleph94] ${line}`);
        },
      });
      activeModule = module;

      await mountScenarioArchiveIntoVfs(module.FS, archiveBytes, SCENARIO_VFS_DIR);

      dispatch({ type: 'ENGINE_BOOTED', pointerLocked: false });
      canvasEl.focus();
      module.callMain(['--nogl', SCENARIO_VFS_DIR]);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to start the game.';
      dispatch({ type: 'FAIL', message, recoverable: true });
    }
  }

  async function launchClassicMarathon(): Promise<void> {
    if (activeModule) {
      return;
    }

    dispatch({ type: 'LOAD_SCENARIO', scenario: CLASSIC_MARATHON_SCENARIO });

    try {
      const archiveBytes = await loadClassicScenarioBytes(
        cache,
        (loadedBytes, totalBytes) => {
          dispatch({ type: 'ASSET_PROGRESS', loadedBytes, totalBytes });
        },
      );
      dispatch({ type: 'ASSETS_READY' });

      const module = await loadAlephOneModule(canvasEl, {
        onLog: (line) => {
          console.info(`[aleph94] ${line}`);
        },
        onErrorLog: (line) => {
          console.warn(`[aleph94] ${line}`);
        },
      });
      activeModule = module;

      await mountScenarioArchiveIntoVfs(module.FS, archiveBytes, SCENARIO_VFS_DIR);

      dispatch({ type: 'ENGINE_BOOTED', pointerLocked: false });
      canvasEl.focus();
      module.callMain(['--nogl', SCENARIO_VFS_DIR]);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to start the game.';
      dispatch({ type: 'FAIL', message, recoverable: true });
    }
  }

  async function handleDroppedFile(file: File): Promise<void> {
    const validation = validateScenarioDrop(file.name, file.size);
    if (!validation.ok) {
      dispatch({ type: 'FAIL', message: validation.reason, recoverable: true });
      return;
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    await bootWithScenarioBytes(bytes, validation.sanitizedName, validation.sanitizedName);
  }

  launchBtn.addEventListener('click', () => {
    void launchClassicMarathon();
  });

  controlsBtn.addEventListener('click', () => {
    controlsOpen = !controlsOpen;
    render();
  });

  closeControlsBtn.addEventListener('click', () => {
    controlsOpen = false;
    render();
  });

  fullscreenBtn.addEventListener('click', () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void stageEl.requestFullscreen();
    }
  });

  fileInputEl.addEventListener('change', () => {
    const selected = fileInputEl.files?.[0];
    if (selected) {
      void handleDroppedFile(selected);
      fileInputEl.value = '';
    }
  });

  window.addEventListener('dragenter', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) {
      return;
    }
    dragDepth += 1;
    dropCoverEl.hidden = false;
  });

  window.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
    }
  });

  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      dropCoverEl.hidden = true;
    }
  });

  window.addEventListener('drop', (event) => {
    event.preventDefault();
    dragDepth = 0;
    dropCoverEl.hidden = true;
    const droppedFile = event.dataTransfer?.files[0];
    if (droppedFile) {
      void handleDroppedFile(droppedFile);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && activeModule) {
      void flushPersistentHome(activeModule).catch(() => undefined);
    }
  });

  render();

  return {
    dispatch,
    getState: () => state,
  };
}
