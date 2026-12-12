// PADLAB synth engine (W04) — the sounds that are better made than recorded:
//   • VA: band-limited (PolyBLEP) oscillators, unison with stereo spread, zero-delay-feedback ladder and SVF filters,
//     exponential envelopes, LFO, glide — synth leads, pads, basses, brass and FX
//   • FM electric piano (two 2-operator stacks with velocity-sensitive tine)
//   • Tonewheel organ (9 drawbars, key click, percussion) through a rotary-speaker model
//   • Modeled plucked strings (Karplus–Strong with pick position and body filter) — guitars, basses, sitar
//   • 808-style drum synthesis (Kit 2)
// Presets for every General MIDI program the sample library doesn't cover are in synth_presets.h.
// No allocation on the audio thread.
#pragma once
#include "common.h"
#include <algorithm>

namespace padlab {

enum class Engine2 : uint8_t { VA = 0, FMPiano, Organ, Pluck };
enum class Wave : uint8_t { Saw = 0, Square, Triangle, Sine, Pulse, Noise };

struct SynthPreset {
    Engine2 engine = Engine2::VA;
    // VA
    Wave w1 = Wave::Saw, w2 = Wave::Saw;
    float mix2 = 0, oct2 = 0, detune2 = 0.08f /*semitones*/, sub = 0, noise = 0, pulseWidth = 0.5f;
    int unison = 1; float spread = 0.15f /*semitones*/, width = 0.6f;
    bool ladder = true; float cutoff = 4000, reso = 0.2f, envAmt = 0, keyTrack = 0.5f, drive = 0;
    float fA = 0.005f, fD = 0.3f, fS = 0.5f, fR = 0.3f;    // filter envelope
    float aA = 0.005f, aD = 0.2f, aS = 1, aR = 0.25f;       // amp envelope
    float lfoRate = 5, vibrato = 0 /*semitones*/, vibDelay = 0.3f, lfoFilter = 0 /*octaves*/, trem = 0;
    float glide = 0; bool mono = false;
    float tune = 0;   // EDIT SOUND: semitones
    float pitchEnv = 0 /*semitones*/, pitchDecay = 0.05f;
    // FM piano / Pluck / Organ
    float fmIndex = 1.5f, fmRatio = 1, tine = 0.6f, bell = 0.25f;
    float pluckDamp = 0.5f, pluckBright = 0.7f, pickPos = 0.2f, body = 0.5f, dist = 0;
    float drawbars[9] = { 8, 8, 8, 0, 0, 0, 0, 0, 0 }; float rotary = 1, perc = 0, click = 0.3f;
    float gain = 0.5f;
};

// ---------- small building blocks ----------
inline float polyBlep(double t, double dt) {
    if (t < dt) { t /= dt; return float(t + t - t * t - 1.0); }
    if (t > 1.0 - dt) { t = (t - 1.0) / dt; return float(t * t + t + t + 1.0); }
    return 0.f;
}
struct Osc {
    double ph = 0; float triState = 0;
    inline float tick(Wave w, double dt, float pw, uint32_t& rng) {
        ph += dt; if (ph >= 1.0) ph -= 1.0;
        switch (w) {
        case Wave::Saw: return float(2.0 * ph - 1.0) - polyBlep(ph, dt);
        case Wave::Square: case Wave::Pulse: {
            const double p = w == Wave::Square ? 0.5 : pw;
            float v = ph < p ? 1.f : -1.f;
            v += polyBlep(ph, dt);
            double t2 = ph - p; if (t2 < 0) t2 += 1.0;
            v -= polyBlep(t2, dt);
            return v;
        }
        case Wave::Triangle: {   // integrated band-limited square
            float sq = ph < 0.5 ? 1.f : -1.f; sq += polyBlep(ph, dt); double t2 = ph + 0.5; if (t2 >= 1) t2 -= 1; sq -= polyBlep(t2, dt);
            triState = float(dt * 4.0) * sq + (1.f - float(dt) * 0.5f) * triState;   // leaky integrator
            return triState;
        }
        case Wave::Sine: return float(std::sin(2.0 * kPi * ph));
        case Wave::Noise: rng = rng * 1664525u + 1013904223u; return (rng >> 8) * (2.f / 16777216.f) - 1.f;
        }
        return 0.f;
    }
};

/** Exponential ADSR (times in seconds). */
struct Adsr {
    float v = 0, aInc = 1, dCoef = 0, sus = 1, rCoef = 0; int stage = 4;   // 0 A,1 D,2 S,3 R,4 off
    void set(float a, float d, float s, float r, double sr) {
        aInc = a > 0.0005f ? float(1.0 / (a * sr)) : 1.f;
        dCoef = float(std::exp(-1.0 / (std::fmax(0.001f, d) * sr / 4.6)));
        rCoef = float(std::exp(-1.0 / (std::fmax(0.003f, r) * sr / 4.6)));
        sus = s;
    }
    void on() { stage = 0; }
    void off() { if (stage < 3) stage = 3; }
    /** CUT ITSELF: a 6 ms fade, the next note takes over. */
    void cut(double sr) { if (stage < 4) { stage = 3; rCoef = float(std::exp(-1.0 / (0.006 * sr / 4.6))); } }
    inline float tick() {
        switch (stage) {
        case 0: v += aInc; if (v >= 1.f) { v = 1.f; stage = 1; } break;
        case 1: v = sus + (v - sus) * dCoef; if (std::fabs(v - sus) < 1e-4f) stage = 2; break;
        case 2: v = sus; break;
        case 3: v *= rCoef; if (v < 1e-5f) { v = 0; stage = 4; } break;
        default: v = 0;
        }
        return v;
    }
};

/** Zero-delay-feedback 4-pole ladder (Zavalishin TPT form) with tanh input drive. */
struct Ladder {
    float s[4]{};
    inline float tick(float x, float g /*tan(pi fc/sr)*/, float k /*0..4*/, float drive) {
        const float G = g / (1.f + g);
        // Estimate the feedback with the previous states (one-step solve).
        const float S = G * G * G * s[0] + G * G * s[1] + G * s[2] + s[3];
        const float G4 = G * G * G * G;
        float u = (x * (1.f + drive * 2.f) - k * S * (1.f - G)) / (1.f + k * G4);
        u = std::tanh(u);
        float y = u;
        for (int i = 0; i < 4; ++i) { const float v = (y - s[i]) * G; const float o = v + s[i]; s[i] = o + v; y = o; }
        return y;
    }
};
/** Zero-delay-feedback state-variable filter, lowpass output. */
struct Svf {
    float ic1 = 0, ic2 = 0;
    inline float tick(float x, float g, float res) {
        const float k = 2.f - 2.f * res, a1 = 1.f / (1.f + g * (g + k)), a2 = g * a1, a3 = g * a2;
        const float v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
        ic1 = 2.f * v1 - ic1; ic2 = 2.f * v2 - ic2;
        return v2;
    }
};

constexpr int kMaxUnison = 7;
constexpr int kPluckLen = 4096;

/** One synth note. */
struct SynthVoice {
    const SynthPreset* p = nullptr;
    double sr = 48000, freq = 440, target = 440, glideCoef = 0;
    float vel = 1, time = 0, lfoPh = 0, panL = 1, panR = 1;
    Adsr amp, fenv;
    Osc o1[kMaxUnison], o2[kMaxUnison], subOsc;
    float uniDetune[kMaxUnison]{}, uniPanL[kMaxUnison]{}, uniPanR[kMaxUnison]{};
    double uniRatio[kMaxUnison]{}, osc2Ratio = 1;
    // Control-rate values (updated every 16 samples): pitch, filter coefficient.
    int ctl = 0; double fCtl = 440; float gCtl = 0.1f; float lfoCtl = 0;
    Ladder lad[2]; Svf svf[2];
    uint32_t rng = 1;
    // FM piano
    double fmPh[4]{}; float fmEnv[3]{};
    // Pluck
    float* line = nullptr; int lineLen = 0, linePos = 0; float lpState = 0, bodyState[2]{}, apState = 0;
    // Organ
    double orgPh[9]{}; float percEnv = 0, clickEnv = 0;

    void start(const SynthPreset& pr, uint32_t pitch, float v01, double sampleRate, float* pluckBuf, uint32_t seed, bool legato) {
        p = &pr; sr = sampleRate; vel = v01; rng = seed | 1u;
        target = 440.0 * std::pow(2.0, (int(pitch) - 69 + double(pr.tune)) / 12.0);
        if (!legato || pr.glide <= 0) freq = target;
        glideCoef = pr.glide > 0 ? std::exp(-1.0 / (pr.glide * sr / 4.6)) : 0.0;
        time = 0; lfoPh = 0;
        amp.set(pr.aA, pr.aD, pr.aS, pr.aR, sr); amp.v = 0; amp.on();
        fenv.set(pr.fA, pr.fD, pr.fS, pr.fR, sr); fenv.v = 0; fenv.on();
        const int n = std::max(1, std::min(kMaxUnison, pr.unison));
        for (int u = 0; u < n; ++u) {
            const float pos = n == 1 ? 0.f : (float(u) / (n - 1)) * 2.f - 1.f;
            uniDetune[u] = pos * pr.spread;
            uniRatio[u] = std::pow(2.0, uniDetune[u] / 12.0);
            const double a = (pos * pr.width + 1.0) * kPi / 4.0;
            uniPanL[u] = float(std::cos(a)); uniPanR[u] = float(std::sin(a));
            o1[u].ph = hashUnit(hash32(seed + u)); o2[u].ph = hashUnit(hash32(seed * 7 + u));   // free-running phases
            o1[u].triState = o2[u].triState = 0;
        }
        osc2Ratio = std::pow(2.0, (pr.oct2 * 12 + pr.detune2) / 12.0);
        ctl = 0;
        for (auto& l : lad) l = Ladder{};
        for (auto& v : svf) v = Svf{};
        if (pr.engine == Engine2::FMPiano) { for (auto& ph : fmPh) ph = 0; fmEnv[0] = fmEnv[1] = fmEnv[2] = 1; }
        if (pr.engine == Engine2::Organ) { for (int i = 0; i < 9; ++i) orgPh[i] = hashUnit(hash32(seed + i)); percEnv = 1; clickEnv = 1; }
        if (pr.engine == Engine2::Pluck && pluckBuf) {
            line = pluckBuf;
            lineLen = std::max(4, std::min(kPluckLen - 2, int(sr / target)));
            linePos = lineLen; lpState = 0; apState = 0; bodyState[0] = bodyState[1] = 0;
            std::memset(line, 0, sizeof(float) * kPluckLen);
            // Excitation: filtered noise burst shaped by pick position (comb) and velocity (brightness).
            float lp = 0; const float bright = std::fmin(0.99f, pr.pluckBright * (0.5f + 0.5f * v01));
            for (int i = 0; i < lineLen; ++i) { rng = rng * 1664525u + 1013904223u; const float nz = (rng >> 8) * (2.f / 16777216.f) - 1.f; lp += bright * (nz - lp); line[i] = lp; }
            const int pick = std::max(1, int(pr.pickPos * lineLen));
            for (int i = lineLen - 1; i >= pick; --i) line[i] -= line[i - pick];
        }
    }
    void release() { amp.off(); fenv.off(); }
    void cut() { amp.cut(sr); }

    /** Adds n stereo samples. Returns false when finished. */
    bool render(float* L, float* R, int n) {
        const SynthPreset& pr = *p;
        const float dt = float(1.0 / sr);
        for (int i = 0; i < n; ++i) {
            if (glideCoef > 0) freq = target + (freq - target) * glideCoef; else freq = target;
            const float a = amp.tick();
            if (amp.stage == 4) return false;
            lfoPh += pr.lfoRate * dt; if (lfoPh >= 1.f) lfoPh -= 1.f;
            if (ctl-- <= 0) {   // control rate: pitch and LFO every 16 samples
                ctl = 15;
                lfoCtl = std::sin(2.f * float(kPi) * lfoPh);
                const float vibAmt = pr.vibrato * std::fmin(1.f, std::fmax(0.f, (time - pr.vibDelay) / 0.4f));
                const float pitchMod = vibAmt * lfoCtl + pr.pitchEnv * std::exp(-time / std::fmax(0.005f, pr.pitchDecay));
                fCtl = freq * std::pow(2.0, pitchMod / 12.0);
            }
            const float lfo = lfoCtl;
            const double f = fCtl;
            float l = 0, r = 0;
            switch (pr.engine) {
            case Engine2::VA: {
                const int nu = std::max(1, std::min(kMaxUnison, pr.unison));
                const float norm = 1.f / std::sqrt(float(nu));
                for (int u = 0; u < nu; ++u) {
                    const double dt1 = f * uniRatio[u] / sr;
                    float s = o1[u].tick(pr.w1, dt1, pr.pulseWidth, rng);
                    if (pr.mix2 > 0) s += pr.mix2 * o2[u].tick(pr.w2, dt1 * osc2Ratio, pr.pulseWidth, rng);
                    l += s * uniPanL[u] * norm; r += s * uniPanR[u] * norm;
                }
                if (pr.sub > 0) { const float s = pr.sub * subOsc.tick(Wave::Sine, f * 0.5 / sr, 0.5f, rng); l += s; r += s; }
                if (pr.noise > 0) { rng = rng * 1664525u + 1013904223u; const float s = pr.noise * ((rng >> 8) * (2.f / 16777216.f) - 1.f); l += s; r += s; }
                // Filter: cutoff follows the key, the envelope and the LFO; velocity opens it a little.
                const float fe = fenv.tick();
                if (ctl == 15) {   // filter coefficient at control rate too
                    const double oct = pr.envAmt * fe * (0.6 + 0.4 * vel) + pr.lfoFilter * lfo + pr.keyTrack * std::log2(f / 261.63);
                    const double fc = std::fmin(sr * 0.45, std::fmax(20.0, pr.cutoff * std::pow(2.0, oct)));
                    gCtl = float(std::tan(kPi * fc / sr));
                }
                const float g = gCtl;
                if (pr.ladder) { l = lad[0].tick(l, g, pr.reso * 4.f, pr.drive); r = lad[1].tick(r, g, pr.reso * 4.f, pr.drive); }
                else { l = svf[0].tick(l, g, pr.reso); r = svf[1].tick(r, g, pr.reso); }
                break;
            }
            case Engine2::FMPiano: {
                // Tine: carrier + modulator at 1:1 (soft) blended with a 1:14 bell partial, both decaying with the note.
                const double w = f / sr;
                const float idx = pr.fmIndex * (0.3f + 0.9f * vel) * fmEnv[0];
                fmPh[1] += w * pr.fmRatio; if (fmPh[1] >= 1) fmPh[1] -= 1;
                fmPh[0] += w; if (fmPh[0] >= 1) fmPh[0] -= 1;
                const float mod = std::sin(2.f * float(kPi) * float(fmPh[1]));
                const float tone = std::sin(2.f * float(kPi) * float(fmPh[0]) + idx * mod);
                fmPh[3] += w * 14.0; if (fmPh[3] >= 1) fmPh[3] -= 1;
                fmPh[2] += w; if (fmPh[2] >= 1) fmPh[2] -= 1;
                const float bell = std::sin(2.f * float(kPi) * float(fmPh[3])) * fmEnv[1] * pr.bell * vel;
                const float tine = std::sin(2.f * float(kPi) * float(fmPh[2]) + pr.tine * vel * fmEnv[2] * std::sin(2.f * float(kPi) * float(fmPh[3])));
                fmEnv[0] *= 1.f - dt / 1.2f; fmEnv[1] *= 1.f - dt / 0.12f; fmEnv[2] *= 1.f - dt / 0.6f;
                const float s = 0.6f * tone + 0.3f * tine + bell;
                // Gentle stereo tremolo, like a suitcase EP.
                const float tr = pr.trem * lfo;
                l = s * (1.f + tr); r = s * (1.f - tr);
                break;
            }
            case Engine2::Organ: {
                static constexpr double ratios[9] = { 0.5, 1.5, 1, 2, 3, 4, 5, 6, 8 };   // 16' 5⅓' 8' 4' 2⅔' 2' 1⅗' 1⅓' 1'
                float s = 0;
                for (int h = 0; h < 9; ++h) {
                    if (pr.drawbars[h] <= 0) continue;
                    orgPh[h] += f * ratios[h] / sr; if (orgPh[h] >= 1) orgPh[h] -= 1;
                    s += pr.drawbars[h] / 8.f * std::sin(2.f * float(kPi) * float(orgPh[h]));
                }
                s *= 0.22f;
                if (pr.perc > 0) { s += pr.perc * percEnv * std::sin(2.f * float(kPi) * float(orgPh[4])); percEnv *= 1.f - dt / 0.25f; }
                if (pr.click > 0 && clickEnv > 1e-3f) { rng = rng * 1664525u + 1013904223u; s += pr.click * clickEnv * ((rng >> 8) * (2.f / 16777216.f) - 1.f) * 0.3f; clickEnv *= 1.f - dt / 0.004f; }
                // Rotary speaker: horn and drum spin at different speeds — amplitude and Doppler-like stereo motion.
                const float horn = std::sin(2.f * float(kPi) * lfoPh * 1.15f), drum = std::sin(2.f * float(kPi) * lfoPh * 0.9f + 1.f);
                const float depth = 0.35f * pr.rotary;
                l = s * (1.f + depth * horn) * (1.f + 0.15f * pr.rotary * drum);
                r = s * (1.f - depth * horn) * (1.f - 0.15f * pr.rotary * drum);
                break;
            }
            case Engine2::Pluck: {
                if (!line) return false;
                // Karplus–Strong loop: fractional delay (exact tuning), damping lowpass, then a body resonance.
                const double exact = std::fmin(double(kPluckLen - 2), sr / f);
                double rp = double(linePos) - exact; while (rp < 0) rp += kPluckLen;
                const int i0 = int(rp), i1 = (i0 + 1) % kPluckLen; const float fr = float(rp - i0);
                const float x = line[i0] * (1.f - fr) + line[i1] * fr;
                const float damp = 0.5f + 0.49f * (1.f - pr.pluckDamp);
                lpState += damp * (x - lpState);
                const float y = lpState * (0.9996f - 0.003f * pr.pluckDamp);
                line[linePos] = y; linePos = (linePos + 1) % kPluckLen;
                bodyState[0] += 0.08f * (y - bodyState[0]);
                bodyState[1] += 0.35f * (y - bodyState[1]);
                float s = y + pr.body * (bodyState[0] * 1.5f - bodyState[1] * 0.5f);
                if (pr.dist > 0) s = std::tanh(s * (1.f + pr.dist * 12.f)) * 0.6f;
                l = r = s * 1.6f;
                break;
            }
            }
            const float g = a * pr.gain * (0.35f + 0.65f * vel);
            L[i] += l * g * panL; R[i] += r * g * panR;
            time += dt;
        }
        return true;
    }
};

// ---------- 808-style drum synthesis (Kit 2) ----------
struct DrumSynthVoice {
    int type = 0; double sr = 48000; float vel = 1, t = 0; double ph[6]{}; uint32_t rng = 1;
    Svf bp1, bp2; float hp = 0, lpState = 0; float decay = 0.3f, tune = 1;
    float fade = 1.f, fadeMul = 1.f;   // CUT ITSELF: a 6 ms fade
    float pm = 1.f;                    // EDIT SOUND: tune as a frequency ratio
    /** EDIT SOUND after start(): tune in semitones, decay as a multiple of the piece's own. */
    void edit(float semis, float decayScale) { pm = std::pow(2.f, semis / 12.f); decay *= decayScale; }
    void cut() { fadeMul = float(std::exp(-1.0 / (0.006 * sr / 4.6))); }
    // GM note → 808 piece
    void start(uint32_t note, float v01, double sampleRate, uint32_t seed) {
        sr = sampleRate; vel = v01; t = 0; fade = fadeMul = 1.f; pm = 1.f; tune = 1.f; rng = seed | 1u; for (auto& p : ph) p = 0; bp1 = Svf{}; bp2 = Svf{}; hp = lpState = 0;
        switch (note) {
        case 35: case 36: type = 0; decay = note == 35 ? 1.4f : 0.9f; break;            // kick (long boom on 35)
        case 37: type = 6; decay = 0.05f; break;                                         // rim
        case 38: case 40: type = 1; decay = note == 40 ? 0.25f : 0.18f; break;           // snare
        case 39: type = 2; decay = 0.25f; break;                                         // clap
        case 42: case 44: type = 3; decay = note == 44 ? 0.06f : 0.045f; break;          // closed hat
        case 46: type = 3; decay = 0.4f; break;                                          // open hat
        case 49: case 57: case 51: case 59: case 52: case 55: type = 4; decay = 1.2f; break; // cymbal
        case 56: type = 5; decay = 0.35f; break;                                         // cowbell
        case 75: type = 7; decay = 0.04f; break;                                         // clave
        case 41: case 43: case 45: case 47: case 48: case 50: type = 8; decay = 0.4f;    // toms
            tune = std::pow(2.f, (int(note) - 45) / 12.f); break;
        case 62: case 63: case 64: type = 9; decay = 0.25f; tune = std::pow(2.f, (int(note) - 63) / 12.f); break; // congas
        case 70: type = 10; decay = 0.05f; break;                                        // maracas
        default: type = 7; decay = 0.05f;
        }
    }
    inline float noise() { rng = rng * 1664525u + 1013904223u; return (rng >> 8) * (2.f / 16777216.f) - 1.f; }
    bool render(float* L, float* R, int n) {
        const float dt = float(1.0 / sr);
        for (int i = 0; i < n; ++i) {
            float s = 0;
            switch (type) {
            case 0: { const double f = (48.0 + 110.0 * std::exp(-t / 0.018)) * pm; ph[0] += f / sr;
                      s = std::tanh(1.4f * std::sin(2.f * float(kPi) * float(ph[0]))) * std::exp(-t / (decay * 0.45f)) + (t < 0.002f ? 0.3f : 0.f); break; }
            case 1: { ph[0] += 238.0 * pm / sr; ph[1] += 476.0 * pm / sr;
                      const float body = 0.6f * std::sin(2.f * float(kPi) * float(ph[0])) + 0.3f * std::sin(2.f * float(kPi) * float(ph[1]));
                      const float nz = noise(); hp += 0.25f * (nz - hp);
                      s = body * std::exp(-t / 0.05f) + 0.8f * (nz - hp) * std::exp(-t / decay); break; }
            case 2: { const float nz = bp1.tick(noise(), float(std::tan(kPi * 1150 / sr)), 0.4f);
                      const float env = t < 0.03f ? (std::fmod(t, 0.0105f) < 0.003f ? 1.f : 0.2f) : std::exp(-(t - 0.03f) / decay);
                      s = 3.5f * nz * env; break; }
            case 3: case 4: { // six square oscillators at inharmonic ratios, band-passed (the classic metallic hat)
                      static constexpr double fr[6] = { 205.3, 304.4, 369.6, 522.7, 540.0, 800.0 };
                      float m = 0; for (int k = 0; k < 6; ++k) { ph[k] += fr[k] * 1.4 * pm / sr; if (ph[k] >= 1) ph[k] -= 1; m += ph[k] < 0.5 ? 1.f : -1.f; }
                      m = bp1.tick(m, float(std::tan(kPi * (type == 3 ? 10000 : 7000) / sr)), 0.5f);
                      hp += 0.5f * (m - hp); s = 0.25f * (m - hp) * std::exp(-t / decay); break; }
            case 5: { ph[0] += 540.0 * pm / sr; ph[1] += 800.0 * pm / sr; if (ph[0] >= 1) ph[0] -= 1; if (ph[1] >= 1) ph[1] -= 1;
                      float m = (ph[0] < 0.5 ? 1.f : -1.f) + (ph[1] < 0.5 ? 1.f : -1.f);
                      m = bp1.tick(m, float(std::tan(kPi * 2640 / sr)), 0.6f);
                      s = 0.5f * m * (t < 0.02f ? 1.f : std::exp(-(t - 0.02f) / decay)); break; }
            case 6: { ph[0] += 1700.0 * pm / sr; s = 0.6f * std::sin(2.f * float(kPi) * float(ph[0])) * std::exp(-t / decay) + 0.3f * noise() * std::exp(-t / 0.005f); break; }
            case 7: { ph[0] += 2500.0 * pm / sr; s = 0.7f * std::sin(2.f * float(kPi) * float(ph[0])) * std::exp(-t / decay); break; }
            case 8: case 9: { const double base = (type == 8 ? 120.0 : 300.0) * tune * pm; const double f = base * (1.0 + 0.4 * std::exp(-t / 0.03)); ph[0] += f / sr;
                      s = 0.8f * std::sin(2.f * float(kPi) * float(ph[0])) * std::exp(-t / decay); break; }
            case 10: { const float nz = noise(); hp += 0.6f * (nz - hp); s = 0.5f * (nz - hp) * std::exp(-t / decay); break; }
            }
            s *= 0.75f * (0.3f + 0.7f * vel) * fade;
            fade *= fadeMul;
            L[i] += s; R[i] += s;
            t += dt;
            if (t > decay * 7.f + 0.05f || fade < 1e-4f) return false;
        }
        return true;
    }
};

} // namespace padlab
