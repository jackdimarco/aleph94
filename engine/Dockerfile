FROM emscripten/emsdk:3.1.74

RUN apt-get update && apt-get install -y --no-install-recommends \
    autoconf \
    automake \
    autoconf-archive \
    libtool \
    pkg-config \
    libboost-dev \
    patch \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace

ENTRYPOINT ["/bin/bash", "/workspace/engine/build.sh"]
