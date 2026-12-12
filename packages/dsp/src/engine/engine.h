// The PADLAB engine: sequencer + transport + test voices + per-track quick EQ / fader / pan + metering.
// Runs on the audio thread (AudioWorklet). Nothing here allocates, locks or does I/O after prepare().
#pragma once
#include "snapshot.h"
#include "voices.h"
#include "meters.h"
#include "effects.h"

namespace padlab {

enum class PlayMode : uint32_t { Block = 0, Song = 1 };

/** Status published to the UI once per process() call. Indices are part of the contract with bridge.ts. */
enum StatusIndex {
    kStPlaying = 0, kStMode, kStSongTick, kStBar, kStBeat, kStStep, kStCountIn, kStSampleRate,
    kStMasterPeakL, kStMasterPeakR, kStMasterRms, kStTruePeak, kStLufsM, kStLufsS, kStLufsI, kStBlockIndex,
    kStTracks = 32,   // then [peak, rms] per track
    kStBuses = kStTracks + kMaxTracks * 2,   // drums bus, return A, return B, then user buses 1–8 peaks
    kStLive = kStBuses + 3 + kMaxUserBuses + 1,   // notes REPEAT / ARP fired: count, then a ring of 16 × [track, pitch, song tick or −1]
    kStLiveRing = 16,
    kStatusSize = kStLive + 1 + kStLiveRing * 3
};

/** For tests: every note-on the engine triggers. */
struct TriggerLog {
    static constexpr int kCap = 8192;
    struct Entry { int64_t sample; uint32_t track, pitch, vel; } e[kCap];
    int count = 0; bool enabled = false;
    void add(int64_t s, uint32_t t, uint32_t p, uint32_t v) { if (enabled && count < kCap) e[count++] = { s, t, p, v }; }
};

class Engine {
public:
    void prepare(double sampleRate);
    /** Parses a snapshot into the spare buffer and swaps it in. Returns false if the data is bad. */
    bool loadSnapshot(const uint8_t* data, uint32_t bytes);
    void play(PlayMode mode, uint32_t blockIndex, double startTick, bool countIn);
    void stop();
    void setLoop(bool on, uint32_t startBar, uint32_t endBar) { loopOn = on; loopA = double(startBar) * bar(); loopB = double(endBar) * bar(); }
    void setMetronome(bool on) { metronome = on; }
    /** FINISH listening checks, live only (EXPORT never sets them): 1 MONO CHECK, 2 SMALL SPEAKER, 4 MIX ONLY. */
    void setMonitor(uint32_t m) { monitor = m; }
    void setBlock(uint32_t blockIndex) { block = blockIndex; }
    /** Live pad / key preview: plays now, on the given track. */
    void noteOn(uint32_t track, uint32_t pitch, float vel01);
    void noteOff(uint32_t track, uint32_t pitch);
    /** LIVE PADS Note Repeat / live ARP (engine-timed, Windows startNoteRepeat / setLiveArp): slot k plays its steps in
        turn every `rateTicks` (on the beat while the song plays, free-running when stopped) until stopped.
        Starting a running slot again with the same track and rate only changes its steps (an ARP whose held notes
        changed keeps its timing). */
    static constexpr int kRepeatSlots = 8, kRepeatSteps = 32;
    void repeatPitch(int slot, int index, uint32_t pitch) {
        if (slot >= 0 && slot < kRepeatSlots && index >= 0 && index < kRepeatSteps) rep[slot].pitch[index] = uint8_t(pitch & 127);
    }
    void repeatStart(int slot, uint32_t track, float vel01, double rateTicks, uint32_t steps, bool chord, float gate);
    void repeatStop(int slot) { if (slot >= 0 && slot < kRepeatSlots) rep[slot].on = false; }
    /** Renders n (≤ kMaxBlockFrames) stereo samples into L/R (overwrites). */
    void process(float* L, float* R, int n);
    const float* status() const { return st; }
    SampleBank bank;
    GmPresetTable presets;
    SynthPreset trackPreset[kMaxTracks];   // each synth track's preset with its EDIT SOUND changes (set per snapshot)
    /** Silences every voice using the instrument, then marks it unloaded (call before freeing its samples). */
    void unloadInstrument(uint32_t id) {
        for (auto& v : voices) if (v.active && v.kind == kSampler && v.track < snap->nTracks && snap->tracks[v.track].program == id) v.active = false;
        bank.unloadInstrument(id);
    }
    void resetLoudness() { loud.reset(); tp.peak = 0; }
    float truePeakDb() const { return tp.peak > 1e-9f ? 20.f * std::log10(tp.peak) : -120.f; }
    double integratedLufs() const { return loud.integratedLufs(); }
    TriggerLog log;

private:
    struct Pending { int64_t sample; uint32_t track, pitch, vel, kind; int64_t offSample; bool click; double offsetTicks = 0; };

    double bar() const { return double(snap->barTicks()); }
    double samplesPerTick() const { return sr * 60.0 / (double(snap->bpm) * kPPQ); }
    double contTickAt(int64_t sample) const { return double(sample - startSample) / samplesPerTick(); }
    int64_t sampleAtContTick(double t) const { return startSample + int64_t(std::llround(t * samplesPerTick())); }
    double posAt(double contTick) const;
    double nextBoundary(double pos) const;
    void scan(double c0, double c1);
    void emitRange(double p0, double p1, double base);
    void emitBlock(const BlockInfo& b, uint32_t blockIndex, double from, double to, double base, double windowStart, double windowEnd);
    void schedule(const EventInfo& e, const BlockInfo& b, uint32_t blockIndex, double contTick);
    void pushPending(const Pending& p);
    void trigger(const Pending& p);
    void renderChunk(int64_t s0, int n, float* L, float* R);
    void publish();
    void startAudioClip(const Pending& p);
    struct RepeatSlot {
        bool on = false, chord = false, locked = false;
        uint32_t track = 0, n = 0, step = 0, vel = 100;
        uint8_t pitch[kRepeatSteps]{};
        float gate = 0.5f;
        double rate = 240, nextTick = 0;
        int64_t next = 0;
    };
    void runRepeats(int len);
    void fireRepeat(RepeatSlot& r, int64_t sample);
    RepeatSlot rep[kRepeatSlots];
    uint32_t liveCount = 0;
    void applyTrackMix(uint32_t t, float gainDb, float pan);
    void setTrackFilters(uint32_t t, float lowCutHz, float highCutHz);
    void applyAutomation();
    void restoreBaseMix();
    void configureMixer();
    void runInserts(uint32_t owner, float* l, float* r, int n);
    bool snapBypassAll() const { return false; }   // DISABLE ALL FX arrives as bypassed inserts; returns keep their tails

    Snapshot bufA, bufB;
    Snapshot* snap = &bufA;
    Snapshot* spare = &bufB;
    double sr = 48000;
    bool playing = false, loopOn = false, metronome = false;
    PlayMode mode = PlayMode::Block;
    uint32_t block = 0;
    double startPos = 0, loopA = 0, loopB = 0, scanned = 0;
    int64_t now = 0, startSample = 0, countInStart = 0;
    Pending pending[kMaxPending]; int nPending = 0;
    Voice voices[kMaxVoices]; uint32_t voiceOrder = 0;
    Biquad hp[kMaxTracks][2], lp[kMaxTracks][2];
    float hpHz[kMaxTracks]{}, lpHz[kMaxTracks]{};
    float gainL[kMaxTracks]{}, gainR[kMaxTracks]{};
    float sendNow[kMaxTracks][2]{};   // send A / B levels now (automation can move them)
    bool jump = true;      // next scan segment starts after a jump (play / loop wrap): resume audio clips mid-way
    bool automated = false;
    float trackBuf[kMaxTracks][2][kChunk];
    float pluckBuf[kMaxVoices][kPluckLen];
    // ---- mixer (W08) ----
    static constexpr int kSlots = 8;
    std::unique_ptr<Effect> fx[kOwners][kSlots];
    bool fxBypass[kOwners][kSlots]{};
    float fxMix[kOwners][kSlots]{};   // wet / dry per insert (MIX)
    uint32_t fxSc[kOwners][kSlots]{};
    int fxCount[kOwners]{};
    float fxTail[kOwners]{};
    int64_t tailUntil[kOwners]{};
    float dryL[kChunk], dryR[kChunk];
    std::unique_ptr<Effect> retFx[2];
    StripEQ eq[kMaxTracks], retEq[2], masterEq;
    float retGL[2]{}, retGR[2]{}, masterG = 1, widthK = 1, balL = 1, balR = 1, drumsG = 1;
    float busBuf[3][2][kChunk];       // drums bus, send A, send B
    float userBuf[kMaxUserBuses][2][kChunk];
    float userGL[kMaxUserBuses]{}, userGR[kMaxUserBuses]{};
    bool monoBass = false; Biquad sideHp;   // MONO BASS: side signal high-passed at 120 Hz after the master fader
    uint32_t monitor = 0; Biquad spkHp, spkLp;   // FINISH listening checks; SMALL SPEAKER = a phone speaker's band
    float scLevel[kMaxTracks][kChunk];
    LevelMeter busMeter[3 + kMaxUserBuses];
    FinishChain finish;
    float clickBuf[kChunk];
    bool trackActive[kMaxTracks]{};
    LevelMeter trackMeter[kMaxTracks], masterMeterL, masterMeterR;
    TruePeak tp; Loudness loud;
    float limGain = 1.f, limRelease = 0.9999f;   // safety limiter until the FINISH chain (W09)
    float st[kStatusSize]{};
};

} // namespace padlab
