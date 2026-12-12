// Builds engine snapshots in C++ for tests (mirror of packages/engine/src/snapshot.ts).
#pragma once
#include "engine/snapshot.h"
#include <vector>

namespace padlab::test {

struct W {
    struct T { uint32_t kind = 0, flags = kAudible, stepNote = 36, seed = 1, program = 0, route = 0; float gain = 1, pan = 0, swing = 0, human = 0, lowCut = 50, highCut = 16000, sendA = 0, sendB = 0, eqLow = 0, eqMid = 0, eqHigh = 0, eqMidHz = 1000;
                float sTune = 0, sAttack = 0, sDecay = 0, sSustain = 0, sRelease = 0, sGlide = 0; };   // EDIT SOUND words as written (0 = own)
    struct B { uint32_t lengthSteps = 16, stepsPerBeat = 4; std::vector<EventInfo> ev; };
    struct C { uint32_t block, startBar, lengthBars, offsetSteps = 0; };
    struct A { uint32_t track, sample, startTick, lengthTicks, srcOffset = 0; float gain = 1; uint32_t fadeIn = 0, fadeOut = 0; float rate = 1; bool reverse = false; };
    struct Lane { uint32_t track, param; std::vector<std::pair<uint32_t, float>> pts; };
    struct Ret { uint32_t type = 0; float levelDb = 0, pan = 0, eqLow = 0, eqHigh = 0, p[8]{}; };
    struct Ins { uint32_t owner, type; bool bypass = false; uint32_t sc = 0xFFFFFFFF; float p[8]{}; float mix = 1; };
    struct Bus { float db = 0, pan = 0; };
    struct Fin { uint32_t flags = 0; float toneLow = 0, toneHigh = 0, glue = 0, warmth = 0, width = 0, gainDb = 0, ceilingDb = -1; } fin;
    Ret ret[2]; float masterDb = 0, masterLow = 0, masterHigh = 0, width = 1, balance = 0, drumsDb = 0; bool monoBass = false; std::vector<Bus> buses; std::vector<Ins> inserts;
    float bpm = 120; std::vector<T> tracks; std::vector<B> blocks; std::vector<C> clips; std::vector<A> audio; std::vector<Lane> lanes;

    std::vector<uint8_t> bytes() const {
        std::vector<uint32_t> w;
        auto f = [](float x) { uint32_t u; std::memcpy(&u, &x, 4); return u; };
        uint32_t ne = 0; for (auto& b : blocks) ne += uint32_t(b.ev.size());
        uint32_t np = 0; for (auto& l : lanes) np += uint32_t(l.pts.size());
        w = { kSnapshotMagic, kSnapshotVersion, f(bpm), 4, uint32_t(tracks.size()), uint32_t(blocks.size()), uint32_t(clips.size()), ne,
              uint32_t(audio.size()), uint32_t(lanes.size()), np, uint32_t(inserts.size()) };
        for (auto& t : tracks) { uint32_t r[24] = { t.kind, t.flags, f(t.gain), f(t.pan), f(t.swing), f(t.human), f(t.lowCut), f(t.highCut), t.stepNote, t.seed, t.program, f(t.sendA), f(t.sendB), f(t.eqLow), f(t.eqMid), f(t.eqHigh), t.route, f(t.eqMidHz), f(t.sTune), f(t.sAttack), f(t.sDecay), f(t.sSustain), f(t.sRelease), f(t.sGlide) }; w.insert(w.end(), r, r + 24); }
        uint32_t first = 0;
        for (auto& b : blocks) { uint32_t r[4] = { b.lengthSteps, b.stepsPerBeat, first, uint32_t(b.ev.size()) }; w.insert(w.end(), r, r + 4); first += uint32_t(b.ev.size()); }
        for (auto& c : clips) { const uint32_t stepT = kPPQ / blocks[c.block].stepsPerBeat; uint32_t r[4] = { c.block, c.startBar * 4 * kPPQ, c.lengthBars * 4 * kPPQ, c.offsetSteps * stepT }; w.insert(w.end(), r, r + 4); }
        for (auto& b : blocks) for (auto& e : b.ev) {
            uint32_t r[8] = { e.track, e.tick, e.durTicks, e.pitch, e.vel, e.chance, (e.ratchet & 0xFF) | (e.isStep ? 0x100u : 0u), uint32_t(e.nudgeMs) };
            w.insert(w.end(), r, r + 8);
        }
        for (auto& a : audio) { uint32_t r[12] = { a.track, a.sample, a.startTick, a.lengthTicks, a.srcOffset, f(a.gain), a.fadeIn, a.fadeOut, f(a.rate), a.reverse ? 1u : 0u, 0, 0 }; w.insert(w.end(), r, r + 12); }
        uint32_t firstPt = 0;
        for (auto& l : lanes) { uint32_t r[4] = { l.track, l.param, firstPt, uint32_t(l.pts.size()) }; w.insert(w.end(), r, r + 4); firstPt += uint32_t(l.pts.size()); }
        for (auto& l : lanes) for (auto& p : l.pts) { w.push_back(p.first); w.push_back(f(p.second)); }
        for (auto& r : ret) { uint32_t q[16] = { r.type, f(r.levelDb), f(r.pan), f(r.eqLow), f(r.eqHigh) }; for (int k = 0; k < 8; ++k) q[5 + k] = f(r.p[k]); w.insert(w.end(), q, q + 16); }
        { uint32_t q[8] = { f(masterDb), f(masterLow), f(masterHigh), f(width), f(balance), monoBass ? 1u : 0u }; w.insert(w.end(), q, q + 8); }
        { uint32_t q[4] = { f(drumsDb), uint32_t(buses.size()) }; w.insert(w.end(), q, q + 4); }
        { uint32_t q[12] = { fin.flags, f(fin.toneLow), f(fin.toneHigh), f(fin.glue), f(fin.warmth), f(fin.width), f(fin.gainDb), f(fin.ceilingDb) }; w.insert(w.end(), q, q + 12); }
        for (int b = 0; b < kMaxUserBuses; ++b) { const Bus u = b < int(buses.size()) ? buses[size_t(b)] : Bus{}; uint32_t q[4] = { f(u.db), f(u.pan) }; w.insert(w.end(), q, q + 4); }
        for (auto& in : inserts) { uint32_t q[16] = { in.owner, in.type, in.bypass ? 1u : 0u, in.sc }; for (int k = 0; k < 8; ++k) q[4 + k] = f(in.p[k]); q[12] = f(in.mix); w.insert(w.end(), q, q + 16); }
        std::vector<uint8_t> out(w.size() * 4); std::memcpy(out.data(), w.data(), out.size()); return out;
    }
};

inline EventInfo step(uint32_t track, uint32_t i, uint32_t vel = 100, uint32_t stepsPerBeat = 4) {
    EventInfo e; e.track = track; e.tick = i * (kPPQ / stepsPerBeat); e.vel = vel; e.isStep = true; return e;
}

} // namespace padlab::test
