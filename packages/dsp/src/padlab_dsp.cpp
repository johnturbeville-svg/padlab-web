// padlab_dsp — the C entry points the AudioWorklet calls. Built as a standalone WebAssembly module
// (no JavaScript glue, no imports) and loaded by packages/engine/src/worklet/padlab-processor.ts.
// Everything lives in static memory; nothing allocates after pd_init().
#include "engine/engine.h"

#if defined(__EMSCRIPTEN__)
#include <emscripten/emscripten.h>
#define PD_EXPORT extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define PD_EXPORT extern "C"
#endif

namespace {
using namespace padlab;
// The largest snapshot Snapshot::parse accepts (keep in step with its size check).
constexpr uint32_t kSnapshotCapacity = 4u * (12 + kMaxTracks * 24 + kMaxBlocks * 4 + kMaxClips * 4 + kMaxEvents * 8 +
                                             kMaxAudioClips * 12 + kMaxAutoLanes * 4 + kMaxAutoPoints * 2 + kConsoleWords + kMaxInserts * kInsertWords);
alignas(16) uint8_t gSnapshot[kSnapshotCapacity];
alignas(16) float gLeft[padlab::kMaxBlockFrames];
alignas(16) float gRight[padlab::kMaxBlockFrames];
padlab::Engine gEngine;
bool gReady = false;
}

PD_EXPORT int pd_version() { return 3; }
PD_EXPORT int pd_max_block() { return padlab::kMaxBlockFrames; }
PD_EXPORT float* pd_out_left() { return gLeft; }
PD_EXPORT float* pd_out_right() { return gRight; }
PD_EXPORT uint8_t* pd_snapshot_buffer() { return gSnapshot; }
PD_EXPORT uint32_t pd_snapshot_capacity() { return kSnapshotCapacity; }
PD_EXPORT const float* pd_status() { return gEngine.status(); }
PD_EXPORT int pd_status_size() { return padlab::kStatusSize; }

PD_EXPORT void pd_init(float sampleRate) { gEngine.prepare(sampleRate); gReady = true; }

/** The snapshot bytes are already in pd_snapshot_buffer(). Returns 1 if accepted. */
PD_EXPORT int pd_load_snapshot(uint32_t bytes) {
    if (!gReady || bytes > kSnapshotCapacity) return 0;
    return gEngine.loadSnapshot(gSnapshot, bytes) ? 1 : 0;
}

PD_EXPORT void pd_play(int mode, int blockIndex, double startTick, int countIn) {
    gEngine.play(mode == 1 ? padlab::PlayMode::Song : padlab::PlayMode::Block, uint32_t(blockIndex), startTick, countIn != 0);
}
PD_EXPORT void pd_stop() { gEngine.stop(); }
PD_EXPORT void pd_set_block(int blockIndex) { gEngine.setBlock(uint32_t(blockIndex)); }
PD_EXPORT void pd_set_loop(int on, int startBar, int endBar) { gEngine.setLoop(on != 0, uint32_t(startBar), uint32_t(endBar)); }
PD_EXPORT void pd_set_metronome(int on) { gEngine.setMetronome(on != 0); }
PD_EXPORT void pd_set_monitor(int flags) { gEngine.setMonitor(uint32_t(flags)); }
PD_EXPORT void pd_reset_loudness() { gEngine.resetLoudness(); }
PD_EXPORT void pd_note_on(int track, int pitch, float vel01) { if (gReady) gEngine.noteOn(uint32_t(track), uint32_t(pitch), vel01); }
PD_EXPORT void pd_note_off(int track, int pitch) { if (gReady) gEngine.noteOff(uint32_t(track), uint32_t(pitch)); }
// LIVE PADS Note Repeat / ARP: set the steps with pd_repeat_pitch, then pd_repeat_start; pd_repeat_stop ends it.
PD_EXPORT void pd_repeat_pitch(int slot, int index, int pitch) { gEngine.repeatPitch(slot, index, uint32_t(pitch)); }
PD_EXPORT void pd_repeat_start(int slot, int track, float vel01, double rateTicks, int steps, int chord, float gate) {
    if (gReady) gEngine.repeatStart(slot, uint32_t(track), vel01, rateTicks, uint32_t(steps < 0 ? 0 : steps), chord != 0, gate);
}
PD_EXPORT void pd_repeat_stop(int slot) { gEngine.repeatStop(slot); }

/** Renders `frames` samples into the output buffers. Returns 0 on success. */
PD_EXPORT int pd_process(int frames) {
    if (!gReady || frames <= 0 || frames > padlab::kMaxBlockFrames) return -1;
    gEngine.process(gLeft, gRight, frames);
    return 0;
}

// ---- Sound library (W04): the app decodes samples, copies them into memory from pd_alloc, then registers them.
#include <cstdlib>
PD_EXPORT void* pd_alloc(uint32_t bytes) { return std::malloc(bytes ? bytes : 1); }
PD_EXPORT void pd_free(void* p) { std::free(p); }
/** Registers decoded 16-bit sample data (interleaved when stereo) as sample slot `index`. */
PD_EXPORT void pd_set_sample(uint32_t index, const int16_t* data, uint32_t frames, uint32_t channels) {
    gEngine.bank.setSample(index, data, frames, channels);
}
/** Loads an instrument definition (layout in engine/sampler.h) into slot `id`. Returns 1 if accepted. */
PD_EXPORT int pd_load_instrument(uint32_t id, const uint8_t* def, uint32_t bytes) {
    return gEngine.bank.loadInstrument(id, def, bytes) ? 1 : 0;
}
/** Stops the instrument's voices and forgets it; its samples may be freed afterwards. */
PD_EXPORT void pd_unload_instrument(uint32_t id) { gEngine.unloadInstrument(id); }
