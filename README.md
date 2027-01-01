<h1>
  <img src="web/public/favicon.svg" alt="Marathon94" width="40" height="40" align="top" />
  Marathon94
</h1>

[Play Marathon94](https://marathon94.jdimarco.com/) in your browser.

A web port of Bungie's 1994-1996 Marathon FPS trilogy, compiled from Aleph One.

[![CI](https://github.com/jackdimarco/marathon94/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jackdimarco/marathon94/actions/workflows/ci.yml) ![WebAssembly](https://img.shields.io/badge/WebAssembly-Emscripten-654FF0?logo=webassembly&logoColor=white) ![WebGL2](https://img.shields.io/badge/Renderer-WebGL2-990000?logo=webgl&logoColor=white) ![TypeScript 5.8](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

<img src="docs/gameplay.webp" alt="Marathon running in Marathon94" width="800" />

## Included Games

- **Marathon** (1994)
- **Marathon 2: Durandal** (1995)
- **Marathon Infinity** (1996)
- **Custom Scenarios** via drag-and-drop `.zip` upload

All three titles launch with modern defaults out of the box: 1080p widescreen, the Enhanced HUD, overlay map, modern mouse look, and local browser saves.

## Porting Notes

- **C++ Engine & Audio:** Desktop-only subsystems (video export, voice chat, metaserver networking) are stripped during the Emscripten build, while static OpenAL-Soft and `libsndfile` handle Web Audio playback. Emscripten Asyncify adapts Aleph One's blocking main loop and screen fades so they yield cleanly without freezing the browser tab.
- **Desktop OpenGL to WebGL2:** Aleph One's hardware renderer targets desktop OpenGL, so the build links `gl4es` to translate it to WebGL2. Post-processing shaders (gamma, blur, bloom) are adapted for WebGL2, and OpenGL 1.1 display-list font rendering is replaced with direct textured quads so on-screen text and FPS overlays never clash with the widescreen Lua HUD.
- **Pointer Lock & Terminal Input:** First-person aiming runs on browser Pointer Lock with mouse deltas gated to active gameplay. Because windowed browsers reserve `Esc` to release Pointer Lock, engine hooks route that unlock to close an open terminal first and open the pause prompt second, bind `Backspace` to exit terminals without dropping mouse lock, and swallow held exit keys across the tick boundary so finishing a terminal with `Space` does not fire a shot. In Fullscreen on Chromium browsers, `Escape` is locked straight to the game.
- **Asset Streaming & Saves:** The TypeScript frontend deploys as a lightweight static bundle on Cloudflare Workers, while the compiled WebAssembly binary (~16 MB, ~4 MB compressed) and trilogy archives (~25 to 30 MB each) stream from Cloudflare R2 and cache in IndexedDB after the first load. Pattern Buffer saves flush straight to IndexedDB so progress persists across reloads.

## Repository Layout

- `vendor/alephone/` - Upstream Aleph One 1.11.1 pinned as a git submodule
- `engine/` - Docker Emscripten build toolchain and isolated browser patch queue (`engine/patches/`)
- `web/` - TypeScript + Vite shell handling asset streaming, Pointer Lock, UI, and IndexedDB persistence

## Building from Source

Requires Node.js 24+ and Docker Desktop:

```bash
git submodule update --init --recursive
npm --prefix web install
npm run engine:build
npm run scenario:fetch
npm run dev
```

Open `http://127.0.0.1:5173`. Run `npm run verify` to typecheck, lint, test, and build the web app.

## Credits & License

Engine and port code are licensed under **GPL-3.0-only**, matching Aleph One. See [LICENSE](LICENSE).

Marathon Trilogy game data is freeware distributed by the Aleph One project, while Bungie retains copyright on the original assets. No game archives or compiled binaries are committed to this repo; `npm run scenario:fetch` downloads the official freeware archives from Aleph One's release.
