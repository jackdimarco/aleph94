#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="/workspace"
VENDOR_DIR="${ROOT_DIR}/vendor/alephone"
PATCH_DIR="${ROOT_DIR}/engine/patches"
BUILD_ROOT="${ROOT_DIR}/engine/build"
SRC_DIR="${BUILD_ROOT}/src"
OUT_DIR="${ROOT_DIR}/web/public/wasm"

if [[ ! -f "${VENDOR_DIR}/configure.ac" ]]; then
  echo "Missing upstream Aleph One source at vendor/alephone." >&2
  echo "Initialize the submodule first: git submodule update --init --recursive" >&2
  exit 1
fi

rm -rf "${SRC_DIR}"
mkdir -p "${SRC_DIR}" "${OUT_DIR}"

cp -a "${VENDOR_DIR}/." "${SRC_DIR}/"

shopt -s nullglob
for patch_file in "${PATCH_DIR}"/*.patch; do
  echo "Applying patch: $(basename "${patch_file}")"
  patch -d "${SRC_DIR}" -p1 < "${patch_file}"
done
shopt -u nullglob

cd "${SRC_DIR}"
autoreconf -i

EM_PORTS="-sUSE_SDL=2 -sUSE_SDL_IMAGE=2 -sUSE_SDL_TTF=2 -sUSE_ZLIB=1 -sUSE_LIBPNG=1 -sUSE_OGG=1 -sUSE_VORBIS=1"
export CFLAGS="-O2 ${EM_PORTS}"
export CXXFLAGS="-O2 -std=c++17 ${EM_PORTS} -I/usr/include"
export LDFLAGS="-O2 ${EM_PORTS} -sALLOW_MEMORY_GROWTH=1 -sASYNCIFY=1 -sFORCE_FILESYSTEM=1 -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createAlephOneModule -lidbfs.js"

emconfigure ./configure \
  --host=wasm32-unknown-emscripten \
  --without-ffmpeg \
  --without-speex \
  --without-curl \
  --without-miniupnpc \
  --without-zziplib \
  --without-smpeg \
  --without-mad \
  --without-sndfile \
  --disable-opengl

emmake make -j"$(nproc)"

cp -f "${SRC_DIR}/Source_Files/alephone.js" "${OUT_DIR}/alephone.js"
cp -f "${SRC_DIR}/Source_Files/alephone.wasm" "${OUT_DIR}/alephone.wasm"

echo "Built WASM engine artifacts in ${OUT_DIR}"
