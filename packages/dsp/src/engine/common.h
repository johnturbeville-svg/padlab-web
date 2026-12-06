// Shared constants and small DSP helpers for the PADLAB engine. Header-only, no allocation.
#pragma once
#include <cmath>
#include <cstdint>
#include <cstring>

namespace padlab {

constexpr int kPPQ = 960;
constexpr int kMaxTracks = 64;
constexpr int kMaxBlocks = 256;
constexpr int kMaxClips = 2048;
constexpr int kMaxEvents = 65536;
constexpr int kMaxVoices = 128;
constexpr int kMaxPending = 4096;
constexpr int kChunk = 128;          // internal render chunk
constexpr int kMaxBlockFrames = 1024; // largest pd_process() call
constexpr double kPi = 3.14159265358979323846;

inline float dbToGain(float db) { return db <= -60.0f ? 0.0f : std::pow(10.0f, db / 20.0f); }

/** Repeatable per-note randomness (native "seeded per note"): a hash, not a stateful generator. */
inline uint32_t hash32(uint32_t x) {
    x ^= x >> 16; x *= 0x7feb352dU; x ^= x >> 15; x *= 0x846ca68bU; x ^= x >> 16; return x;
}
inline uint32_t hashMix(uint32_t a, uint32_t b) { return hash32(a ^ (b + 0x9e3779b9U + (a << 6) + (a >> 2))); }
/** Uniform in [-1, 1). */
inline double hashSigned(uint32_t h) { return (h / 4294967296.0) * 2.0 - 1.0; }
inline double hashUnit(uint32_t h) { return h / 4294967296.0; }

/** RBJ biquad, transposed direct form II. */
struct Biquad {
    float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, z1 = 0, z2 = 0;
    void reset() { z1 = z2 = 0; }
    void identity() { b0 = 1; b1 = b2 = a1 = a2 = 0; }
    void set(double sr, double f0, double q, bool highpass) {
        const double w = 2.0 * kPi * f0 / sr, c = std::cos(w), alpha = std::sin(w) / (2.0 * q), a0 = 1.0 + alpha;
        if (highpass) { b0 = float((1 + c) / 2 / a0); b1 = float(-(1 + c) / a0); b2 = b0; }
        else { b0 = float((1 - c) / 2 / a0); b1 = float((1 - c) / a0); b2 = b0; }
        a1 = float(-2 * c / a0); a2 = float((1 - alpha) / a0);
    }
    inline float process(float x) {
        const float y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        return y;
    }
};

/** One-pole lowpass state variable (cheap tone filter for test voices). */
struct OnePole {
    float y = 0;
    inline float process(float x, float coef) { y += coef * (x - y); return y; }
};

} // namespace padlab
