#!/usr/bin/env bash
# Builds src/engine/remesh.mjs and remesh.wasm: pmp-library (MIT) at a pinned commit, with pmp-remesh.patch
# (the thin-wall guard, a progress hook, locks for kept points and corners, the runaway caps, even rims, the flip guard,
# the speed-ups of 1.14.1, which don't change the result, and pairs of triangles left unsplit), compiled in double precision with C++ exceptions kept.
# Needs Emscripten (em++, emcmake) and git. The built files are committed, so `npm run dev` needs only Node.
set -euo pipefail
cd "$(dirname "$0")"
PMP_COMMIT=6221d8f531a9b32893a4f4079c96702471334503
mkdir -p build
if [ ! -d build/pmp-library ]; then
  git clone --quiet https://github.com/pmp-library/pmp-library.git build/pmp-library
fi
( cd build/pmp-library && git checkout --quiet "$PMP_COMMIT" && git checkout --quiet -- . && git apply ../../pmp-remesh.patch )
emcmake cmake -S build/pmp-library -B build/pmp -DCMAKE_BUILD_TYPE=Release -DPMP_BUILD_EXAMPLES=OFF \
  -DPMP_BUILD_VIEWERS=OFF -DPMP_BUILD_TESTS=OFF -DPMP_INSTALL=OFF -DPMP_STRICT_COMPILATION=OFF \
  -DPMP_SCALAR_TYPE=64 > build/cmake.log
cmake --build build/pmp -j 8 > build/make.log
em++ -O3 -std=c++20 -fexceptions -DPMP_SCALAR_TYPE_64 \
  -I build/pmp-library/src -I build/pmp-library/external/eigen-5.0.1 \
  remesh.cpp build/pmp/libpmp.a -o ../src/engine/remesh.mjs \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createRemeshEngine -sENVIRONMENT=worker,node \
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=2GB -sSTACK_SIZE=5MB \
  -sEXPORTED_FUNCTIONS=_malloc,_free -sEXPORTED_RUNTIME_METHODS=HEAPF64,HEAPU32,HEAP32,HEAPU8,UTF8ToString
cp build/pmp-library/LICENSE.txt ../src/engine/LICENSE-pmp-library.txt
ls -l ../src/engine
