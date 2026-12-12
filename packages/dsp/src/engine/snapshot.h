// The song snapshot the engine plays from. Built on the main thread by packages/engine/src/snapshot.ts
// and parsed here into fixed-size arrays (no allocation on the audio thread).
// Binary layout (little-endian 32-bit words) — keep in sync with snapshot.ts and docs/modules/W03_ENGINE.md:
//   header : magic 'PDSN', version 6, bpm(f32), beatsPerBar, nTracks, nBlocks, nClips, nEvents,
//            nAudioClips, nAutoLanes, nAutoPoints, nInserts                                  (12 words)
//   track  : 24 words  kind, flags (1 audible, 2 swing, 4 human, 8 low cut, 16 high cut, 32 pitched, 64 CUT ITSELF), gain(f32), pan(f32), swing(f32), human(f32), lowCutHz(f32), highCutHz(f32),
//                      stepNote, seed, program, sendA(f32), sendB(f32), eqLow, eqMid, eqHigh (dB, f32), route (0 master, 1 drums bus,
//                      2 + k user bus k), eqMidHz (f32, 0 = 1 kHz), EDIT SOUND: tune (semitones), attack + 1,
//                      decay scale, sustain + 1, release + 1, glide + 1 (f32; 0 = the sound's own, so old snapshots stay as they were)
//   block  : 4 words   lengthSteps, stepsPerBeat, firstEvent, eventCount
//   clip   : 4 words   blockIndex, startTick, lengthTicks, offsetTicks (v5: ticks, so clips can start on a beat)
//   event  : 8 words   track, tick, durTicks, pitch, vel, chance, flags (ratchet | isStep<<8), nudgeMs(i32)
//   audio  : 12 words  track, sampleSlot, startTick, lengthTicks, srcOffsetFrames, gain(f32), fadeInTicks,
//                      fadeOutTicks, rate(f32), flags (bit 0 reverse), 2 reserved
//   lane   : 4 words   track, param (0 fader dB, 1 pan, 2 low cut Hz, 3 high cut Hz, 4 send A, 5 send B, 6 master dB), firstPoint, pointCount
//   point  : 2 words   tick, value(f32)
//   console: 44 words  return A and B (16 each: effect type, level dB, pan, eqLow, eqHigh, 8 params, 3 reserved),
//                      master (8: fader dB, eqLow, eqHigh, width 0–2, balance −1…1, flags (1 MONO BASS), 2 reserved),
//                      drums bus (4: fader dB, number of user buses, 2 reserved)
//   finish : 12 words  flags (1 master, 2 eq, 4 glue, 8 warmth, 16 width, 32 limiter), toneLow dB, toneHigh dB, glue 0–1, warmth 0–1,
//                      width 0–1, gain into limiter dB, ceiling dBTP, 4 reserved
//   buses  : 32 words  8 user buses (4 each: fader dB, pan, 2 reserved); a muted bus comes as −200 dB
//   insert : 16 words  owner (track index, 64 = drums bus, 65 = master, 66 + k = user bus k), effect type, bypass,
//                      sidechain track (0xFFFFFFFF none), 8 params, mix 0–1 (f32), 3 reserved
#pragma once
#include "common.h"

namespace padlab {

constexpr uint32_t kSnapshotMagic = 0x4E534450; // "PDSN"
constexpr uint32_t kSnapshotVersion = 6;
constexpr int kMaxInserts = 512;
constexpr uint32_t kOwnerDrums = 64, kOwnerMaster = 65, kOwnerBus0 = 66;
constexpr int kMaxUserBuses = 8;
constexpr int kOwners = kOwnerBus0 + kMaxUserBuses;   // insert chains: tracks, drums bus, master, user buses
constexpr uint32_t kConsoleWords = 56 + kMaxUserBuses * 4, kInsertWords = 16;
constexpr int kMaxAudioClips = 1024;
constexpr int kMaxAutoLanes = 256;
constexpr int kMaxAutoPoints = 16384;

enum TrackFlags : uint32_t { kAudible = 1, kSwingOn = 2, kHumanOn = 4, kLowCutOn = 8, kHighCutOn = 16, kPitched = 32, kCutItself = 64 };

struct TrackInfo {
    uint32_t kind = 0, flags = 0, stepNote = 60, seed = 0, program = 0, route = 0;
    float gain = 1, pan = 0, swing = 0, human = 0, lowCutHz = 50, highCutHz = 16000, sendA = 0, sendB = 0, eqLow = 0, eqMid = 0, eqHigh = 0, eqMidHz = 1000;
    /** EDIT SOUND (words 18–23): tune in semitones; attack / release / glide in seconds and sustain 0–1, −1 = the
     *  sound's own; decay = how long hits ring (× the sound's own; samples can only get shorter). */
    float sTune = 0, sAttack = -1, sDecay = 1, sSustain = -1, sRelease = -1, sGlide = -1;
};
struct BlockInfo { uint32_t lengthSteps = 16, stepsPerBeat = 4, firstEvent = 0, eventCount = 0; };
struct ClipInfo { uint32_t blockIndex = 0, startTick = 0, lengthTicks = 1, offsetTicks = 0; };
/** inBlock: a FREEZE render of one Pattern; it starts from that Pattern's audio event, never from the song timeline. */
struct AudioClipInfo { uint32_t track = 0, sample = 0, startTick = 0, lengthTicks = 0, srcOffset = 0, fadeIn = 0, fadeOut = 0; float gain = 1, rate = 1; bool reverse = false, inBlock = false; };
struct ReturnInfo { uint32_t type = 0; float levelDb = 0, pan = 0, eqLow = 0, eqHigh = 0, p[8]{}; };
struct FinishInfo { uint32_t flags = 0; float toneLow = 0, toneHigh = 0, glue = 0, warmth = 0, width = 0, gainDb = 0, ceilingDb = -1; };
struct BusInfo { float db = 0, pan = 0; };
struct ConsoleInfo {
    ReturnInfo ret[2]; float masterDb = 0, masterLow = 0, masterHigh = 0, width = 1, balance = 0, drumsDb = 0; bool monoBass = false;
    uint32_t nBuses = 0; BusInfo bus[kMaxUserBuses]; FinishInfo finish;
};
struct InsertInfo { uint32_t owner = 0, type = 0, sidechain = 0xFFFFFFFF; bool bypass = false; float p[8]{}; float mix = 1; };
struct AutoLane { uint32_t track = 0, param = 0, first = 0, count = 0; };
struct AutoPoint { uint32_t tick = 0; float value = 0; };
/** audio: plays audio clip `pitch` (a FREEZE render) instead of a note. */
struct EventInfo { uint32_t track = 0, tick = 0, durTicks = 0, pitch = 60, vel = 100, chance = 100, ratchet = 1; bool isStep = true, audio = false; int32_t nudgeMs = 0; };

struct Snapshot {
    float bpm = 120;
    uint32_t beatsPerBar = 4, nTracks = 0, nBlocks = 0, nClips = 0, nEvents = 0, nAudio = 0, nLanes = 0, nPoints = 0, nInserts = 0;
    ConsoleInfo console;
    InsertInfo inserts[kMaxInserts];
    TrackInfo tracks[kMaxTracks];
    BlockInfo blocks[kMaxBlocks];
    ClipInfo clips[kMaxClips];
    EventInfo events[kMaxEvents];
    AudioClipInfo audio[kMaxAudioClips];
    AutoLane lanes[kMaxAutoLanes];
    AutoPoint points[kMaxAutoPoints];

    uint32_t barTicks() const { return beatsPerBar * kPPQ; }
    uint32_t blockTicks(const BlockInfo& b) const { return b.lengthSteps * (kPPQ / (b.stepsPerBeat ? b.stepsPerBeat : 4)); }
    uint64_t songEndTicks() const {
        uint64_t end = 0;
        for (uint32_t i = 0; i < nClips; ++i) {
            const uint64_t e = uint64_t(clips[i].startTick) + clips[i].lengthTicks;
            if (e > end) end = e;
        }
        for (uint32_t i = 0; i < nAudio; ++i) { if (audio[i].inBlock) continue; const uint64_t e = uint64_t(audio[i].startTick) + audio[i].lengthTicks; if (e > end) end = e; }
        return end;
    }

    /** Returns false (and leaves *this unchanged in meaning) if the data is malformed. */
    bool parse(const uint8_t* data, uint32_t bytes) {
        if (bytes < 48 || (bytes & 3)) return false;
        const uint32_t* w = reinterpret_cast<const uint32_t*>(data);
        const uint32_t words = bytes / 4;
        if (w[0] != kSnapshotMagic || w[1] != kSnapshotVersion) return false;
        float f; std::memcpy(&f, &w[2], 4);
        const uint32_t nt = w[4], nb = w[5], nc = w[6], ne = w[7], na = w[8], nl = w[9], np = w[10], ni = w[11];
        if (nt > kMaxTracks || nb > kMaxBlocks || nc > kMaxClips || ne > kMaxEvents || na > kMaxAudioClips || nl > kMaxAutoLanes || np > kMaxAutoPoints || ni > kMaxInserts) return false;
        if (12 + nt * 24 + nb * 4 + nc * 4 + ne * 8 + na * 12 + nl * 4 + np * 2 + kConsoleWords + ni * kInsertWords > words) return false;
        if (!(f > 10.f && f < 1000.f)) return false;
        bpm = f; beatsPerBar = w[3] ? w[3] : 4; nTracks = nt; nBlocks = nb; nClips = nc; nEvents = ne; nAudio = na; nLanes = nl; nPoints = np; nInserts = ni;
        const uint32_t* p = w + 12;
        auto fl = [](uint32_t u) { float x; std::memcpy(&x, &u, 4); return x; };
        for (uint32_t i = 0; i < nt; ++i, p += 24) {
            TrackInfo& t = tracks[i];
            t.kind = p[0]; t.flags = p[1]; t.gain = fl(p[2]); t.pan = fl(p[3]); t.swing = fl(p[4]); t.human = fl(p[5]);
            t.lowCutHz = fl(p[6]); t.highCutHz = fl(p[7]); t.stepNote = p[8]; t.seed = p[9]; t.program = p[10];
            t.sendA = fl(p[11]); t.sendB = fl(p[12]); t.eqLow = fl(p[13]); t.eqMid = fl(p[14]); t.eqHigh = fl(p[15]); t.route = p[16];
            const float hz = fl(p[17]); t.eqMidHz = hz >= 20.f && hz <= 20000.f ? hz : 1000.f;
            auto own = [&](int k, float lo, float hi) { const float v = fl(p[k]); return v > 0.f && v == v ? std::fmin(hi, std::fmax(lo, v - 1.f)) : -1.f; };
            const float tu = fl(p[18]), dc = fl(p[20]);
            t.sTune = tu == tu ? std::fmin(24.f, std::fmax(-24.f, tu)) : 0.f;
            t.sAttack = own(19, 0.f, 4.f); t.sDecay = dc > 0.f && dc == dc ? std::fmin(4.f, std::fmax(0.05f, dc)) : 1.f;
            t.sSustain = own(21, 0.f, 1.f); t.sRelease = own(22, 0.f, 8.f); t.sGlide = own(23, 0.f, 2.f);
        }
        for (uint32_t i = 0; i < nb; ++i, p += 4) {
            BlockInfo& b = blocks[i];
            b.lengthSteps = p[0] ? p[0] : 16; b.stepsPerBeat = p[1] ? p[1] : 4; b.firstEvent = p[2]; b.eventCount = p[3];
            if (b.firstEvent + b.eventCount > ne) return false;
        }
        for (uint32_t i = 0; i < nc; ++i, p += 4) {
            ClipInfo& c = clips[i];
            c.blockIndex = p[0]; c.startTick = p[1]; c.lengthTicks = p[2] ? p[2] : 1; c.offsetTicks = p[3];
            if (c.blockIndex >= nb) return false;
        }
        for (uint32_t i = 0; i < ne; ++i, p += 8) {
            EventInfo& e = events[i];
            e.track = p[0]; e.tick = p[1]; e.durTicks = p[2]; e.pitch = p[3]; e.vel = p[4]; e.chance = p[5];
            e.ratchet = (p[6] & 0xFF) ? (p[6] & 0xFF) : 1; e.isStep = (p[6] >> 8) & 1; e.audio = (p[6] >> 9) & 1; e.nudgeMs = int32_t(p[7]);
            if (e.track >= nt || (e.audio && e.pitch >= na)) return false;
        }
        for (uint32_t i = 0; i < na; ++i, p += 12) {
            AudioClipInfo& a = audio[i];
            a.track = p[0]; a.sample = p[1]; a.startTick = p[2]; a.lengthTicks = p[3]; a.srcOffset = p[4]; a.gain = fl(p[5]);
            a.fadeIn = p[6]; a.fadeOut = p[7]; a.rate = fl(p[8]); a.reverse = (p[9] & 1) != 0; a.inBlock = (p[9] & 2) != 0;
            if (a.track >= nt || !(a.rate > 0.01f && a.rate < 100.f)) return false;
        }
        for (uint32_t i = 0; i < nl; ++i, p += 4) {
            AutoLane& l = lanes[i];
            l.track = p[0]; l.param = p[1]; l.first = p[2]; l.count = p[3];
            if (l.track >= nt || l.param > 6 || l.first + l.count > np) return false;
        }
        for (uint32_t i = 0; i < np; ++i, p += 2) { points[i].tick = p[0]; points[i].value = fl(p[1]); }
        for (int r = 0; r < 2; ++r, p += 16) {
            ReturnInfo& ri = console.ret[r];
            ri.type = p[0]; ri.levelDb = fl(p[1]); ri.pan = fl(p[2]); ri.eqLow = fl(p[3]); ri.eqHigh = fl(p[4]);
            for (int k = 0; k < 8; ++k) ri.p[k] = fl(p[5 + k]);
        }
        console.masterDb = fl(p[0]); console.masterLow = fl(p[1]); console.masterHigh = fl(p[2]); console.width = fl(p[3]); console.balance = fl(p[4]);
        console.monoBass = (p[5] & 1) != 0; p += 8;
        console.drumsDb = fl(p[0]); console.nBuses = p[1] <= uint32_t(kMaxUserBuses) ? p[1] : 0; p += 4;
        { FinishInfo& fi = console.finish; fi.flags = p[0]; fi.toneLow = fl(p[1]); fi.toneHigh = fl(p[2]); fi.glue = fl(p[3]); fi.warmth = fl(p[4]);
          fi.width = fl(p[5]); fi.gainDb = fl(p[6]); fi.ceilingDb = fl(p[7]); p += 12; }
        for (int b = 0; b < kMaxUserBuses; ++b, p += 4) { console.bus[b].db = fl(p[0]); console.bus[b].pan = fl(p[1]); }
        for (uint32_t i = 0; i < nt; ++i) if (tracks[i].route >= 2 + console.nBuses) return false;
        for (uint32_t i = 0; i < ni; ++i, p += kInsertWords) {
            InsertInfo& in = inserts[i];
            in.owner = p[0]; in.type = p[1]; in.bypass = p[2] != 0; in.sidechain = p[3];
            for (int k = 0; k < 8; ++k) in.p[k] = fl(p[4 + k]);
            const float mx = fl(p[12]); in.mix = mx >= 0.f && mx <= 1.f ? mx : 1.f;
            if (in.owner >= nt && in.owner != kOwnerDrums && in.owner != kOwnerMaster && !(in.owner >= kOwnerBus0 && in.owner < kOwnerBus0 + console.nBuses)) return false;
        }
        return true;
    }
};

} // namespace padlab
