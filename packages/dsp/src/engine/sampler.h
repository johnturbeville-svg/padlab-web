// Sample player for the PADLAB sound library (W04): multi-velocity, round robin, loops, choke groups,
// cubic interpolation. Sample data lives in memory the app allocates while loading an instrument;
// nothing here allocates on the audio thread.
#pragma once
#include "common.h"

namespace padlab {

constexpr int kMaxSamples = 16384;
constexpr int kMaxZones = 32768;
constexpr int kMaxInstruments = 256;

struct SampleBuf { const int16_t* data = nullptr; uint32_t frames = 0; uint32_t channels = 1; };

struct SZone {
    uint32_t sample = 0, loopStart = 0, loopEnd = 0;
    uint8_t lokey = 0, hikey = 127, root = 60, lovel = 1, hivel = 127, rr = 1, rrCount = 1, release = 0;
    int16_t group = -1, offBy = -1;
    float tuneRatio = 1, gain = 1, panL = 1, panR = 1;
    bool loop = false;
};

struct SInstrument {
    bool loaded = false, oneShot = false;
    uint32_t firstZone = 0, zoneCount = 0;
    float attack = 0.001f, decay = 0, sustain = 1, release = 0.3f, velCurve = 1.5f;
    uint32_t rrCounter[128]{};
};

class SampleBank {
public:
    SampleBuf samples[kMaxSamples];
    SZone zones[kMaxZones];
    SInstrument inst[kMaxInstruments];
    uint32_t zoneTop = 0;

    void setSample(uint32_t i, const int16_t* d, uint32_t frames, uint32_t ch) { if (i < kMaxSamples) samples[i] = { d, frames, ch ? ch : 1 }; }

    /**
     * Instrument definition from the app (little-endian 32-bit words):
     *   attack, decay, sustain, release, velCurve (f32), flags (bit 0 = one-shot: drums ignore note length), zoneCount
     *   then 16 words per zone: sample, lokey, hikey, root, lovel, hivel, rr, rrCount, release, group+1, offBy+1,
     *   tune cents (f32), gain dB (f32), pan (f32), loopStart, loopEnd (0 = no loop)
     */
    bool loadInstrument(uint32_t id, const uint8_t* bytes, uint32_t n) {
        if (id >= kMaxInstruments || n < 28) return false;
        const uint32_t* w = reinterpret_cast<const uint32_t*>(bytes);
        auto f = [&](uint32_t i) { float x; std::memcpy(&x, &w[i], 4); return x; };
        const uint32_t flags = w[5], count = w[6];
        if (28 + count * 64 > n) return false;
        // Reuse this instrument's old zone slots if they fit, else append.
        SInstrument& in = inst[id];
        uint32_t first = (in.zoneCount >= count && in.zoneCount) ? in.firstZone : zoneTop;
        if (first + count > kMaxZones) return false;
        if (first == zoneTop) zoneTop += count;
        for (uint32_t z = 0; z < count; ++z) {
            const uint32_t* q = w + 7 + z * 16;
            SZone& s = zones[first + z];
            s.sample = q[0]; s.lokey = uint8_t(q[1]); s.hikey = uint8_t(q[2]); s.root = uint8_t(q[3]);
            s.lovel = uint8_t(q[4]); s.hivel = uint8_t(q[5]); s.rr = uint8_t(q[6] ? q[6] : 1); s.rrCount = uint8_t(q[7] ? q[7] : 1);
            s.release = uint8_t(q[8]); s.group = int16_t(int(q[9]) - 1); s.offBy = int16_t(int(q[10]) - 1);
            float tune, gainDb, pan; std::memcpy(&tune, &q[11], 4); std::memcpy(&gainDb, &q[12], 4); std::memcpy(&pan, &q[13], 4);
            s.tuneRatio = float(std::pow(2.0, tune / 1200.0));
            s.gain = float(std::pow(10.0, gainDb / 20.0));
            const double a = (std::fmax(-1.f, std::fmin(1.f, pan)) + 1.0) * kPi / 4.0;
            s.panL = float(std::cos(a) * std::sqrt(2.0)); s.panR = float(std::sin(a) * std::sqrt(2.0));
            s.loopStart = q[14]; s.loopEnd = q[15]; s.loop = s.loopEnd > s.loopStart + 64;
        }
        in.firstZone = first; in.zoneCount = count;
        in.attack = f(0); in.decay = f(1); in.sustain = f(2); in.release = f(3); in.velCurve = f(4) > 0 ? f(4) : 1.5f; in.oneShot = (flags & 1) != 0;
        std::memset(in.rrCounter, 0, sizeof in.rrCounter);
        in.loaded = true;
        return true;
    }

    void unloadInstrument(uint32_t id) { if (id < kMaxInstruments) inst[id].loaded = false; }
    void resetRoundRobin() { for (auto& i : inst) std::memset(i.rrCounter, 0, sizeof i.rrCounter); }

    /** The zone to play for this note, or -1. Advances the round robin. */
    int pick(uint32_t id, uint32_t pitch, uint32_t vel) {
        if (id >= kMaxInstruments || !inst[id].loaded || pitch > 127) return -1;
        SInstrument& in = inst[id];
        // Round robin: the n-th hit on this key plays zone rr == n % rrCount + 1.
        int found = -1, fallback = -1;
        uint32_t turn = in.rrCounter[pitch];
        for (uint32_t z = in.firstZone; z < in.firstZone + in.zoneCount; ++z) {
            const SZone& s = zones[z];
            if (s.release || pitch < s.lokey || pitch > s.hikey || vel < s.lovel || vel > s.hivel) continue;
            if (fallback < 0) fallback = int(z);
            if (s.rr == (turn % s.rrCount) + 1) { found = int(z); break; }
        }
        in.rrCounter[pitch] = turn + 1;
        return found >= 0 ? found : fallback;
    }
};

/** One playing sample. */
struct SamplerVoice {
    const SZone* zone = nullptr;
    const SampleBuf* buf = nullptr;
    double pos = 0, step = 1;
    float gain = 1, env = 0, attackInc = 1, decayCoef = 1, sustain = 1, releaseCoef = 0.999f;
    int stage = 0;   // 0 attack, 1 decay/sustain, 2 release, 3 fast choke
    int16_t group = -1;

    void start(const SZone& z, const SampleBuf& b, const SInstrument& in, uint32_t pitch, uint32_t vel, double sr) {
        zone = &z; buf = &b; pos = 0; endPos = 1e300;
        step = std::pow(2.0, (double(pitch) - z.root) / 12.0) * z.tuneRatio;
        gain = z.gain * float(std::pow(vel / 127.0, in.velCurve));
        attackInc = in.attack > 0.0005f ? float(1.0 / (in.attack * sr)) : 1.f;
        decayCoef = in.decay > 0 ? float(std::exp(-1.0 / (in.decay * sr / 5.0))) : 0.f;
        sustain = in.sustain;
        releaseCoef = float(std::exp(std::log(0.001) / (std::fmax(0.01f, in.release) * sr)));
        env = attackInc >= 1.f ? 1.f : 0.f; stage = env >= 1.f ? 1 : 0;
        group = z.group;
    }
    double endPos = 1e300;   // EDIT SOUND decay < 1: the hit fades out here
    float endCoef = 1.f;
    /** EDIT SOUND after start(): tune (semitones), attack / sustain / release (−1 = the instrument's own), and a decay
     *  scale below 1 that shortens the sample (a sample can't ring longer than it is). */
    void edit(float semis, float attack, float decayScale, float sus, float rel, double sr) {
        if (semis != 0.f) step *= std::pow(2.0, semis / 12.0);
        if (attack >= 0.f) { attackInc = attack > 0.0005f ? float(1.0 / (attack * sr)) : 1.f; env = attackInc >= 1.f ? 1.f : 0.f; stage = env >= 1.f ? 1 : 0; }
        if (sus >= 0.f) sustain = sus;
        if (rel >= 0.f) releaseCoef = float(std::exp(std::log(0.001) / (std::fmax(0.01f, rel) * sr)));
        if (decayScale < 1.f && buf) { endPos = double(buf->frames) * decayScale; endCoef = float(std::exp(std::log(0.001) / (0.04 * sr))); }
    }
    void release() { if (stage < 2) stage = 2; }
    void choke(double sr) { stage = 3; releaseCoef = float(std::exp(std::log(0.001) / (0.008 * sr))); }

    /** Adds n stereo samples. Returns false when finished. */
    bool render(float* L, float* R, int n) {
        const int16_t* d = buf->data;
        const int64_t frames = buf->frames;
        const uint32_t ch = buf->channels;
        if (!d || frames < 4) return false;
        const float k = 1.f / 32768.f;
        for (int i = 0; i < n; ++i) {
            switch (stage) {
            case 0: env += attackInc; if (env >= 1.f) { env = 1.f; stage = 1; } break;
            case 1: env = sustain + (env - sustain) * decayCoef; break;
            default: env *= releaseCoef; if (env < 1e-4f) return false;
            }
            int64_t ip = int64_t(pos);
            if (ip >= frames - 2) return false;
            const float t = float(pos - double(ip));
            // 4-point cubic Hermite interpolation (clean when the sample is played away from its root note).
            auto at = [&](int64_t j, uint32_t c) -> float { j = j < 0 ? 0 : j; return d[j * ch + c] * k; };
            float out[2] = { 0.f, 0.f };
            for (uint32_t c = 0; c < ch && c < 2; ++c) {
                const float y0 = at(ip - 1, c), y1 = at(ip, c), y2 = at(ip + 1, c), y3 = at(ip + 2, c);
                const float c1 = 0.5f * (y2 - y0), c2 = y0 - 2.5f * y1 + 2.f * y2 - 0.5f * y3, c3 = 0.5f * (y3 - y0) + 1.5f * (y1 - y2);
                out[c] = ((c3 * t + c2) * t + c1) * t + y1;
            }
            if (ch == 1) out[1] = out[0];
            const float g = gain * env;
            L[i] += out[0] * g * zone->panL;
            R[i] += out[1] * g * zone->panR;
            pos += step;
            if (pos >= endPos && stage < 2) { stage = 2; releaseCoef = endCoef; }
            if (zone->loop && pos >= zone->loopEnd) pos -= double(zone->loopEnd - zone->loopStart);
        }
        return true;
    }
};

} // namespace padlab
