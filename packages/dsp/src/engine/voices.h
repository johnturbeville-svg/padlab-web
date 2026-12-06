// TEST VOICES for W03 — simple built-in sounds so the transport can be heard and tested.
// W04 replaces them with the GM engine, the kits and the VR.FX devices from vrfx_core.
// Not the plugins' sound. No allocation.
#pragma once
#include "common.h"
#include "sampler.h"
#include "synth_presets.h"

namespace padlab {

enum VoiceKind : uint32_t { kKick = 0, kSnare, kHat, kOpenHat, kCymbal, kPerc, kConga, kSub, kBass, kKeys, kPad, kLead, kClap, kClick, kSampler = 20, kSynth = 21, kDrumSynth = 22, kAudio = 23 };

/** An audio clip on an ARRANGE audio lane: plays a stretch of a file with gain, fades, reverse and speed. */
struct AudioClipVoice {
    const SampleBuf* buf = nullptr;
    double pos = 0, step = 1;          // frames in the file, frames per output sample (negative = reverse)
    float gain = 1;
    int64_t clipStart = 0, clipEnd = 0, fadeIn = 0, fadeOut = 0;   // absolute sample positions / lengths

    bool render(float* L, float* R, int n, int64_t s0) {
        if (!buf || !buf->data) return false;
        const int16_t* d = buf->data; const int64_t frames = buf->frames; const uint32_t ch = buf->channels;
        const float k = 1.f / 32768.f;
        for (int i = 0; i < n; ++i) {
            const int64_t s = s0 + i;
            if (s >= clipEnd) return false;
            if (pos < 0 || pos >= double(frames - 1)) return false;
            const int64_t ip = int64_t(pos); const float t = float(pos - double(ip));
            float g = gain;
            if (fadeIn > 0 && s - clipStart < fadeIn) g *= float(s - clipStart) / float(fadeIn);
            if (fadeOut > 0 && clipEnd - s < fadeOut) g *= float(clipEnd - s) / float(fadeOut);
            const float l0 = d[ip * ch] * k, l1 = d[(ip + 1) * ch] * k;
            const float l = l0 + (l1 - l0) * t;
            float r = l;
            if (ch > 1) { const float r0 = d[ip * ch + 1] * k, r1 = d[(ip + 1) * ch + 1] * k; r = r0 + (r1 - r0) * t; }
            L[i] += l * g; R[i] += r * g;
            pos += step;
        }
        return true;
    }
};

struct Voice {
    bool active = false;
    uint32_t kind = 0, track = 0, pitch = 0, startOrder = 0;
    double phase = 0, phase2 = 0, freq = 110, targetFreq = 110;
    float vel = 1, env = 0, age = 0;
    bool gate = false;
    int64_t offAt = -1;    // absolute sample of note-off (gated kinds), -1 = none
    uint32_t noise = 1;
    OnePole lp;
    SamplerVoice sv;   // used when kind == kSampler
    SynthVoice syn;    // kind == kSynth
    DrumSynthVoice drum; // kind == kDrumSynth
    AudioClipVoice clip; // kind == kAudio

    inline float rnd() { noise = noise * 1664525u + 1013904223u; return (noise >> 8) * (1.0f / 8388608.0f) - 1.0f; }

    /** Renders and ADDS n samples into out (mono). Returns false when the voice has finished. */
    bool render(float* out, int n, double sr, int64_t sampleAt) {
        const float dt = float(1.0 / sr);
        for (int i = 0; i < n; ++i) {
            if (offAt >= 0 && sampleAt + i >= offAt) gate = false;
            float s = 0;
            const float t = age;
            switch (kind) {
            case kKick: {
                const double f = 48.0 + 117.0 * std::exp(-t / 0.035);
                phase += 2 * kPi * f / sr;
                s = float(std::sin(phase)) * std::exp(-t / 0.18f) + (t < 0.003f ? 0.4f * rnd() : 0.f);
                if (t > 0.7f) return false;
                break; }
            case kSnare: {
                phase += 2 * kPi * 185.0 / sr;
                s = 0.45f * float(std::sin(phase)) * std::exp(-t / 0.05f) + 0.6f * (rnd() - lp.process(rnd(), 0.25f)) * std::exp(-t / 0.07f);
                if (t > 0.4f) return false;
                break; }
            case kClap: {
                const float burst = (t < 0.03f) ? (std::fmod(t, 0.011f) < 0.004f ? 1.f : 0.25f) : std::exp(-(t - 0.03f) / 0.08f);
                s = 0.7f * (rnd() - lp.process(rnd(), 0.15f)) * burst;
                if (t > 0.4f) return false;
                break; }
            case kHat: case kOpenHat: case kCymbal: {
                const float decay = kind == kHat ? 0.025f : kind == kOpenHat ? 0.16f : 0.6f;
                const float x = rnd();
                s = 0.35f * (x - lp.process(x, 0.6f)) * std::exp(-t / decay);
                if (t > decay * 7) return false;
                break; }
            case kPerc: {
                phase += 2 * kPi * 1800.0 * std::pow(2.0, (int(pitch) - 75) / 12.0) / sr;
                s = 0.5f * float(std::sin(phase)) * std::exp(-t / 0.02f);
                if (t > 0.15f) return false;
                break; }
            case kConga: {
                const double f = targetFreq * (1.0 + 0.5 * std::exp(-t / 0.008));
                phase += 2 * kPi * f / sr;
                s = 0.7f * float(std::sin(phase)) * std::exp(-t / 0.12f) + (t < 0.004f ? 0.2f * rnd() : 0.f);
                if (t > 0.6f) return false;
                break; }
            case kSub: {
                freq += (targetFreq - freq) * (1.0 - std::exp(-1.0 / (0.09 * sr)));   // 90 ms glide
                phase += 2 * kPi * freq / sr;
                env = gate && t < 1.6f ? std::fmin(1.f, env + dt / 0.004f) : env * std::exp(-dt / 0.3f);
                s = 0.8f * std::tanh(1.6f * float(std::sin(phase))) * env;
                if (!gate && env < 1e-4f) return false;
                break; }
            default: { // kBass, kKeys, kPad, kLead
                const float atk = kind == kPad ? 0.3f : kind == kLead ? 0.005f : 0.003f;
                const float rel = kind == kPad ? 0.8f : kind == kKeys ? 0.4f : 0.08f;
                phase += targetFreq / sr; phase -= std::floor(phase);
                phase2 += targetFreq * 1.006 / sr; phase2 -= std::floor(phase2);
                float raw;
                if (kind == kKeys) raw = float(std::sin(2 * kPi * phase)) + 0.3f * float(std::sin(4 * kPi * phase));
                else if (kind == kLead) raw = phase < 0.5 ? 0.6f : -0.6f;
                else raw = float(2 * phase - 1) * 0.5f + float(2 * phase2 - 1) * 0.5f;
                const float bright = kind == kBass ? 0.08f + 0.3f * std::exp(-t / 0.15f) : kind == kPad ? 0.06f : 0.25f;
                raw = lp.process(raw, bright);
                if (gate) env = std::fmin(1.f, env + dt / atk) * (kind == kKeys ? std::exp(-dt / 1.2f) : 1.f);
                else env *= std::exp(-dt / rel);
                s = 0.35f * raw * env;
                if (!gate && env < 1e-4f) return false;
                break; }
            case kClick: {
                phase += 2 * kPi * targetFreq / sr;
                s = 0.5f * float(std::sin(phase)) * std::exp(-t / 0.012f);
                if (t > 0.06f) return false;
                break; }
            }
            out[i] += 0.55f * s * vel;   // headroom: 12 tracks summed
            age += dt;
        }
        return true;
    }
};

inline bool kindIsGated(uint32_t k) { return k == kSub || k == kBass || k == kKeys || k == kPad || k == kLead; }

} // namespace padlab
