# marathon94

A high-performance WebAssembly browser port of Bungie's 1994 classic **Marathon** (`marathon94.com`), powered by a stripped-down **Aleph One** C++ engine and a zero-framework TypeScript web player.

## Architecture

`marathon94` separates upstream engine code from browser-specific engineering so every WebAssembly modification is auditable and reproducible:

```text
marathon94/
├── vendor/alephone/     Pinned upstream Aleph One submodule (GPLv3)
├── engine/              Reproducible Docker/Emscripten toolchain, minimal patches, default browser prefs
├── web/                 Strict TypeScript + Vite player shell (IndexedDB caching, saves, Pointer Lock)
└── scripts/             Single-command verification gate and automation helpers
```

### Key Technical Tradeoffs

1. **Aleph One to WebAssembly vs. Full Clean-Room Rewrite:** Rewriting Marathon's 2.5D convex-polygon portal renderer is tractable, but accurately reproducing 27 levels of 1994 physics, platform state machines, terminals, and enemy AI is a multi-month maintenance trap. Compiling a stripped-down Aleph One to WASM preserves 100% authentic gameplay while letting us focus on modern web performance, shaders, controls, and storage.
2. **Dependency Diet:** Desktop-only dependencies (FFmpeg film export, Speex voice chat, libcurl metaserver HTTP, MiniUPnP, desktop `SDL2_net`) are stripped at configure time to keep the WASM payload lean and deterministic.
3. **Upstream Submodule + Tracked Patches:** Rather than vendoring 200k+ lines of C++ directly into the repository root, upstream Aleph One stays pinned as a submodule and all browser adaptations live as minimal diffs in `engine/patches/`.
4. **Software Renderer First, WebGL2 Shaders Second:** Booting end-to-end on the CPU software renderer validates input, audio, virtual filesystem, and saves early; upgrading to GLSL ES 3.00 / WebGL2 shaders unlocks HiDPI widescreen and high-FPS mouselook.

## Quickstart

### Prerequisites
* Node.js 24+ and npm
* Docker Desktop (for compiling the Aleph One WebAssembly binary)

### Run the Web Player Locally

```bash
npm --prefix web install
npm run dev
```

### Run the Verification Gate

```bash
npm run verify
```

### Build the WASM Engine (Docker)

```bash
npm run engine:build
```

## Licensing & Assets

* **Engine & Port Code:** Licensed under the GNU General Public License v3.0 (`GPL-3.0-only`), matching Aleph One.
* **Game Assets:** Bungie's original Marathon Trilogy scenario data is freeware distributed by the Aleph One project, while Bungie retains copyright on the original assets. No copyrighted game binaries are committed to this repository.
