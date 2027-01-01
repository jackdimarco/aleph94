import {
  createInitialEngineState,
  transitionEngineState,
} from '../engine/stateMachine';
import type { BuiltinScenarioId, EngineEvent, EngineState } from '../engine/types';
import {
  createUnlockedAudioContext,
  flushPersistentHome,
  loadAlephOneModule,
  resumeAudioContext,
  type AlephOneModule,
} from '../engine/wasmRuntime';
import {
  IndexedDbScenarioCache,
  type ScenarioCacheStore,
} from '../storage/assetCache';
import { formatBytes, validateScenarioDrop } from '../storage/saveArchive';
import { exportSavesArchive, importSavesArchive } from '../storage/saveBackup';
import {
  extractScenarioArchive,
  loadBuiltinScenarioBytes,
  SCENARIO_VFS_DIR,
  TRILOGY_SCENARIOS,
  writeExtractedScenarioToVfs,
} from '../storage/scenarioLoader';
import { isTouchOnlyDevice } from './deviceSupport';
import { computeFittedViewport } from './viewportFit';

export interface ShellController {
  dispatch(event: EngineEvent): void;
  getState(): EngineState;
}

const APP_TITLE = 'Marathon94';

interface NavigatorKeyboardLock {
  lock(keyCodes?: readonly string[]): Promise<void>;
  unlock(): void;
}

function getNavigatorKeyboard(): NavigatorKeyboardLock | null {
  const nav = navigator as Navigator & { keyboard?: NavigatorKeyboardLock };
  return nav.keyboard && typeof nav.keyboard.lock === 'function' ? nav.keyboard : null;
}

const BUILTIN_SCENARIO_IDS: readonly BuiltinScenarioId[] = [
  'classic-marathon',
  'marathon-2',
  'marathon-infinity',
];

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

function guardCanvasPointerLock(canvas: HTMLCanvasElement): void {
  if (typeof canvas.requestPointerLock !== 'function') {
    return;
  }
  const original = canvas.requestPointerLock.bind(canvas) as (
    ...args: unknown[]
  ) => unknown;
  canvas.requestPointerLock = (...args: unknown[]): Promise<void> => {
    try {
      return Promise.resolve(original(...args)).then(
        () => undefined,
        () => undefined,
      );
    } catch {
      return Promise.resolve();
    }
  };
}

function triggerZipDownload(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export function mountPlayerShell(
  container: HTMLElement,
  cache: ScenarioCacheStore = new IndexedDbScenarioCache(),
): ShellController {
  let state: EngineState = createInitialEngineState();
  let activeModule: AlephOneModule | null = null;
  let activeLaunchId: BuiltinScenarioId | null = null;
  let audioContext: AudioContext | null = null;
  let pointerLocked = false;
  let aimUnlockPromptVisible = false;
  let aimPromptTimer: number | null = null;
  let controlsOpen = false;
  let savesOpen = false;
  let savesStatusText = '';
  let savesStatusError = false;
  let savesBusy = false;
  let dragDepth = 0;
  const touchOnly = isTouchOnlyDevice();

  lockDocumentTitle(APP_TITLE);

  container.innerHTML = `
    <div class="m94-root">
      <header class="m94-bar">
        <button type="button" class="m94-brand" data-action="home" aria-label="${APP_TITLE} home">
          <svg class="m94-mark" viewBox="0 0 64 64" aria-hidden="true">
            <polygon
              points="6,10 58,10 32,55"
              fill="none"
              stroke="currentColor"
              stroke-width="4.5"
              stroke-linejoin="miter"
            />
            <circle cx="23" cy="20" r="4.6" fill="currentColor" />
            <circle cx="41" cy="20" r="4.6" fill="currentColor" />
            <circle cx="32" cy="35.5" r="4.6" fill="currentColor" />
          </svg>
          <span>${APP_TITLE.toUpperCase()}</span>
        </button>
        <nav class="m94-nav" aria-label="Player actions">
          <button type="button" class="m94-link" data-action="controls">Controls</button>
          <button type="button" class="m94-link" data-action="saves">Saves</button>
          <label class="m94-link" data-role="load-scenario-trigger">
            Load Scenario
            <input type="file" accept=".zip" hidden data-role="file-input" />
          </label>
          <button type="button" class="m94-link" data-action="fullscreen">Fullscreen</button>
        </nav>
      </header>

      <main class="m94-stage" data-role="stage">
        <canvas
          id="canvas"
          class="m94-canvas"
          width="640"
          height="480"
          tabindex="0"
          aria-label="Marathon Trilogy game screen"
        ></canvas>

        <section class="m94-launch" data-role="launch-overlay">
          <div class="m94-launch-inner">
            <div class="m94-touch-notice" data-role="touch-notice" role="note" hidden>
              <p class="m94-touch-title">DESKTOP BROWSER REQUIRED</p>
              <p class="m94-touch-copy">
                ${APP_TITLE} runs the original 1994-1996 Marathon Trilogy in WebAssembly with Pointer Lock mouselook. Open marathon94.jdimarco.com on a desktop or laptop browser to play.
              </p>
            </div>
            <div class="m94-trilogy" role="list" aria-label="Marathon trilogy">
              <article class="m94-game m94-game-m1" data-scenario-row="classic-marathon" role="listitem">
                <div class="m94-game-row">
                  <div class="m94-game-left">
                    <div class="m94-emblem" aria-hidden="true">
                      <span class="m94-numeral">I</span>
                    </div>
                    <div class="m94-game-meta">
                      <h1 class="m94-game-title">MARATHON</h1>
                      <p class="m94-game-year">1994</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="m94-play"
                    data-action="launch"
                    data-scenario="classic-marathon"
                  >
                    <span class="m94-play-glyph" aria-hidden="true">▸</span>
                    <span class="m94-play-label" data-role="play-label">PLAY</span>
                  </button>
                </div>

                <div class="m94-progress" data-role="progress" data-scenario="classic-marathon" hidden>
                  <div class="m94-progress-track">
                    <div class="m94-progress-fill" data-role="progress-fill"></div>
                  </div>
                  <p class="m94-progress-label" data-role="progress-label"></p>
                </div>
              </article>

              <article class="m94-game m94-game-m2" data-scenario-row="marathon-2" role="listitem">
                <div class="m94-game-row">
                  <div class="m94-game-left">
                    <div class="m94-emblem" aria-hidden="true">
                      <span class="m94-numeral">II</span>
                    </div>
                    <div class="m94-game-meta">
                      <h2 class="m94-game-title">MARATHON 2: DURANDAL</h2>
                      <p class="m94-game-year">1995</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="m94-play"
                    data-action="launch"
                    data-scenario="marathon-2"
                  >
                    <span class="m94-play-glyph" aria-hidden="true">▸</span>
                    <span class="m94-play-label" data-role="play-label">PLAY</span>
                  </button>
                </div>

                <div class="m94-progress" data-role="progress" data-scenario="marathon-2" hidden>
                  <div class="m94-progress-track">
                    <div class="m94-progress-fill" data-role="progress-fill"></div>
                  </div>
                  <p class="m94-progress-label" data-role="progress-label"></p>
                </div>
              </article>

              <article class="m94-game m94-game-m3" data-scenario-row="marathon-infinity" role="listitem">
                <div class="m94-game-row">
                  <div class="m94-game-left">
                    <div class="m94-emblem" aria-hidden="true">
                      <svg class="m94-infinity" viewBox="0 0 64 32" fill="none">
                        <path
                          d="M18.5 7C12.2 7 7 11.1 7 16C7 20.9 12.2 25 18.5 25C25.5 25 38.5 7 45.5 7C51.8 7 57 11.1 57 16C57 20.9 51.8 25 45.5 25C38.5 25 25.5 7 18.5 7Z"
                          stroke="currentColor"
                          stroke-width="4"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </div>
                    <div class="m94-game-meta">
                      <h2 class="m94-game-title">MARATHON INFINITY</h2>
                      <p class="m94-game-year">1996</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="m94-play"
                    data-action="launch"
                    data-scenario="marathon-infinity"
                  >
                    <span class="m94-play-glyph" aria-hidden="true">▸</span>
                    <span class="m94-play-label" data-role="play-label">PLAY</span>
                  </button>
                </div>

                <div class="m94-progress" data-role="progress" data-scenario="marathon-infinity" hidden>
                  <div class="m94-progress-track">
                    <div class="m94-progress-fill" data-role="progress-fill"></div>
                  </div>
                  <p class="m94-progress-label" data-role="progress-label"></p>
                </div>
              </article>
            </div>

            <p class="m94-error" data-role="error-text" hidden></p>
          </div>
        </section>

        <aside class="m94-drawer" data-role="controls-drawer" hidden>
          <div class="m94-drawer-head">
            <span>CONTROLS</span>
            <button type="button" class="m94-link" data-action="close-controls">Close</button>
          </div>
          <dl class="m94-keys m94-keys-featured">
            <div><dt>Tab</dt><dd>Doors, Switches &amp; Terminals</dd></div>
            <div><dt>M (- / =)</dt><dd>Overlay Map (Zoom)</dd></div>
            <div><dt>Esc</dt><dd>Exit Terminal / Pause</dd></div>
          </dl>
          <dl class="m94-keys">
            <div><dt>W A S D</dt><dd>Move &amp; Strafe (Always Run)</dd></div>
            <div><dt>Mouse</dt><dd>Look &amp; Aim</dd></div>
            <div><dt>Left Click / Space</dt><dd>Primary Fire</dd></div>
            <div><dt>Right Click / Shift</dt><dd>Secondary Fire</dd></div>
            <div><dt>Left Ctrl</dt><dd>Hold to Walk / Swim</dd></div>
            <div><dt>Backspace</dt><dd>Exit Terminal (Keep Mouse Lock)</dd></div>
            <div><dt>F / R / Scroll</dt><dd>Prev / Next Weapon</dd></div>
            <div><dt>Q / E</dt><dd>Glance Left / Right</dd></div>
            <div><dt>V</dt><dd>Recenter View</dd></div>
            <div><dt>[ / ]</dt><dd>Inventory Left / Right</dd></div>
            <div><dt>, / .</dt><dd>Volume Down / Up</dd></div>
            <div><dt>F8 / /</dt><dd>Crosshair / FPS Counter</dd></div>
            <div><dt>P (Main Menu)</dt><dd>Preferences, Gamma &amp; Rebind</dd></div>
          </dl>
          <p class="m94-drawer-note">
            The Marathon trilogy has no jump, crouch, or manual reload (weapons reload automatically when empty).
          </p>
        </aside>

        <aside class="m94-drawer" data-role="saves-drawer" hidden>
          <div class="m94-drawer-head">
            <span>SAVES</span>
            <button type="button" class="m94-link" data-action="close-saves">Close</button>
          </div>
          <p class="m94-saves-copy">
            Pattern Buffer saves are stored locally per game in this browser. Export a .zip backup to keep or transfer progress across browsers.
          </p>
          <div class="m94-saves-actions">
            <button type="button" class="m94-drawer-btn" data-action="export-saves">
              Export Saves (.zip)
            </button>
            <label class="m94-drawer-btn" data-role="import-saves-trigger">
              Import Saves (.zip)
              <input type="file" accept=".zip" hidden data-role="import-saves-input" />
            </label>
          </div>
          <p class="m94-drawer-status" data-role="saves-status" hidden></p>
        </aside>

        <div class="m94-aim-pill" data-role="aim-pill" hidden>
          AIM UNLOCKED · CLICK OR PRESS A KEY TO RESUME
        </div>

        <div class="m94-drop-cover" data-role="drop-cover" hidden>
          <span>DROP SCENARIO .ZIP TO PLAY</span>
        </div>
      </main>

      <footer class="m94-footer">
        <span>
          UNOFFICIAL BROWSER PORT · NOT AFFILIATED WITH BUNGIE · POWERED BY
          <a href="https://alephone.lhowon.org/" target="_blank" rel="noopener noreferrer">ALEPH ONE</a>
          ·
          <a href="https://github.com/jackdimarco/marathon94" target="_blank" rel="noopener noreferrer">SOURCE (GPL-3.0)</a>
        </span>
      </footer>
    </div>
  `;

  const stageEl = requireElement(container, '[data-role="stage"]', HTMLElement);
  const canvasEl = requireElement(container, '#canvas', HTMLCanvasElement);
  const homeBtn = requireElement(container, '[data-action="home"]', HTMLButtonElement);
  const launchOverlayEl = requireElement(container, '[data-role="launch-overlay"]', HTMLElement);
  const touchNoticeEl = requireElement(container, '[data-role="touch-notice"]', HTMLElement);
  const loadScenarioTriggerEl = requireElement(
    container,
    '[data-role="load-scenario-trigger"]',
    HTMLElement,
  );
  const errorTextEl = requireElement(container, '[data-role="error-text"]', HTMLElement);

  const rowControls = new Map<
    BuiltinScenarioId,
    {
      readonly button: HTMLButtonElement;
      readonly buttonLabel: HTMLElement;
      readonly progress: HTMLElement;
      readonly fill: HTMLElement;
      readonly label: HTMLElement;
    }
  >();

  for (const scenarioId of BUILTIN_SCENARIO_IDS) {
    const rowEl = requireElement(
      container,
      `[data-scenario-row="${scenarioId}"]`,
      HTMLElement,
    );
    rowControls.set(scenarioId, {
      button: requireElement(rowEl, '[data-action="launch"]', HTMLButtonElement),
      buttonLabel: requireElement(rowEl, '[data-role="play-label"]', HTMLElement),
      progress: requireElement(rowEl, '[data-role="progress"]', HTMLElement),
      fill: requireElement(rowEl, '[data-role="progress-fill"]', HTMLElement),
      label: requireElement(rowEl, '[data-role="progress-label"]', HTMLElement),
    });
  }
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
  const savesBtn = requireElement(container, '[data-action="saves"]', HTMLButtonElement);
  const closeSavesBtn = requireElement(
    container,
    '[data-action="close-saves"]',
    HTMLButtonElement,
  );
  const savesDrawerEl = requireElement(container, '[data-role="saves-drawer"]', HTMLElement);
  const exportSavesBtn = requireElement(
    container,
    '[data-action="export-saves"]',
    HTMLButtonElement,
  );
  const importSavesInputEl = requireElement(
    container,
    '[data-role="import-saves-input"]',
    HTMLInputElement,
  );
  const savesStatusEl = requireElement(container, '[data-role="saves-status"]', HTMLElement);
  const fullscreenBtn = requireElement(
    container,
    '[data-action="fullscreen"]',
    HTMLButtonElement,
  );
  const fileInputEl = requireElement(container, '[data-role="file-input"]', HTMLInputElement);
  const aimPillEl = requireElement(container, '[data-role="aim-pill"]', HTMLElement);
  const dropCoverEl = requireElement(container, '[data-role="drop-cover"]', HTMLElement);

  guardCanvasPointerLock(canvasEl);

  function syncCanvasViewport(): void {
    const stageWidth = stageEl.clientWidth;
    const stageHeight = stageEl.clientHeight;
    const fitted = computeFittedViewport(
      stageWidth,
      stageHeight,
      canvasEl.width,
      canvasEl.height,
      0,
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
    syncCanvasViewport();
  });
  stageResizeObserver.observe(stageEl);

  const canvasAttributeObserver = new MutationObserver(() => {
    syncCanvasViewport();
  });
  canvasAttributeObserver.observe(canvasEl, {
    attributes: true,
    attributeFilter: ['width', 'height', 'style'],
  });

  window.addEventListener('resize', () => {
    syncCanvasViewport();
  });

  document.addEventListener('fullscreenchange', () => {
    syncCanvasViewport();
    const keyboard = getNavigatorKeyboard();
    if (!keyboard) {
      return;
    }
    if (document.fullscreenElement === stageEl) {
      void keyboard.lock(['Escape']).catch(() => undefined);
    } else {
      keyboard.unlock();
    }
  });

  syncCanvasViewport();

  function render(): void {
    const busy = state.phase === 'loading-assets' || state.phase === 'booting';
    const running = state.phase === 'running' || state.phase === 'paused';

    launchOverlayEl.hidden = running;
    touchNoticeEl.hidden = !touchOnly;
    savesBtn.hidden = touchOnly;
    loadScenarioTriggerEl.hidden = touchOnly || busy || running || activeModule !== null;
    fullscreenBtn.hidden = touchOnly;

    const progressPct =
      state.phase === 'loading-assets'
        ? state.totalBytes > 0
          ? Math.min(100, Math.round((state.loadedBytes / state.totalBytes) * 100))
          : 0
        : state.phase === 'booting'
          ? 100
          : 0;

    const progressText =
      state.phase === 'loading-assets'
        ? state.totalBytes > 0
          ? `LOADING ${formatBytes(state.loadedBytes)} / ${formatBytes(state.totalBytes)}`
          : 'LOADING...'
        : state.phase === 'booting'
          ? 'STARTING...'
          : '';

    for (const [scenarioId, controls] of rowControls) {
      const isSelected = activeLaunchId === scenarioId;
      controls.button.disabled = busy || touchOnly;
      controls.button.hidden = busy && isSelected;
      controls.buttonLabel.textContent = touchOnly
        ? 'DESKTOP'
        : state.phase === 'error' && isSelected
          ? 'RETRY'
          : 'PLAY';
      controls.progress.hidden = !(busy && isSelected);
      if (busy && isSelected) {
        controls.fill.style.width = `${String(progressPct)}%`;
        controls.label.textContent = progressText;
      }
    }

    errorTextEl.hidden = state.phase !== 'error';
    errorTextEl.textContent = state.phase === 'error' ? state.message : '';

    controlsDrawerEl.hidden = !controlsOpen;
    savesDrawerEl.hidden = !savesOpen;
    exportSavesBtn.disabled = savesBusy;
    importSavesInputEl.disabled = savesBusy;
    savesStatusEl.hidden = savesStatusText.length === 0;
    savesStatusEl.textContent = savesStatusText;
    savesStatusEl.classList.toggle('is-error', savesStatusError);
    aimPillEl.hidden = !(
      aimUnlockPromptVisible &&
      !pointerLocked &&
      !controlsOpen &&
      !savesOpen &&
      state.phase === 'running'
    );
  }

  function canAcceptScenarioDrop(): boolean {
    const busy = state.phase === 'loading-assets' || state.phase === 'booting';
    const running = state.phase === 'running' || state.phase === 'paused';
    return !touchOnly && !busy && !running && activeModule === null;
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
    if (!canAcceptScenarioDrop()) {
      return;
    }

    activeLaunchId = null;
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
      const entries = await extractScenarioArchive(archiveBytes);
      audioContext ??= createUnlockedAudioContext();
      const module = await loadAlephOneModule(canvasEl, {
        audioContext,
        onLog: (line) => {
          console.info(`[marathon94] ${line}`);
        },
        onErrorLog: (line) => {
          console.warn(`[marathon94] ${line}`);
        },
      });

      writeExtractedScenarioToVfs(module.FS, entries, SCENARIO_VFS_DIR);
      activeModule = module;

      dispatch({ type: 'ENGINE_BOOTED', pointerLocked: false });
      canvasEl.focus();
      module.callMain([SCENARIO_VFS_DIR]);
    } catch (error) {
      activeModule = null;
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to start the game.';
      dispatch({ type: 'FAIL', message, recoverable: true });
    }
  }

  async function launchBuiltinScenario(scenarioId: BuiltinScenarioId): Promise<void> {
    if (activeModule) {
      return;
    }

    const spec = TRILOGY_SCENARIOS[scenarioId];
    activeLaunchId = scenarioId;
    dispatch({
      type: 'LOAD_SCENARIO',
      scenario: {
        id: spec.id,
        title: spec.title,
        archiveName: spec.archiveName,
        byteLength: 0,
      },
    });
    audioContext ??= createUnlockedAudioContext();

    try {
      const archiveBytes = await loadBuiltinScenarioBytes(
        spec,
        cache,
        (loadedBytes, totalBytes) => {
          dispatch({ type: 'ASSET_PROGRESS', loadedBytes, totalBytes });
        },
      );
      dispatch({ type: 'ASSETS_READY' });

      const entries = await extractScenarioArchive(archiveBytes);
      const module = await loadAlephOneModule(canvasEl, {
        audioContext,
        onLog: (line) => {
          console.info(`[marathon94] ${line}`);
        },
        onErrorLog: (line) => {
          console.warn(`[marathon94] ${line}`);
        },
      });

      writeExtractedScenarioToVfs(module.FS, entries, spec.vfsDir);
      activeModule = module;

      dispatch({ type: 'ENGINE_BOOTED', pointerLocked: false });
      canvasEl.focus();
      module.callMain([spec.vfsDir]);
    } catch (error) {
      activeModule = null;
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to start the game.';
      dispatch({ type: 'FAIL', message, recoverable: true });
    }
  }

  async function handleDroppedFile(file: File): Promise<void> {
    if (!canAcceptScenarioDrop()) {
      return;
    }
    audioContext ??= createUnlockedAudioContext();
    resumeAudioContext(audioContext);

    const validation = validateScenarioDrop(file.name, file.size);
    if (!validation.ok) {
      dispatch({ type: 'FAIL', message: validation.reason, recoverable: true });
      return;
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    await bootWithScenarioBytes(bytes, validation.sanitizedName, validation.sanitizedName);
  }

  async function returnToLandingPage(): Promise<void> {
    if (!activeModule && state.phase === 'idle') {
      return;
    }
    if (document.pointerLockElement === canvasEl) {
      document.exitPointerLock();
    }
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    }
    if (activeModule) {
      await flushPersistentHome(activeModule).catch(() => undefined);
    }
    window.location.reload();
  }

  homeBtn.addEventListener('click', () => {
    void returnToLandingPage();
  });

  window.addEventListener('aleph94:quit', () => {
    void returnToLandingPage();
  });

  window.addEventListener('aleph94:flush', () => {
    if (activeModule) {
      void flushPersistentHome(activeModule).catch(() => undefined);
    }
  });

  for (const [scenarioId, controls] of rowControls) {
    controls.button.addEventListener('click', () => {
      if (touchOnly) {
        return;
      }
      audioContext ??= createUnlockedAudioContext();
      resumeAudioContext(audioContext);
      void launchBuiltinScenario(scenarioId);
    });
  }

  function clearAimPromptTimer(): void {
    if (aimPromptTimer !== null) {
      window.clearTimeout(aimPromptTimer);
      aimPromptTimer = null;
    }
  }

  function syncAimPromptVisibility(): void {
    if (
      aimUnlockPromptVisible &&
      (pointerLocked || activeModule?._aleph94_wants_pointer_lock?.() !== 1)
    ) {
      aimUnlockPromptVisible = false;
      render();
    }
  }

  function tryAcquirePointerLock(): void {
    syncAimPromptVisibility();
    if (
      !controlsOpen &&
      !savesOpen &&
      state.phase === 'running' &&
      activeModule?._aleph94_wants_pointer_lock?.() === 1 &&
      document.pointerLockElement !== canvasEl
    ) {
      void Promise.resolve(canvasEl.requestPointerLock()).catch(() => undefined);
    }
  }

  canvasEl.addEventListener('mousedown', () => {
    resumeAudioContext(audioContext ?? activeModule?.SDL2?.audioContext);
    tryAcquirePointerLock();
  });

  canvasEl.addEventListener('mouseup', () => {
    tryAcquirePointerLock();
  });

  window.addEventListener('keydown', (event) => {
    resumeAudioContext(audioContext ?? activeModule?.SDL2?.audioContext);
    if (event.key === 'Escape') {
      clearAimPromptTimer();
      if (aimUnlockPromptVisible) {
        aimUnlockPromptVisible = false;
        render();
      }
      return;
    }
    const shouldSkipLockKey =
      event.altKey ||
      event.metaKey ||
      (event.ctrlKey && event.key !== 'Control');
    if (!shouldSkipLockKey) {
      tryAcquirePointerLock();
    }
  });

  document.addEventListener('pointerlockchange', () => {
    const isLocked = document.pointerLockElement === canvasEl;
    const wasLocked = pointerLocked;
    pointerLocked = isLocked;
    activeModule?._aleph94_set_pointer_locked?.(isLocked ? 1 : 0);

    clearAimPromptTimer();
    if (isLocked) {
      if (aimUnlockPromptVisible) {
        aimUnlockPromptVisible = false;
        render();
      }
      return;
    }

    if (wasLocked && state.phase === 'running') {
      activeModule?._aleph94_request_pause_prompt?.();
      aimPromptTimer = window.setTimeout(() => {
        aimPromptTimer = null;
        if (
          !pointerLocked &&
          state.phase === 'running' &&
          activeModule?._aleph94_wants_pointer_lock?.() === 1
        ) {
          aimUnlockPromptVisible = true;
          render();
        }
      }, 80);
    }
  });

  controlsBtn.addEventListener('click', () => {
    controlsOpen = !controlsOpen;
    if (controlsOpen) {
      savesOpen = false;
    }
    render();
  });

  closeControlsBtn.addEventListener('click', () => {
    controlsOpen = false;
    render();
  });

  savesBtn.addEventListener('click', () => {
    savesOpen = !savesOpen;
    if (savesOpen) {
      controlsOpen = false;
      savesStatusText = '';
      savesStatusError = false;
    }
    render();
  });

  closeSavesBtn.addEventListener('click', () => {
    savesOpen = false;
    render();
  });

  exportSavesBtn.addEventListener('click', () => {
    if (savesBusy) {
      return;
    }
    savesBusy = true;
    savesStatusError = false;
    savesStatusText = 'EXPORTING SAVES...';
    render();

    void exportSavesArchive(activeModule)
      .then((result) => {
        if (result.fileCount === 0) {
          savesStatusText = 'NO SAVES FOUND YET. SAVE AT A PATTERN BUFFER IN-GAME FIRST.';
          savesStatusError = false;
          return;
        }
        triggerZipDownload(result.bytes, result.filename);
        const noun = result.fileCount === 1 ? 'SAVE FILE' : 'SAVE FILES';
        savesStatusText = `EXPORTED ${String(result.fileCount)} ${noun}.`;
        savesStatusError = false;
      })
      .catch((error: unknown) => {
        savesStatusText =
          error instanceof Error ? error.message : 'Unable to export saves.';
        savesStatusError = true;
      })
      .finally(() => {
        savesBusy = false;
        render();
      });
  });

  importSavesInputEl.addEventListener('change', () => {
    const selected = importSavesInputEl.files?.[0];
    importSavesInputEl.value = '';
    if (!selected || savesBusy) {
      return;
    }
    savesBusy = true;
    savesStatusError = false;
    savesStatusText = 'IMPORTING SAVES...';
    render();

    void selected
      .arrayBuffer()
      .then((buffer) => importSavesArchive(new Uint8Array(buffer), activeModule))
      .then((result) => {
        const noun = result.fileCount === 1 ? 'SAVE FILE' : 'SAVE FILES';
        savesStatusText = `IMPORTED ${String(result.fileCount)} ${noun}.`;
        savesStatusError = false;
      })
      .catch((error: unknown) => {
        savesStatusText =
          error instanceof Error ? error.message : 'Unable to import saves.';
        savesStatusError = true;
      })
      .finally(() => {
        savesBusy = false;
        render();
      });
  });

  fullscreenBtn.addEventListener('click', () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void stageEl.requestFullscreen().catch(() => undefined);
    }
  });

  fileInputEl.addEventListener('change', () => {
    const selected = fileInputEl.files?.[0];
    fileInputEl.value = '';
    if (selected && canAcceptScenarioDrop()) {
      void handleDroppedFile(selected);
    }
  });

  window.addEventListener('dragenter', (event) => {
    if (!canAcceptScenarioDrop() || !event.dataTransfer?.types.includes('Files')) {
      return;
    }
    dragDepth += 1;
    dropCoverEl.hidden = false;
  });

  window.addEventListener('dragover', (event) => {
    if (canAcceptScenarioDrop() && event.dataTransfer?.types.includes('Files')) {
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
    if (!canAcceptScenarioDrop()) {
      dragDepth = 0;
      dropCoverEl.hidden = true;
      return;
    }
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
