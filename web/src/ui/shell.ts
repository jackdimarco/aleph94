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
import {
  loadBuiltinScenarioBytes,
  mountScenarioArchiveIntoVfs,
  SCENARIO_VFS_DIR,
  TRILOGY_SCENARIOS,
} from '../storage/scenarioLoader';
import { isTouchOnlyDevice } from './deviceSupport';
import { computeFittedViewport } from './viewportFit';

export interface ShellController {
  dispatch(event: EngineEvent): void;
  getState(): EngineState;
}

const APP_TITLE = 'Aleph94';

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
  let dragDepth = 0;
  const touchOnly = isTouchOnlyDevice();

  lockDocumentTitle(APP_TITLE);

  container.innerHTML = `
    <div class="a94-root">
      <header class="a94-bar">
        <button type="button" class="a94-brand" data-action="home" aria-label="Aleph94 home">
          <svg class="a94-mark" viewBox="0 0 64 64" aria-hidden="true">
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
          <span>ALEPH94</span>
        </button>
        <nav class="a94-nav" aria-label="Player actions">
          <button type="button" class="a94-link" data-action="games" hidden>Games</button>
          <button type="button" class="a94-link" data-action="controls">Controls</button>
          <label class="a94-link" data-role="load-scenario-trigger">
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
          aria-label="Marathon Trilogy game screen"
        ></canvas>

        <section class="a94-launch" data-role="launch-overlay">
          <div class="a94-launch-inner">
            <div class="a94-touch-notice" data-role="touch-notice" role="note" hidden>
              <p class="a94-touch-title">DESKTOP BROWSER REQUIRED</p>
              <p class="a94-touch-copy">
                Aleph94 runs the original 1994-1996 Marathon Trilogy in WebAssembly with Pointer Lock mouselook. Open aleph94.com on a desktop or laptop browser to play.
              </p>
            </div>
            <div class="a94-trilogy" role="list" aria-label="Marathon trilogy">
              <article class="a94-game a94-game-m1" data-scenario-row="classic-marathon" role="listitem">
                <div class="a94-game-row">
                  <div class="a94-game-left">
                    <div class="a94-emblem" aria-hidden="true">
                      <span class="a94-numeral">I</span>
                    </div>
                    <div class="a94-game-meta">
                      <h1 class="a94-game-title">MARATHON</h1>
                      <p class="a94-game-year">1994</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="a94-play"
                    data-action="launch"
                    data-scenario="classic-marathon"
                  >
                    <span class="a94-play-glyph" aria-hidden="true">▸</span>
                    <span class="a94-play-label" data-role="play-label">PLAY</span>
                  </button>
                </div>

                <div class="a94-progress" data-role="progress" data-scenario="classic-marathon" hidden>
                  <div class="a94-progress-track">
                    <div class="a94-progress-fill" data-role="progress-fill"></div>
                  </div>
                  <p class="a94-progress-label" data-role="progress-label"></p>
                </div>
              </article>

              <article class="a94-game a94-game-m2" data-scenario-row="marathon-2" role="listitem">
                <div class="a94-game-row">
                  <div class="a94-game-left">
                    <div class="a94-emblem" aria-hidden="true">
                      <span class="a94-numeral">II</span>
                    </div>
                    <div class="a94-game-meta">
                      <h2 class="a94-game-title">MARATHON 2: DURANDAL</h2>
                      <p class="a94-game-year">1995</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="a94-play"
                    data-action="launch"
                    data-scenario="marathon-2"
                  >
                    <span class="a94-play-glyph" aria-hidden="true">▸</span>
                    <span class="a94-play-label" data-role="play-label">PLAY</span>
                  </button>
                </div>

                <div class="a94-progress" data-role="progress" data-scenario="marathon-2" hidden>
                  <div class="a94-progress-track">
                    <div class="a94-progress-fill" data-role="progress-fill"></div>
                  </div>
                  <p class="a94-progress-label" data-role="progress-label"></p>
                </div>
              </article>

              <article class="a94-game a94-game-m3" data-scenario-row="marathon-infinity" role="listitem">
                <div class="a94-game-row">
                  <div class="a94-game-left">
                    <div class="a94-emblem" aria-hidden="true">
                      <svg class="a94-infinity" viewBox="0 0 64 32" fill="none">
                        <path
                          d="M18.5 7C12.2 7 7 11.1 7 16C7 20.9 12.2 25 18.5 25C25.5 25 38.5 7 45.5 7C51.8 7 57 11.1 57 16C57 20.9 51.8 25 45.5 25C38.5 25 25.5 7 18.5 7Z"
                          stroke="currentColor"
                          stroke-width="4"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </div>
                    <div class="a94-game-meta">
                      <h2 class="a94-game-title">MARATHON INFINITY</h2>
                      <p class="a94-game-year">1996</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="a94-play"
                    data-action="launch"
                    data-scenario="marathon-infinity"
                  >
                    <span class="a94-play-glyph" aria-hidden="true">▸</span>
                    <span class="a94-play-label" data-role="play-label">PLAY</span>
                  </button>
                </div>

                <div class="a94-progress" data-role="progress" data-scenario="marathon-infinity" hidden>
                  <div class="a94-progress-track">
                    <div class="a94-progress-fill" data-role="progress-fill"></div>
                  </div>
                  <p class="a94-progress-label" data-role="progress-label"></p>
                </div>
              </article>
            </div>

            <p class="a94-error" data-role="error-text" hidden></p>
          </div>
        </section>

        <aside class="a94-drawer" data-role="controls-drawer" hidden>
          <div class="a94-drawer-head">
            <span>CONTROLS</span>
            <button type="button" class="a94-link" data-action="close-controls">Close</button>
          </div>
          <dl class="a94-keys a94-keys-featured">
            <div><dt>Tab</dt><dd>Doors, Switches &amp; Terminals</dd></div>
            <div><dt>M (- / =)</dt><dd>Overlay Map (Zoom)</dd></div>
            <div><dt>Esc</dt><dd>Exit Terminal / Pause</dd></div>
          </dl>
          <dl class="a94-keys">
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
          <p class="a94-drawer-note">
            The Marathon trilogy has no jump, crouch, or manual reload (weapons reload automatically when empty).
          </p>
        </aside>

        <div class="a94-aim-pill" data-role="aim-pill" hidden>
          AIM UNLOCKED · CLICK OR PRESS A KEY TO RESUME
        </div>

        <div class="a94-drop-cover" data-role="drop-cover" hidden>
          <span>DROP SCENARIO .ZIP TO PLAY</span>
        </div>
      </main>

      <footer class="a94-footer">
        <span>UNOFFICIAL BROWSER PORT POWERED BY ALEPH ONE · NOT AFFILIATED WITH BUNGIE</span>
      </footer>
    </div>
  `;

  const stageEl = requireElement(container, '[data-role="stage"]', HTMLElement);
  const canvasEl = requireElement(container, '#canvas', HTMLCanvasElement);
  const homeBtn = requireElement(container, '[data-action="home"]', HTMLButtonElement);
  const gamesBtn = requireElement(container, '[data-action="games"]', HTMLButtonElement);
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
  const fullscreenBtn = requireElement(
    container,
    '[data-action="fullscreen"]',
    HTMLButtonElement,
  );
  const fileInputEl = requireElement(container, '[data-role="file-input"]', HTMLInputElement);
  const aimPillEl = requireElement(container, '[data-role="aim-pill"]', HTMLElement);
  const dropCoverEl = requireElement(container, '[data-role="drop-cover"]', HTMLElement);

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
    gamesBtn.hidden = !running;
    touchNoticeEl.hidden = !touchOnly;
    loadScenarioTriggerEl.hidden = touchOnly;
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
    aimPillEl.hidden = !(
      aimUnlockPromptVisible &&
      !pointerLocked &&
      !controlsOpen &&
      state.phase === 'running'
    );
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
      audioContext ??= createUnlockedAudioContext();
      const module = await loadAlephOneModule(canvasEl, {
        audioContext,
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
      module.callMain([SCENARIO_VFS_DIR]);
    } catch (error) {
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

      const module = await loadAlephOneModule(canvasEl, {
        audioContext,
        onLog: (line) => {
          console.info(`[aleph94] ${line}`);
        },
        onErrorLog: (line) => {
          console.warn(`[aleph94] ${line}`);
        },
      });
      activeModule = module;

      await mountScenarioArchiveIntoVfs(module.FS, archiveBytes, spec.vfsDir);

      dispatch({ type: 'ENGINE_BOOTED', pointerLocked: false });
      canvasEl.focus();
      module.callMain([spec.vfsDir]);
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

  gamesBtn.addEventListener('click', () => {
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
