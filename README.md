<h1>
  <img src="web/public/favicon.svg" alt="Aleph94" width="32" height="32" align="absmiddle" />
  Aleph94
</h1>

Bungie's original Marathon trilogy in the browser, powered by Aleph One, WebAssembly, and WebGL2.

[![CI](https://img.shields.io/github/actions/workflow/status/jackdimarco/aleph94/ci.yml?branch=main&label=CI)](https://github.com/jackdimarco/aleph94/actions/workflows/ci.yml) ![WebAssembly](https://img.shields.io/badge/WebAssembly-Emscripten-654FF0?logo=webassembly&logoColor=white) ![WebGL2](https://img.shields.io/badge/Renderer-WebGL2-990000?logo=webgl&logoColor=white) ![TypeScript 5.8](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

<img src="docs/gameplay.webp" alt="Marathon running in Aleph94" width="800" />

## About

Aleph94 brings *Marathon* (1994), *Marathon 2: Durandal* (1995), and *Marathon Infinity* (1996) to desktop browsers, with drag-and-drop `.zip` support for custom scenarios.

Games boot into 1080p widescreen with the Enhanced HUD, overlay map, modern mouse look, and local saves stored in the browser.

## How It Works

Upstream Aleph One (`vendor/alephone`) stays pinned as a git submodule, with browser-specific patches kept separate in `engine/patches/`. A Docker build compiles the C++ engine to WebAssembly, and a TypeScript frontend (`web/`) handles asset loading, Pointer Lock, and local saves:

```mermaid
flowchart LR
    Engine["Aleph One (C++) + Patches"] --> Wasm["Emscripten WASM + WebGL2"]
    Wasm --> R2["Cloudflare R2 (WASM + Game Zips)"]
    R2 --> Web["TypeScript UI (Cloudflare Pages)"]
    Web <--> IDB["IndexedDB (Cache + Saves)"]
```

### Engine and WebAssembly

Desktop-only dependencies (video export, voice chat, metaserver networking) are stripped during the Emscripten build, while static OpenAL-Soft and `libsndfile` handle Web Audio playback. Emscripten Asyncify adapts Aleph One's blocking main loop and screen fades so they yield cleanly to the browser without freezing the tab.

### WebGL2 Rendering

Aleph One's hardware renderer targets desktop OpenGL, so the build links `gl4es` to translate it to WebGL2. Post-processing shaders (gamma, blur, bloom) and font rendering are adapted for WebGL2, replacing OpenGL 1.1 display lists with direct textured quads so on-screen messages and FPS overlays never interfere with the widescreen Lua HUD.

### Browser Input

First-person aiming uses browser Pointer Lock with mouse deltas gated to active gameplay. Because browsers reserve `Esc` to exit Pointer Lock in windowed mode, engine hooks route that unlock to close open terminals on the first press and open the pause prompt on the second, bind `Backspace` to exit terminals without losing mouse lock, and suppress held terminal keys across the exit tick so finishing a terminal with `Space` does not fire a shot. In Fullscreen on Chromium browsers, `Escape` is locked so quick taps go straight to the game.

### Hosting and Persistence

The TypeScript UI is a small static bundle on Cloudflare Pages, while the compiled WebAssembly binary (~16 MB, ~4 MB compressed) and trilogy archives (~25 to 30 MB each) live on Cloudflare R2 and cache in IndexedDB after the first load. Pattern Buffer saves flush straight to IndexedDB so progress persists across reloads.

## Running Locally

Requires Node.js 24+ and Docker Desktop:

```bash
git submodule update --init --recursive
npm --prefix web install
npm run engine:build
npm run scenario:fetch
npm run dev
```

Then open `http://127.0.0.1:5173`. Run `npm run verify` to typecheck, lint, test, and build the web app.

## License

Engine and port code are licensed under **GPL-3.0-only**, matching Aleph One. See [LICENSE](LICENSE).

Marathon Trilogy game data is freeware distributed by the Aleph One project, while Bungie retains copyright on the original assets. No game archives or compiled binaries are committed to this repo; `npm run scenario:fetch` downloads the official freeware archives from Aleph One's release.
