cmake_minimum_required(VERSION 3.20)
project(padlab_dsp CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# OFF (default): build the temporary HALO SUBS stand-in so the web path works today.
# ON: build the real VR.FX devices from vendor/vrfx_core once its vrfx_dsp layer exists.
option(PADLAB_USE_VRFX_CORE "Build VR.FX devices from vendor/vrfx_core" OFF)

set(PADLAB_ENGINE_SOURCES src/engine/engine.cpp)
# Web: a standalone wasm module (no main). Native (Windows app, tests): a static library the JUCE app links.
if(EMSCRIPTEN)
  add_executable(padlab_dsp src/padlab_dsp.cpp ${PADLAB_ENGINE_SOURCES})
else()
  add_library(padlab_dsp STATIC src/padlab_dsp.cpp ${PADLAB_ENGINE_SOURCES})
endif()
target_include_directories(padlab_dsp PUBLIC include src)

# Native unit tests for the engine (run with: pnpm --filter @padlab/dsp test:native)
option(PADLAB_BUILD_TESTS "Build native engine tests" OFF)
if(PADLAB_BUILD_TESTS AND NOT EMSCRIPTEN)
  enable_testing()
  add_executable(engine_test tests/engine_test.cpp ${PADLAB_ENGINE_SOURCES})
  target_include_directories(engine_test PRIVATE include src)
  target_compile_definitions(engine_test PRIVATE PADLAB_FIXTURES="${CMAKE_CURRENT_SOURCE_DIR}/tests/fixtures")
  add_test(NAME engine_test COMMAND engine_test)
endif()

if(PADLAB_USE_VRFX_CORE)
  set(VRFX_CORE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../vendor/vrfx_core")
  if(NOT EXISTS "${VRFX_CORE_DIR}")
    message(FATAL_ERROR "vendor/vrfx_core is missing. Run: git submodule update --init")
  endif()
  # TODO(W00 spike): add the vrfx_dsp sources from vrfx_core here, e.g.
  # file(GLOB VRFX_DSP_SOURCES "${VRFX_CORE_DIR}/vrfx_dsp/*.cpp")
  # target_sources(padlab_dsp PRIVATE ${VRFX_DSP_SOURCES})
  # target_include_directories(padlab_dsp PRIVATE "${VRFX_CORE_DIR}")
  target_compile_definitions(padlab_dsp PRIVATE PADLAB_USE_VRFX_CORE=1)
endif()

if(EMSCRIPTEN)
  set_target_properties(padlab_dsp PROPERTIES SUFFIX ".wasm")
  target_compile_options(padlab_dsp PRIVATE -O3 -msimd128 -fno-exceptions -fno-rtti)
  target_link_options(padlab_dsp PRIVATE
    -O3 -msimd128
    --no-entry
    -sSTANDALONE_WASM=1
    -sFILESYSTEM=0
    -sINITIAL_MEMORY=32MB
    -sALLOW_MEMORY_GROWTH=1     # instruments load into memory the app allocates (pd_alloc)
    -sMAXIMUM_MEMORY=4GB
    -sSTACK_SIZE=256KB)
endif()
