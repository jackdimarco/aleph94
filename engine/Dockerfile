FROM emscripten/emsdk:3.1.74

RUN apt-get update && apt-get install -y --no-install-recommends \
    autoconf \
    automake \
    autoconf-archive \
    libtool \
    pkg-config \
    libasio-dev \
    patch \
    bzip2 \
    xz-utils \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

ENV EM_SYSROOT=/opt/em-sysroot
RUN mkdir -p "${EM_SYSROOT}/include" "${EM_SYSROOT}/lib/pkgconfig"

RUN embuilder build sdl2 sdl2_image sdl2_ttf zlib libpng ogg vorbis

RUN set -eux; \
    cd /tmp; \
    curl -fsSL https://archives.boost.io/release/1.84.0/source/boost_1_84_0.tar.bz2 -o boost.tar.bz2; \
    tar -xjf boost.tar.bz2; \
    cp -a boost_1_84_0/boost "${EM_SYSROOT}/include/boost"; \
    mkdir -p /tmp/boost-fs-obj; \
    for f in boost_1_84_0/libs/filesystem/src/*.cpp boost_1_84_0/libs/atomic/src/lock_pool.cpp; do \
      case "$(basename "$f")" in \
        windows_file_codecvt.cpp) continue ;; \
      esac; \
      em++ -O2 -std=c++17 \
        -DBOOST_FILESYSTEM_STATIC_LINK=1 \
        -DBOOST_ATOMIC_STATIC_LINK=1 \
        -DBOOST_ALL_NO_LIB=1 \
        -DBOOST_FILESYSTEM_NO_CXX20_ATOMIC_REF=1 \
        -I"${EM_SYSROOT}/include" \
        -Iboost_1_84_0/libs/filesystem/src \
        -Iboost_1_84_0/libs/atomic/src \
        -c "$f" -o "/tmp/boost-fs-obj/$(basename "$f" .cpp).o"; \
    done; \
    emar rcs "${EM_SYSROOT}/lib/libboost_filesystem.a" /tmp/boost-fs-obj/*.o; \
    rm -rf /tmp/boost.tar.bz2 /tmp/boost_1_84_0 /tmp/boost-fs-obj

RUN set -eux; \
    cd /tmp; \
    curl -fsSL https://downloads.xiph.org/releases/ogg/libogg-1.3.5.tar.xz -o libogg.tar.xz; \
    tar -xJf libogg.tar.xz; \
    emcmake cmake -S libogg-1.3.5 -B libogg-build \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_INSTALL_PREFIX="${EM_SYSROOT}" \
      -DBUILD_SHARED_LIBS=OFF \
      -DINSTALL_DOCS=OFF; \
    cmake --build libogg-build -j"$(nproc)"; \
    cmake --install libogg-build; \
    curl -fsSL https://downloads.xiph.org/releases/vorbis/libvorbis-1.3.7.tar.xz -o libvorbis.tar.xz; \
    tar -xJf libvorbis.tar.xz; \
    emcmake cmake -S libvorbis-1.3.7 -B libvorbis-build \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_INSTALL_PREFIX="${EM_SYSROOT}" \
      -DCMAKE_PREFIX_PATH="${EM_SYSROOT}" \
      -DBUILD_SHARED_LIBS=OFF; \
    cmake --build libvorbis-build -j"$(nproc)"; \
    cmake --install libvorbis-build; \
    curl -fsSL https://github.com/libsndfile/libsndfile/releases/download/1.2.2/libsndfile-1.2.2.tar.xz -o libsndfile.tar.xz; \
    tar -xJf libsndfile.tar.xz; \
    emcmake cmake -S libsndfile-1.2.2 -B libsndfile-build \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_INSTALL_PREFIX="${EM_SYSROOT}" \
      -DCMAKE_PREFIX_PATH="${EM_SYSROOT}" \
      -DBUILD_SHARED_LIBS=OFF \
      -DBUILD_PROGRAMS=OFF \
      -DBUILD_EXAMPLES=OFF \
      -DBUILD_TESTING=OFF \
      -DENABLE_EXTERNAL_LIBS=ON \
      -DENABLE_MPEG=OFF; \
    cmake --build libsndfile-build -j"$(nproc)"; \
    cmake --install libsndfile-build; \
    rm -rf /tmp/libogg* /tmp/libvorbis* /tmp/libsndfile*

RUN set -eux; \
    cd /tmp; \
    curl -fsSL https://github.com/kcat/openal-soft/archive/refs/tags/1.23.1.tar.gz -o openal-soft.tar.gz; \
    tar -xzf openal-soft.tar.gz; \
    emcmake cmake -S openal-soft-1.23.1 -B openal-build \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_INSTALL_PREFIX="${EM_SYSROOT}" \
      -DLIBTYPE=STATIC \
      -DALSOFT_UTILS=OFF \
      -DALSOFT_EXAMPLES=OFF \
      -DALSOFT_TESTS=OFF \
      -DALSOFT_INSTALL_AMBDEC_PRESETS=OFF \
      -DALSOFT_INSTALL_HRTF_DATA=OFF \
      -DALSOFT_BACKEND_ALSA=OFF \
      -DALSOFT_BACKEND_OSS=OFF \
      -DALSOFT_BACKEND_PULSEAUDIO=OFF \
      -DALSOFT_BACKEND_PIPEWIRE=OFF \
      -DALSOFT_BACKEND_JACK=OFF \
      -DALSOFT_BACKEND_SDL2=OFF \
      -DALSOFT_BACKEND_WAVE=OFF \
      -DALSOFT_BACKEND_PORTAUDIO=OFF \
      -DALSOFT_BACKEND_OPENSL=OFF \
      -DALSOFT_BACKEND_OBOE=OFF \
      -DALSOFT_BACKEND_SNDIO=OFF \
      -DALSOFT_BACKEND_SOLARIS=OFF \
      -DALSOFT_BACKEND_WASAPI=OFF \
      -DALSOFT_BACKEND_WINMM=OFF \
      -DALSOFT_BACKEND_DSOUND=OFF \
      -DALSOFT_BACKEND_COREAUDIO=OFF \
      -DALSOFT_CPUEXT_SSE=OFF \
      -DALSOFT_CPUEXT_SSE2=OFF \
      -DALSOFT_CPUEXT_SSE3=OFF \
      -DALSOFT_CPUEXT_SSE4_1=OFF \
      -DALSOFT_CPUEXT_NEON=OFF; \
    cmake --build openal-build -j"$(nproc)"; \
    cmake --install openal-build; \
    rm -rf /tmp/openal-soft* /tmp/openal-build

RUN set -eux; \
    PC="${EM_SYSROOT}/lib/pkgconfig"; \
    printf 'Name: sdl2\nDescription: Emscripten SDL2 port\nVersion: 2.30.0\nCflags: -sUSE_SDL=2\nLibs: -sUSE_SDL=2\n' > "${PC}/sdl2.pc"; \
    printf 'Name: SDL2_ttf\nDescription: Emscripten SDL2_ttf port\nVersion: 2.22.0\nCflags: -sUSE_SDL_TTF=2\nLibs: -sUSE_SDL_TTF=2\n' > "${PC}/SDL2_ttf.pc"; \
    printf 'Name: SDL2_image\nDescription: Emscripten SDL2_image port\nVersion: 2.8.0\nCflags: -sUSE_SDL_IMAGE=2\nLibs: -sUSE_SDL_IMAGE=2\n' > "${PC}/SDL2_image.pc"; \
    printf 'Name: zlib\nDescription: Emscripten zlib port\nVersion: 1.3.1\nCflags: -sUSE_ZLIB=1\nLibs: -sUSE_ZLIB=1\n' > "${PC}/zlib.pc"; \
    printf 'Name: libpng\nDescription: Emscripten libpng port\nVersion: 1.6.43\nCflags: -sUSE_LIBPNG=1\nLibs: -sUSE_LIBPNG=1\n' > "${PC}/libpng.pc"

WORKDIR /workspace

ENTRYPOINT ["/bin/bash", "/workspace/engine/build.sh"]
