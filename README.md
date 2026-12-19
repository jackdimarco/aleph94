# aleph94

Play Bungie's 1994 classic **Marathon** directly in the browser (`aleph94.com`), powered by a lean **Aleph One** WebAssembly engine and a zero-framework TypeScript web player.

*Unofficial open-source browser port powered by Aleph One. Not affiliated with Bungie, Inc.*

## Architecture

`aleph94` separates upstream engine code from browser-specific engineering so every WebAssembly modification is auditable and reproducible:

```text
aleph94/
├── vendor/alephone/     Pinned upstream Aleph One 1.11.1 submodule (GPLv3)
├── engine/              Reproducible Docker/Emscripten toolchain and minimal patches
├── web/                 Strict TypeScript + Vite player shell (IndexedDB cache, saves, ZIP loader)
└── scripts/             Verification gate and freeware scenario fetcher
```

### Key Technical Tradeoffs

1. **Aleph One to WebAssembly vs. Full Clean-Room Rewrite:** Rewriting Marathon's 2.5D convex-polygon portal renderer is tractable, but accurately reproducing 27 levels of 1994 physics, platform state machines, terminals, and enemy AI is a multi-month maintenance trap. Compiling a stripped-down Aleph One to WASM preserves 100% authentic gameplay while letting us focus on modern web performance, shaders, controls, and storage.
2. **Dependency Diet + Static OpenAL-Soft Loopback:** Desktop-only dependencies (FFmpeg film export, Speex voice chat, libcurl metaserver HTTP, MiniUPnP, libvpx/matroska, desktop `SDL2_net`) are stripped at configure time. Because Aleph One 1.11.1 relies on OpenAL-Soft's `ALC_SOFT_loopback` renderer, the Docker sysroot compiles static OpenAL-Soft (loopback only) piped into SDL2 Web Audio alongside static `libsndfile` (with Ogg/Vorbis) and Boost::Filesystem.
3. **Upstream Submodule + Tracked Patches:** Rather than vendoring 200k+ lines of C++ directly into the repository root, upstream Aleph One stays pinned as a submodule and all browser adaptations live as minimal diffs in `engine/patches/`.
4. **Software Renderer First, WebGL2 Shaders Second:** Booting end-to-end on the CPU software renderer validates input, audio, virtual filesystem, and saves early; upgrading to GLSL ES 3.00 / WebGL2 shaders unlocks HiDPI widescreen and smooth high-FPS mouselook.

## Quickstart

### Prerequisites
* Node.js 24+ and npm
* Docker Desktop (for compiling the Aleph One WebAssembly binary)

### Build, Fetch Scenario Data, and Play Locally

```bash
git submodule update --init --recursive
npm --prefix web install
npm run engine:build
npm run scenario:fetch
npm run dev
```

### Run the Verification Gate

```bash
npm run verify
```

## Licensing & Assets

* **Engine & Port Code:** Licensed under the GNU General Public License v3.0 (`GPL-3.0-only`), matching Aleph One.
* **Game Assets:** Bungie's original Marathon Trilogy scenario data is freeware distributed by the Aleph One project, while Bungie retains copyright on the original assets. No copyrighted game binaries are committed to this repository; `npm run scenario:fetch` pulls the official freeware archive directly from Aleph One's GitHub release.
