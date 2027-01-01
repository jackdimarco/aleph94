#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="/workspace"
VENDOR_DIR="${ROOT_DIR}/vendor/alephone"
PATCH_DIR="${ROOT_DIR}/engine/patches"
BUILD_ROOT="/tmp/marathon94-build"
SRC_DIR="${BUILD_ROOT}/src"
PKGDATA_DIR="${BUILD_ROOT}/pkgdata"
OUT_DIR="${ROOT_DIR}/web/public/wasm"
SYSROOT="${EM_SYSROOT:-/opt/em-sysroot}"

if [[ ! -f "${VENDOR_DIR}/configure.ac" ]]; then
  echo "Missing upstream Aleph One source at vendor/alephone." >&2
  echo "Initialize the submodule first: git submodule update --init --recursive" >&2
  exit 1
fi

rm -rf "${SRC_DIR}" "${PKGDATA_DIR}"
mkdir -p "${SRC_DIR}" "${PKGDATA_DIR}/MML" "${PKGDATA_DIR}/Plugins/Default_Theme" "${OUT_DIR}"

cp -a "${VENDOR_DIR}/." "${SRC_DIR}/"
find "${SRC_DIR}" -type f \( -name '*.ac' -o -name '*.am' -o -name '*.m4' -o -name '*.h' -o -name '*.cpp' -o -name '*.c' \) -exec sed -i 's/\r$//' {} +

cp -f "${SRC_DIR}/data/Interface_Rects.mml" "${SRC_DIR}/data/Transparent_Liquids.mml" "${SRC_DIR}/data/Transparent_Sprites.mml" "${PKGDATA_DIR}/MML/"
cp -f "${SRC_DIR}/data/default_theme/Plugin.xml" "${PKGDATA_DIR}/Plugins/Default_Theme/"
cp -a "${SRC_DIR}/data/default_theme/resources" "${PKGDATA_DIR}/Plugins/Default_Theme/"

shopt -s nullglob
for patch_file in "${PATCH_DIR}"/*.patch; do
  echo "Applying patch: $(basename "${patch_file}")"
  patch -d "${SRC_DIR}" -p1 < "${patch_file}"
done
shopt -u nullglob

cd "${SRC_DIR}"
autoreconf -i

export EM_PKG_CONFIG_PATH="${SYSROOT}/lib/pkgconfig"
export PKG_CONFIG_LIBDIR="${SYSROOT}/lib/pkgconfig"
export PKG_CONFIG_PATH="${SYSROOT}/lib/pkgconfig"

ASIO_INC="${BUILD_ROOT}/asio-include"
mkdir -p "${ASIO_INC}"
cp -a /usr/include/asio.hpp /usr/include/asio "${ASIO_INC}/"

BUILD_MODE="${BUILD_MODE:-release}"
if [[ "${BUILD_MODE}" == "dev" ]]; then
  OPT_FLAGS="-O2"
  ASSERTIONS_FLAG="-sASSERTIONS=1"
else
  OPT_FLAGS="-O3"
  ASSERTIONS_FLAG="-sASSERTIONS=0"
fi

EM_PORTS="-sUSE_SDL=2 -sUSE_SDL_IMAGE=2 -sUSE_SDL_TTF=2 -sUSE_ZLIB=1 -sUSE_LIBPNG=1"
export CPP="emcc -E"
export CXXCPP="em++ -E"
export CPPFLAGS="-I${SYSROOT}/include -I${ASIO_INC} -DASIO_STANDALONE=1 -DASIO_DISABLE_THREADS=1"
export CFLAGS="${OPT_FLAGS} ${EM_PORTS}"
export CXXFLAGS="${OPT_FLAGS} -std=c++17 -fexceptions ${EM_PORTS}"
export LDFLAGS="${OPT_FLAGS} -L${SYSROOT}/lib -fexceptions ${EM_PORTS}"

if ! emconfigure ./configure \
  --host=wasm32-unknown-emscripten \
  --with-boost="${SYSROOT}" \
  --with-boost-libdir="${SYSROOT}/lib" \
  --without-curl \
  --without-zzip \
  --without-miniupnpc \
  --without-vpx \
  --without-matroska \
  --without-ebml \
  --without-vorbis \
  --without-vorbisenc \
  --without-libyuv \
  --without-catch2 \
  --without-nfd \
  --enable-opengl \
  ac_cv_exeext=.js \
  ac_cv_lib_boost_filesystem_exit=yes \
  OPENAL_CFLAGS="-I${SYSROOT}/include -I${SYSROOT}/include/AL" \
  OPENAL_LIBS="${SYSROOT}/lib/libopenal.a" \
  PKG_CONFIG_LIBDIR="${SYSROOT}/lib/pkgconfig" \
  PKG_CONFIG_PATH="${SYSROOT}/lib/pkgconfig"; then
  echo "=== config.log error excerpt ===" >&2
  grep -n -C 12 'failed\|error:' config.log | tail -n 80 >&2
  exit 1
fi

LINK_FLAGS="${LDFLAGS} -sINITIAL_MEMORY=134217728 -sSTACK_SIZE=2097152 -sALLOW_MEMORY_GROWTH=1 -sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 -sFULL_ES2=1 -sASYNCIFY=1 -sASYNCIFY_STACK_SIZE=131072 ${ASSERTIONS_FLAG} -sFORCE_FILESYSTEM=1 -sINVOKE_RUN=0 -sMODULARIZE=1 -sEXPORT_NAME=createAlephOneModule -sEXPORTED_RUNTIME_METHODS=[\"FS\",\"IDBFS\",\"callMain\"] -lidbfs.js -sSDL2_IMAGE_FORMATS=[\"png\",\"bmp\",\"jpg\"] --embed-file ${PKGDATA_DIR}@/usr/local/share/AlephOne"

emmake make -j"$(nproc)" LDFLAGS="${LINK_FLAGS}"

cp -f "${SRC_DIR}/Source_Files/alephone.js" "${OUT_DIR}/alephone.js"
cp -f "${SRC_DIR}/Source_Files/alephone.wasm" "${OUT_DIR}/alephone.wasm"

echo "Built WASM engine artifacts (${BUILD_MODE}) in ${OUT_DIR}:"
ls -lh "${OUT_DIR}/alephone.js" "${OUT_DIR}/alephone.wasm"
