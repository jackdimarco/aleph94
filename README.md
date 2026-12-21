# aleph94

Play Bungie's 1994-1996 **Marathon Trilogy** (*Marathon*, *Marathon 2: Durandal*, and *Marathon Infinity*) directly in a desktop browser at **[aleph94.com](https://aleph94.com)**, powered by a WebGL2 + WebAssembly port of **Aleph One** and a zero-framework TypeScript player shell.

*Unofficial open-source browser port powered by Aleph One. Not affiliated with Bungie, Inc.*

## Features

- **Full Marathon Trilogy + Custom Scenarios:** One-click launch for *Marathon* (1994), *Marathon 2: Durandal* (1995), and *Marathon Infinity* (1996), plus drag-and-drop `.zip` loading for community scenarios.
- **WebGL2 Shader Renderer:** Hardware-accelerated OpenGL 2.1 -> WebGL2 rendering via static `gl4es`, with ported GLSL ES `GL_TEXTURE_2D` post-processing (`gamma`, `blur`, `bloom`), 3D perspective, anisotropic filtering, transparent liquids, and direct textured-quad font rendering.
- **Playable Out of the Box:** Pre-configured 1080p widescreen Enhanced HUD (`90°` FOV), Overlay Map, Always Run (`Left Ctrl` to walk), Auto-Recenter View Off, calibrated `0.150` mouse sensitivity, and instant Pattern Buffer save persistence to browser IndexedDB.
- **Browser-Native Input Ergonomics:** Seamless Pointer Lock mouselook, Fullscreen `Escape` locking, `Backspace` terminal exit without breaking Pointer Lock, held-key suppression across terminal exit ticks (so `Space` never fires an accidental shot), and in-menu `Quit` returning cleanly to the trilogy launcher.

## Architecture

`aleph94` separates pinned upstream Aleph One source from browser-specific C++ patches and the TypeScript web shell so every engine change stays auditable and reproducible:

```text
aleph94/
├── vendor/alephone/     Pinned upstream Aleph One 1.11.1 submodule (GPLv3)
├── engine/
│   ├── Dockerfile       Reproducible Emscripten 3.1.74 + static sysroot toolchain
│   ├── build.sh         Applies patches 0001-0008 and builds release/dev WASM
│   └── patches/         Minimal tracked diffs against upstream Aleph One
├── web/                 Strict TypeScript + Vite player shell (IDBFS, scenario cache, UI)
└── scripts/             Verification gate and freeware scenario fetcher
```

### Engine Patch Stack (`engine/patches/`)

| Patch | Purpose |
| :--- | :--- |
| `0001-emscripten-browser-loop-and-defaults` | Cooperative `emscripten_sleep()` main loop and browser filesystem/default setup |
| `0002-emscripten-pointer-lock-and-pause` | Pointer Lock gating on mouse deltas/buttons and browser pause-prompt hook |
| `0003-emscripten-browser-defaults-and-graphics-prefs` | Browser-friendly graphics/audio defaults and 16:9 mode table |
| `0004-emscripten-asyncify-sleep-and-menu-click` | Asyncify-safe fades/sleeps, menu click responsiveness, and `aleph94:quit` dispatch |
| `0005-emscripten-webgl2-shader-renderer` | Static `gl4es` WebGL2 integration, `sampler2DRect` -> `sampler2D` FBO shader port, and safe Software/OpenGL reload guard |
| `0006-emscripten-1080p-and-widescreen-defaults` | 1080p default mode, Overlay Map on, Always Run + Auto-Recenter Off defaults |
| `0007-emscripten-terminal-exit-and-input-guard` | 1st-`Esc` & `Backspace` terminal exit, post-terminal held-key guard, `dialog::start()` Pointer Lock release, `0.150` default sensitivity, and instant Pattern Buffer `aleph94:flush` |
| `0008-emscripten-direct-font-rendering` | Replaces OpenGL 1.1 display-list font rendering (`glNewList` / `glCallList`) with direct textured quads so on-screen text (`Game saved`, FPS, position) never disrupts the Lua HUD |

### Key Technical Tradeoffs

1. **Aleph One to WebAssembly vs. Clean-Room Rewrite:** Rewriting Marathon's 2.5D convex-polygon portal renderer is tractable, but accurately reproducing three full games of 1994-1996 physics, platform state machines, terminals, and enemy AI is a multi-month maintenance trap. Compiling a stripped-down Aleph One to WASM preserves 100% authentic gameplay while focusing engineering effort on WebGL2 shaders, browser input, and storage.
2. **Dependency Diet + Static OpenAL-Soft Loopback:** Desktop-only libraries (FFmpeg, Speex, libcurl, MiniUPnP, libvpx/matroska, `SDL2_net`) are stripped at configure time. The Docker sysroot builds static OpenAL-Soft (loopback renderer only) piped into SDL2 Web Audio alongside static `libsndfile` (`FLAC`/`Opus`/`Ogg Vorbis`), `Boost::Filesystem`, and `gl4es`.
3. **Static App on Cloudflare Pages + Large Assets on Cloudflare R2:** The Vite web shell is ~45 KB, while the compiled WASM binary and three trilogy archives total ~95 MB and are intentionally gitignored. Hosting the web shell on Cloudflare Pages and serving `alephone.wasm` + scenario `.zip` files from an R2 custom domain keeps Git deploys fast (~10s), avoids per-file Pages limits (25 MiB), and eliminates egress/bandwidth caps.
4. **Honest Desktop-Only Requirement:** Rather than layering virtual touch joysticks over an authentic mouse-and-keyboard FPS, coarse-pointer touch-only devices receive a clear notice while touchscreen laptops with fine pointers retain full access.

## Local Quickstart

### Prerequisites
- Node.js 24+ and npm
- Docker Desktop (for compiling the Aleph One WebAssembly binary)

### Build, Fetch Trilogy Data, and Run Locally

```bash
git submodule update --init --recursive
npm --prefix web install
npm run engine:build
npm run scenario:fetch
npm run dev
```

`engine/build.sh` defaults to release mode (`BUILD_MODE=release`, `-O3 -sASSERTIONS=0`). Pass `BUILD_MODE=dev` to Docker for `-O2 -sASSERTIONS=1` debugging builds.

### Verification Gate

```bash
npm run verify
```

Runs `tsc --noEmit`, `eslint .`, the Vitest unit test suite, and `vite build`.

## Production Deployment (Cloudflare Pages + R2)

1. **Build release WASM and fetch trilogy archives locally:**
   ```bash
   npm run engine:build
   npm run scenario:fetch
   ```
2. **Upload runtime assets to a Cloudflare R2 bucket** (e.g., mapped to `https://assets.aleph94.com`) with `Cache-Control: public, max-age=31536000, immutable`:
   - `wasm/alephone.js` and `wasm/alephone.wasm`
   - `scenarios/Marathon-Data.zip`, `scenarios/Marathon2-Data.zip`, and `scenarios/MarathonInfinity-Data.zip`
3. **Configure R2 CORS** to allow `GET` and `HEAD` from `https://aleph94.com` (and `*.pages.dev` preview origins if desired), exposing `Content-Length`.
4. **Connect this GitHub repo to Cloudflare Pages:**
   - Root directory: `web`
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variables:
     - `VITE_SCENARIO_BASE_URL=https://assets.aleph94.com/scenarios`
     - `VITE_WASM_BASE_URL=https://assets.aleph94.com/wasm`
     - `VITE_WASM_VERSION=<release-tag>` (bump whenever uploading a new `alephone.wasm`)

## Licensing & Assets

- **Engine & Port Code:** Licensed under the GNU General Public License v3.0 (`GPL-3.0-only`), matching Aleph One.
- **Game Assets:** Bungie's original Marathon Trilogy scenario data is freeware distributed by the Aleph One project, while Bungie retains copyright on the original assets. No game archives or compiled binaries are committed to this repository; `npm run scenario:fetch` downloads the official freeware archives directly from Aleph One's GitHub release.
