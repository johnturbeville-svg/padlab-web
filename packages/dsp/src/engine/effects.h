// PADLAB stock effects (W08). Each effect takes up to 8 parameters in real units (set by the app from 0–100 knobs),
// processes stereo in place, and may use a sidechain envelope. Memory is allocated when an effect is created
// (on a snapshot load), never inside process().
#pragma once
#include "common.h"
#include <memory>
#include <vector>

namespace padlab {

enum FxType : uint32_t { FxNone = 0, FxEQ = 1, FxComp = 2, FxLimiter = 3, FxReverb = 4, FxDelay = 5, FxDucker = 6, FxAtmos = 7, FxSaturator = 8, FxFilter = 9 };
constexpr int kFxParams = 8;

struct Effect {
    virtual ~Effect() = default;
    virtual void prepare(double sr) = 0;
    virtual void setParams(const float* p, double bpm) = 0;
    /** `sc` is a sidechain level per sample (0…1+), or nullptr. */
    virtual void process(float* L, float* R, int n, const float* sc) = 0;
    /** Seconds of sound after the input stops (reverb and delay tails). */
    virtual float tail() const { return 0.f; }
    uint32_t type = FxNone;
};

// ---------- building blocks ----------
struct Peaking {
    float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, z1[2]{}, z2[2]{};
    void set(double sr, double f, double q, double gainDb, int kind /*0 peak,1 lowshelf,2 highshelf*/) {
        const double A = std::pow(10.0, gainDb / 40.0), w = 2 * kPi * f / sr, c = std::cos(w), s = std::sin(w), al = s / (2 * q);
        double B0, B1, B2, A0, A1, A2;
        if (kind == 0) { B0 = 1 + al * A; B1 = -2 * c; B2 = 1 - al * A; A0 = 1 + al / A; A1 = -2 * c; A2 = 1 - al / A; }
        else {
            const double sq = 2 * std::sqrt(A) * al;
            if (kind == 1) { B0 = A * ((A + 1) - (A - 1) * c + sq); B1 = 2 * A * ((A - 1) - (A + 1) * c); B2 = A * ((A + 1) - (A - 1) * c - sq);
                             A0 = (A + 1) + (A - 1) * c + sq; A1 = -2 * ((A - 1) + (A + 1) * c); A2 = (A + 1) + (A - 1) * c - sq; }
            else { B0 = A * ((A + 1) + (A - 1) * c + sq); B1 = -2 * A * ((A - 1) + (A + 1) * c); B2 = A * ((A + 1) + (A - 1) * c - sq);
                   A0 = (A + 1) - (A - 1) * c + sq; A1 = 2 * ((A - 1) - (A + 1) * c); A2 = (A + 1) - (A - 1) * c - sq; }
        }
        b0 = float(B0 / A0); b1 = float(B1 / A0); b2 = float(B2 / A0); a1 = float(A1 / A0); a2 = float(A2 / A0);
    }
    inline float tick(int ch, float x) { const float y = b0 * x + z1[ch]; z1[ch] = b1 * x - a1 * y + z2[ch]; z2[ch] = b2 * x - a2 * y; return y; }
};

/** The channel strip's HIGH / MID / LOW knobs: low shelf 100 Hz, mid bell 1 kHz, high shelf 8 kHz, ±12 dB. */
struct StripEQ {
    Peaking lo, mid, hi; float gl = 0, gm = 0, gh = 0, fm = 1000; bool flat = true; double sr = 48000;
    void prepare(double s) { sr = s; set(0, 0, 0); }
    /** HIGH shelf 8 kHz, MID bell at midHz (the MIXER's SWEEP, 200 Hz–8 kHz), LOW shelf 100 Hz; gains in dB. */
    void set(float low, float m, float high, float midHz = 1000) {
        if (low == gl && m == gm && high == gh && midHz == fm && !flat) return;
        gl = low; gm = m; gh = high; fm = midHz; flat = std::fabs(low) < 0.05f && std::fabs(m) < 0.05f && std::fabs(high) < 0.05f;
        lo.set(sr, 100, 0.707, low, 1); mid.set(sr, midHz, 0.7, m, 0); hi.set(sr, 8000, 0.707, high, 2);
    }
    inline void process(float* L, float* R, int n) {
        if (flat) return;
        for (int i = 0; i < n; ++i) {
            L[i] = hi.tick(0, mid.tick(0, lo.tick(0, L[i]))); R[i] = hi.tick(1, mid.tick(1, lo.tick(1, R[i])));
        }
    }
};

struct DelayLine {
    std::vector<float> buf; int w = 0;
    void init(int len) { buf.assign(size_t(len + 4), 0.f); w = 0; }
    inline void push(float x) { buf[size_t(w)] = x; if (++w >= int(buf.size())) w = 0; }
    inline float tap(double d) const {   // d samples ago (fractional), linear interpolation
        double r = w - 1 - d; while (r < 0) r += double(buf.size());
        const int i0 = int(r); const int i1 = (i0 + 1) % int(buf.size()); const float f = float(r - i0);
        return buf[size_t(i0)] * (1.f - f) + buf[size_t(i1)] * f;
    }
};

// ---------- EQ: p = lowGain, lowFreq, midGain, midFreq, midQ, highGain, highFreq, outGain(dB) ----------
struct EqFx : Effect {
    Peaking b[3]; float out = 1; double sr = 48000;
    void prepare(double s) override { sr = s; }
    void setParams(const float* p, double) override {
        b[0].set(sr, std::fmax(20.f, p[1]), 0.707, p[0], 1); b[1].set(sr, std::fmax(40.f, p[3]), std::fmax(0.2f, p[4]), p[2], 0);
        b[2].set(sr, std::fmin(float(sr * 0.45), std::fmax(500.f, p[6])), 0.707, p[5], 2); out = dbToGain(p[7]);
    }
    void process(float* L, float* R, int n, const float*) override {
        for (int i = 0; i < n; ++i) {
            float l = L[i], r = R[i];
            for (auto& q : b) { l = q.tick(0, l); r = q.tick(1, r); }
            L[i] = l * out; R[i] = r * out;
        }
    }
};

// ---------- Compressor: threshold dB, ratio, attack ms, release ms, makeup dB, knee dB, mix, sidechain(0/1) ----------
struct CompFx : Effect {
    double sr = 48000; float th = -18, ratio = 4, att = 0.01f, rel = 0.1f, makeup = 1, knee = 6, mix = 1; bool useSc = false;
    float env = 0, gr = 1; float lastGrDb = 0;
    void prepare(double s) override { sr = s; }
    void setParams(const float* p, double) override {
        th = p[0]; ratio = std::fmax(1.f, p[1]);
        att = float(1.0 - std::exp(-1.0 / (std::fmax(0.05f, p[2]) * 0.001 * sr)));
        rel = float(1.0 - std::exp(-1.0 / (std::fmax(5.f, p[3]) * 0.001 * sr)));
        makeup = dbToGain(p[4]); knee = std::fmax(0.f, p[5]); mix = std::fmin(1.f, std::fmax(0.f, p[6])); useSc = p[7] > 0.5f;
    }
    inline float gainFor(float levelDb) const {
        const float over = levelDb - th;
        if (knee > 0 && std::fabs(over) <= knee / 2) { const float x = over + knee / 2; return -(1 - 1 / ratio) * x * x / (2 * knee); }
        return over > 0 ? -(over - over / ratio) : 0.f;
    }
    void process(float* L, float* R, int n, const float* sc) override {
        for (int i = 0; i < n; ++i) {
            const float det = (useSc && sc) ? sc[i] : std::fmax(std::fabs(L[i]), std::fabs(R[i]));
            env += (det > env ? att : rel) * (det - env);
            const float db = env > 1e-6f ? 20.f * std::log10(env) : -120.f;
            const float g = dbToGain(gainFor(db)) * makeup;
            lastGrDb = gainFor(db);
            L[i] = L[i] * (1 - mix) + L[i] * g * mix; R[i] = R[i] * (1 - mix) + R[i] * g * mix;
        }
    }
};

// ---------- Limiter: ceiling dB, release ms, input gain dB (1.5 ms look-ahead) ----------
struct LimiterFx : Effect {
    double sr = 48000; DelayLine dl[2]; int look = 72; float ceil = 0.89f, relC = 0.999f, inG = 1, g = 1;
    std::vector<float> peakWin; int pw = 0;
    void prepare(double s) override { sr = s; look = int(0.0015 * sr); dl[0].init(look + 2); dl[1].init(look + 2); peakWin.assign(size_t(look + 1), 0.f); }
    void setParams(const float* p, double) override { ceil = dbToGain(std::fmin(0.f, p[0])); relC = float(std::exp(-1.0 / (std::fmax(10.f, p[1]) * 0.001 * sr))); inG = dbToGain(p[2]); }
    void process(float* L, float* R, int n, const float*) override {
        for (int i = 0; i < n; ++i) {
            const float l = L[i] * inG, r = R[i] * inG;
            dl[0].push(l); dl[1].push(r);
            peakWin[size_t(pw)] = std::fmax(std::fabs(l), std::fabs(r)); pw = (pw + 1) % int(peakWin.size());
            float pk = 0; for (float v : peakWin) pk = std::fmax(pk, v);   // window max over the look-ahead
            const float want = pk > ceil ? ceil / pk : 1.f;
            g = want < g ? want : 1.f - (1.f - g) * relC;
            L[i] = dl[0].tap(look) * g; R[i] = dl[1].tap(look) * g;
        }
    }
};

// ---------- Reverb (8-line FDN): size 0–1, decay s, damping 0–1, predelay ms, width 0–1, mix 0–1, lowcut Hz, highcut Hz ----------
struct ReverbFx : Effect {
    static constexpr int N = 8;
    double sr = 48000; DelayLine line[N], pre; float fb[N]{}, lp[N]{}; int len[N]{};
    float size = 0.5f, decay = 2, damp = 0.4f, preMs = 10, width = 0.8f, mix = 0.25f; OnePole hpL, hpR; float hpCoef = 0.01f, lpCoef = 1;
    OnePole outLpL, outLpR; double lfo = 0;
    void prepare(double s) override {
        sr = s;
        static constexpr int base[N] = { 1031, 1327, 1523, 1801, 2063, 2281, 2557, 2843 };   // mutually prime-ish, ~21–59 ms at 48 kHz
        for (int k = 0; k < N; ++k) { len[k] = int(base[k] * sr / 48000.0 * 2.2); line[k].init(len[k] + 64); }
        pre.init(int(0.25 * sr));
    }
    void setParams(const float* p, double) override {
        size = std::fmin(1.f, std::fmax(0.05f, p[0])); decay = std::fmax(0.1f, p[1]); damp = std::fmin(0.95f, std::fmax(0.f, p[2]));
        preMs = std::fmin(240.f, std::fmax(0.f, p[3])); width = std::fmin(1.f, std::fmax(0.f, p[4])); mix = std::fmin(1.f, std::fmax(0.f, p[5]));
        hpCoef = float(1.0 - std::exp(-2 * kPi * std::fmax(10.f, p[6]) / sr)); lpCoef = float(1.0 - std::exp(-2 * kPi * std::fmin(20000.f, std::fmax(500.f, p[7])) / sr));
        for (int k = 0; k < N; ++k) {
            const double d = len[k] * (0.35 + 0.65 * size) / sr;             // seconds per pass
            fb[k] = float(std::pow(10.0, -3.0 * d / decay));                  // −60 dB after `decay` seconds
        }
    }
    float tail() const override { return decay + preMs * 0.001f; }
    void process(float* L, float* R, int n, const float*) override {
        const float dampC = 1.f - damp * 0.85f;
        for (int i = 0; i < n; ++i) {
            const float inL = L[i], inR = R[i];
            pre.push(0.5f * (inL + inR));
            const float x = pre.tap(preMs * 0.001 * sr);
            float o[N];
            lfo += 0.7 / sr; if (lfo > 1) lfo -= 1;
            for (int k = 0; k < N; ++k) {
                const double mod = (k & 1 ? 1 : -1) * 6.0 * std::sin(2 * kPi * (lfo + k * 0.125));   // gentle modulation, less metallic
                o[k] = line[k].tap(len[k] * (0.35 + 0.65 * size) + mod);
            }
            // Householder feedback matrix: y = x - (2/N)·sum
            float sum = 0; for (int k = 0; k < N; ++k) sum += o[k];
            sum *= 2.f / N;
            for (int k = 0; k < N; ++k) {
                float v = (o[k] - sum) * fb[k];
                lp[k] += dampC * (v - lp[k]); v = lp[k];
                line[k].push(v + x * ((k & 1) ? 0.35f : 0.35f));
            }
            float wl = o[0] + o[2] + o[4] + o[6], wr = o[1] + o[3] + o[5] + o[7];
            const float m = 0.5f * (wl + wr), sdiff = 0.5f * (wl - wr) * width;
            wl = (m + sdiff) * 0.35f; wr = (m - sdiff) * 0.35f;
            wl -= hpL.process(wl, hpCoef); wr -= hpR.process(wr, hpCoef);
            wl = outLpL.process(wl, lpCoef); wr = outLpR.process(wr, lpCoef);
            L[i] = inL * (1 - mix) + wl * mix; R[i] = inR * (1 - mix) + wr * mix;
        }
    }
};

// ---------- Delay: time (beats), feedback 0–0.95, mix, ping-pong 0/1, lowcut Hz, highcut Hz, spread 0–1, — ----------
struct DelayFx : Effect {
    double sr = 48000, delayS = 0.375; DelayLine dl[2]; float fbk = 0.35f, mix = 0.3f, spread = 0; bool ping = false;
    OnePole hp[2], lp[2]; float hpC = 0.01f, lpC = 0.5f; double smoothD = -1;
    void prepare(double s) override { sr = s; dl[0].init(int(4.1 * sr)); dl[1].init(int(4.1 * sr)); }
    void setParams(const float* p, double bpm) override {
        delayS = std::fmin(4.0, std::fmax(0.01, p[0] * 60.0 / std::fmax(30.0, bpm)));
        fbk = std::fmin(0.95f, std::fmax(0.f, p[1])); mix = std::fmin(1.f, std::fmax(0.f, p[2])); ping = p[3] > 0.5f;
        hpC = float(1.0 - std::exp(-2 * kPi * std::fmax(20.f, p[4]) / sr)); lpC = float(1.0 - std::exp(-2 * kPi * std::fmin(18000.f, std::fmax(500.f, p[5])) / sr));
        spread = std::fmin(1.f, std::fmax(0.f, p[6]));
    }
    float tail() const override { return float(delayS * (fbk > 0.01f ? std::log(0.001) / std::log(fbk) : 1.0)); }
    void process(float* L, float* R, int n, const float*) override {
        const double target = delayS * sr;
        if (smoothD < 0) smoothD = target;
        for (int i = 0; i < n; ++i) {
            smoothD += (target - smoothD) * 0.0005;   // glide when the tempo changes, no clicks
            const float dL = dl[0].tap(smoothD), dR = dl[1].tap(smoothD * (1.0 + spread * 0.12));
            auto shape = [&](int c, float v) { v -= hp[c].process(v, hpC); return lp[c].process(v, lpC); };
            const float wl = shape(0, dL), wr = shape(1, dR);
            if (ping) { dl[0].push(0.5f * (L[i] + R[i]) + wr * fbk); dl[1].push(wl * fbk); }
            else { dl[0].push(L[i] + wl * fbk); dl[1].push(R[i] + wr * fbk); }
            L[i] = L[i] * (1 - mix) + wl * mix; R[i] = R[i] * (1 - mix) + wr * mix;
        }
    }
};

// ---------- Sidechain ducker: depth dB, attack ms, release ms, threshold dB, mix ----------
struct DuckerFx : Effect {
    double sr = 48000; float depth = 8, att = 0.01f, rel = 0.001f, th = -30, mix = 1, env = 0;
    void prepare(double s) override { sr = s; }
    void setParams(const float* p, double) override {
        depth = std::fmax(0.f, p[0]); att = float(1.0 - std::exp(-1.0 / (std::fmax(0.1f, p[1]) * 0.001 * sr)));
        rel = float(1.0 - std::exp(-1.0 / (std::fmax(5.f, p[2]) * 0.001 * sr))); th = p[3]; mix = std::fmin(1.f, std::fmax(0.f, p[4]));
    }
    void process(float* L, float* R, int n, const float* sc) override {
        if (!sc) return;
        const float thLin = dbToGain(th);
        for (int i = 0; i < n; ++i) {
            const float key = sc[i] > thLin ? 1.f : 0.f;
            env += (key > env ? att : rel) * (key - env);
            const float g = 1.f - (1.f - dbToGain(-depth)) * env * mix;
            L[i] *= g; R[i] *= g;
        }
    }
};

// ---------- ATMOSPHERIC (VR.FX): float, drift Hz, orbit, air sweep, shimmer, wah, mix, crossover Hz ----------
// Lows below the crossover stay mono and centred; above it the sound floats (pitch-drift chorus), orbits (auto-pan),
// sweeps (moving band-pass "air"), shimmers (bright chorus) and optionally wahs (resonant sweep).
struct AtmosFx : Effect {
    double sr = 48000, ph = 0; DelayLine dl[2]; float flt = 0.6f, rate = 0.3f, orbit = 0.7f, sweep = 0.55f, shimmer = 0.45f, wah = 0, mix = 0.35f;
    OnePole xl, xr; float xC = 0.02f; float svf1[2]{}, svf2[2]{}; OnePole shL, shR;
    void prepare(double s) override { sr = s; dl[0].init(int(0.06 * sr)); dl[1].init(int(0.06 * sr)); }
    void setParams(const float* p, double) override {
        flt = p[0]; rate = std::fmax(0.02f, p[1]); orbit = p[2]; sweep = p[3]; shimmer = p[4]; wah = p[5]; mix = std::fmin(1.f, std::fmax(0.f, p[6]));
        xC = float(1.0 - std::exp(-2 * kPi * std::fmax(60.f, p[7]) / sr));
    }
    float tail() const override { return 0.1f; }
    void process(float* L, float* R, int n, const float*) override {
        for (int i = 0; i < n; ++i) {
            ph += rate / sr; if (ph > 1) ph -= 1;
            const float s1 = float(std::sin(2 * kPi * ph)), c1 = float(std::cos(2 * kPi * ph));
            const float lowL = xl.process(L[i], xC), lowR = xr.process(R[i], xC);
            const float low = 0.5f * (lowL + lowR);                       // mono lows
            const float hiL = L[i] - lowL, hiR = R[i] - lowR;
            dl[0].push(hiL); dl[1].push(hiR);
            // Float: slow pitch drift (modulated delay), shimmer: faster bright chorus mixed in
            const double base = 0.012 * sr, depth = (0.002 + 0.008 * flt) * sr;
            float fl = dl[0].tap(base + depth * s1), fr = dl[1].tap(base + depth * c1);
            const float shim = shimmer * (dl[0].tap(0.007 * sr + 0.0015 * sr * std::sin(2 * kPi * ph * 7)) - shL.process(fl, 0.3f));
            fl += shim; fr += shimmer * (dl[1].tap(0.008 * sr + 0.0015 * sr * std::cos(2 * kPi * ph * 7)) - shR.process(fr, 0.3f));
            // Air sweep / wah: state-variable band-pass whose centre moves with the drift
            const float fc = float(2500.0 * std::pow(2.0, 1.6 * sweep * s1));
            const float g = float(std::tan(kPi * std::fmin(sr * 0.45, double(fc)) / sr)), k = 2.f - 1.85f * wah;
            float out2[2];
            for (int c = 0; c < 2; ++c) {
                const float x = c ? fr : fl;
                const float a1 = 1.f / (1.f + g * (g + k)), a2 = g * a1, a3 = g * a2;
                const float v3 = x - svf2[c], v1 = a1 * svf1[c] + a2 * v3, v2 = svf2[c] + a2 * svf1[c] + a3 * v3;
                svf1[c] = 2 * v1 - svf1[c]; svf2[c] = 2 * v2 - svf2[c];
                out2[c] = x * (1.f - 0.6f * sweep) + v1 * (0.6f * sweep + 1.5f * wah);
            }
            // Orbit: circle the highs around the stereo field
            const float panL = 1.f - orbit * 0.5f * (1 + s1), panR = 1.f - orbit * 0.5f * (1 - s1);
            const float wl = low + out2[0] * panL, wr = low + out2[1] * panR;
            L[i] = L[i] * (1 - mix) + wl * mix; R[i] = R[i] * (1 - mix) + wr * mix;
        }
    }
};

// ---------- Saturator: drive dB, tone (−1 dark … +1 bright), mix, output dB ----------
struct SaturatorFx : Effect {
    float drive = 2, tone = 0, mix = 1, out = 1; OnePole lp[2];
    void prepare(double) override {}
    void setParams(const float* p, double) override { drive = dbToGain(p[0]); tone = std::fmax(-1.f, std::fmin(1.f, p[1])); mix = std::fmin(1.f, std::fmax(0.f, p[2])); out = dbToGain(p[3]); }
    void process(float* L, float* R, int n, const float*) override {
        const float comp = 1.f / std::tanh(drive);
        for (int i = 0; i < n; ++i) for (int c = 0; c < 2; ++c) {
            float& x = c ? R[i] : L[i];
            float y = std::tanh(x * drive) * comp * 0.9f;
            const float low = lp[c].process(y, 0.15f);
            y = low + (y - low) * (1.f + tone);
            x = (x * (1 - mix) + y * mix) * out;
        }
    }
};

// ---------- Filter: mode (0 LP, 1 HP, 2 BP), cutoff Hz, resonance 0–1, LFO rate Hz, LFO depth (octaves), mix, drive ----------
struct FilterFx : Effect {
    double sr = 48000, ph = 0; int mode = 0; float cut = 2000, res = 0.2f, rate = 0, depth = 0, mix = 1, drv = 1; float s1[2]{}, s2[2]{};
    void prepare(double s) override { sr = s; }
    void setParams(const float* p, double) override {
        mode = int(p[0] + 0.5f); cut = std::fmin(18000.f, std::fmax(30.f, p[1])); res = std::fmin(0.97f, std::fmax(0.f, p[2]));
        rate = std::fmax(0.f, p[3]); depth = std::fmax(0.f, p[4]); mix = std::fmin(1.f, std::fmax(0.f, p[5])); drv = dbToGain(p[6]);
    }
    void process(float* L, float* R, int n, const float*) override {
        for (int i = 0; i < n; ++i) {
            ph += rate / sr; if (ph > 1) ph -= 1;
            const double fc = std::fmin(sr * 0.45, cut * std::pow(2.0, depth * std::sin(2 * kPi * ph)));
            const float g = float(std::tan(kPi * fc / sr)), k = 2.f - 2.f * res;
            for (int c = 0; c < 2; ++c) {
                float& x = c ? R[i] : L[i];
                const float in = std::tanh(x * drv) / std::fmax(0.3f, std::tanh(drv));
                const float a1 = 1.f / (1.f + g * (g + k)), a2 = g * a1, a3 = g * a2;
                const float v3 = in - s2[c], v1 = a1 * s1[c] + a2 * v3, v2 = s2[c] + a2 * s1[c] + a3 * v3;
                s1[c] = 2 * v1 - s1[c]; s2[c] = 2 * v2 - s2[c];
                const float y = mode == 0 ? v2 : mode == 1 ? in - k * v1 - v2 : v1;
                x = x * (1 - mix) + y * mix;
            }
        }
    }
};

/**
 * True-peak limiter for FINISH: look-ahead gain computed from an inter-sample peak estimate (cubic interpolation at
 * 4 points between samples), so the output stays under the ceiling in dBTP, not just in sample peaks.
 */
struct TruePeakLimiter {
    double sr = 48000; DelayLine dl[2]; int look = 96; float ceil = 0.89f, relC = 0.999f, g = 1; std::vector<float> win; int wp = 0;
    float hist[2][4]{};
    void prepare(double s) { sr = s; look = int(0.002 * sr); dl[0].init(look + 4); dl[1].init(look + 4); win.assign(size_t(look + 1), 0.f); relC = float(std::exp(-1.0 / (0.08 * sr))); }
    void setCeiling(float dbtp) { ceil = dbToGain(dbtp - 0.3f); }   // 0.3 dB margin for the estimate
    static inline float cubic(float y0, float y1, float y2, float y3, float t) {
        const float a = -0.5f * y0 + 1.5f * y1 - 1.5f * y2 + 0.5f * y3, b = y0 - 2.5f * y1 + 2.f * y2 - 0.5f * y3, c = -0.5f * y0 + 0.5f * y2;
        return ((a * t + b) * t + c) * t + y1;
    }
    void process(float* L, float* R, int n) {
        for (int i = 0; i < n; ++i) {
            float pk = 0;
            for (int c = 0; c < 2; ++c) {
                float* h = hist[c]; h[0] = h[1]; h[1] = h[2]; h[2] = h[3]; h[3] = c ? R[i] : L[i];
                pk = std::fmax(pk, std::fabs(h[2]));
                for (float t : { 0.25f, 0.5f, 0.75f }) pk = std::fmax(pk, std::fabs(cubic(h[0], h[1], h[2], h[3], t)));
            }
            dl[0].push(L[i]); dl[1].push(R[i]);
            win[size_t(wp)] = pk; wp = (wp + 1) % int(win.size());
            float m = 0; for (float v : win) m = std::fmax(m, v);
            const float want = m > ceil ? ceil / m : 1.f;
            g = want < g ? want : 1.f - (1.f - g) * relC;
            L[i] = dl[0].tap(look) * g; R[i] = dl[1].tap(look) * g;
        }
    }
};

struct FinishInfoView { uint32_t flags; float toneLow, toneHigh, glue, warmth, width, gainDb, ceilingDb; };

/**
 * FINISH MULTIBAND: three bands split by Linkwitz-Riley 4th-order crossovers at 150 Hz and 4 kHz (the low band gets
 * the 4 kHz all-pass so the bands sum flat), each with its own stereo-linked compressor, gentle by default and firmer
 * with `amount` (the style's glue): tames a boomy low end and harsh highs without pumping the whole mix.
 */
struct MultibandComp {
    Biquad lp1[2][2], hp1[2][2], lp2[2][2], hp2[2][2], apL[2][2], apH[2][2];
    float env[3]{}, thr[3]{}, ratio[3]{}, att[3]{}, rel[3]{};
    void prepare(double sr) {
        for (int c = 0; c < 2; ++c)
            for (int k = 0; k < 2; ++k) {
                lp1[c][k].set(sr, 150, 0.7071, false); hp1[c][k].set(sr, 150, 0.7071, true);
                lp2[c][k].set(sr, 4000, 0.7071, false); hp2[c][k].set(sr, 4000, 0.7071, true);
                apL[c][k].set(sr, 4000, 0.7071, false); apH[c][k].set(sr, 4000, 0.7071, true);
            }
        const float a[3] = { 0.030f, 0.015f, 0.005f }, r[3] = { 0.200f, 0.150f, 0.100f };
        for (int b = 0; b < 3; ++b) { att[b] = float(std::exp(-1.0 / (a[b] * sr))); rel[b] = float(std::exp(-1.0 / (r[b] * sr))); }
        setAmount(0.4f);
    }
    void setAmount(float g) {
        g = std::fmin(1.f, std::fmax(0.f, g));
        thr[0] = -18.f - 6.f * g; thr[1] = -16.f - 6.f * g; thr[2] = -20.f - 6.f * g;
        ratio[0] = 2.f + 2.f * g; ratio[1] = 1.5f + 1.5f * g; ratio[2] = 2.f + 2.f * g;
    }
    inline float gain(int b, float a) {
        env[b] = a > env[b] ? a + att[b] * (env[b] - a) : a + rel[b] * (env[b] - a);
        if (env[b] < 1e-5f) return 1.f;
        const float over = 20.f * std::log10(env[b]) - thr[b];
        return over > 0 ? dbToGain(-over * (1.f - 1.f / ratio[b])) : 1.f;
    }
    void process(float* L, float* R, int n) {
        for (int i = 0; i < n; ++i) {
            float band[3][2];
            for (int c = 0; c < 2; ++c) {
                const float x = c ? R[i] : L[i];
                float lo = lp1[c][1].process(lp1[c][0].process(x));
                const float rest = hp1[c][1].process(hp1[c][0].process(x));
                lo = apL[c][1].process(apL[c][0].process(lo)) + apH[c][1].process(apH[c][0].process(lo));   // 4 kHz all-pass
                band[0][c] = lo;
                band[1][c] = lp2[c][1].process(lp2[c][0].process(rest));
                band[2][c] = hp2[c][1].process(hp2[c][0].process(rest));
            }
            float l = 0, r = 0;
            for (int b = 0; b < 3; ++b) {
                const float g = gain(b, std::fmax(std::fabs(band[b][0]), std::fabs(band[b][1])));
                l += band[b][0] * g; r += band[b][1] * g;
            }
            L[i] = l; R[i] = r;
        }
    }
};

/** FINISH SOFT CLIP: unity below half the ceiling, then a tanh curve that rounds peaks off just under it. */
inline float softClip(float x, float t) {
    const float k = 0.5f * t, a = std::fabs(x);
    if (a <= k) return x;
    const float y = k + (t - k) * std::tanh((a - k) / (t - k));
    return x < 0 ? -y : y;
}

/** FINISH mastering chain: tone EQ → glue compressor → warmth → width (bass mono) → gain → true-peak limiter. */
struct FinishChain {
    double sr = 48000; Peaking lo, hi; CompFx glue; MultibandComp multi; SaturatorFx warm; TruePeakLimiter lim; OnePole sideLp; float sideLpC = 0.02f;
    uint32_t flags = 0; float width = 0, gain = 1, warmMix = 0, clipT = 1;
    void prepare(double s) { sr = s; glue.prepare(s); multi.prepare(s); warm.prepare(s); lim.prepare(s); sideLpC = float(1.0 - std::exp(-2 * kPi * 150 / s)); set(FinishInfoView{ 0, 0, 0, 0, 0, 0, 0, -1 }); }
    void set(const FinishInfoView& f);
    void process(float* L, float* R, int n) {
        if (!(flags & 1)) return;
        if (flags & 2) for (int i = 0; i < n; ++i) { L[i] = hi.tick(0, lo.tick(0, L[i])); R[i] = hi.tick(1, lo.tick(1, R[i])); }
        if (flags & 64) multi.process(L, R, n);   // MULTIBAND (before the glue)
        if (flags & 4) glue.process(L, R, n, nullptr);
        if ((flags & 8) && warmMix > 0) warm.process(L, R, n, nullptr);
        if (flags & 16) for (int i = 0; i < n; ++i) {
            const float m = 0.5f * (L[i] + R[i]); float sd = 0.5f * (L[i] - R[i]);
            sd -= sideLp.process(sd, sideLpC);          // bass stays mono (side below 150 Hz removed)
            sd *= 1.f + width * 0.6f;                   // highs a little wider
            L[i] = m + sd; R[i] = m - sd;
        }
        if (gain != 1.f) for (int i = 0; i < n; ++i) { L[i] *= gain; R[i] *= gain; }
        if (flags & 128) for (int i = 0; i < n; ++i) { L[i] = softClip(L[i], clipT); R[i] = softClip(R[i], clipT); }   // SOFT CLIP
        if (flags & 32) lim.process(L, R, n);
    }
};
inline void FinishChain::set(const FinishInfoView& f) {
    flags = f.flags;
    lo.set(sr, 120, 0.707, f.toneLow, 1); hi.set(sr, 9000, 0.707, f.toneHigh, 2);
    const float g = std::fmin(1.f, std::fmax(0.f, f.glue));
    const float cp[8] = { -10.f - g * 14.f, 1.5f + g * 2.5f, 30.f, 200.f, g * 3.f, 6.f, 1.f, 0.f }; glue.setParams(cp, 120);
    warmMix = std::fmin(1.f, std::fmax(0.f, f.warmth)) * 0.7f;
    const float sp[8] = { 3.f + f.warmth * 9.f, 0.f, warmMix, 0.f }; warm.setParams(sp, 120);
    width = std::fmin(1.f, std::fmax(0.f, f.width)); gain = dbToGain(f.gainDb); lim.setCeiling(f.ceilingDb);
    multi.setAmount(g); clipT = dbToGain(f.ceilingDb + 0.5f);   // the clipper leaves the last half dB to the limiter
}

inline std::unique_ptr<Effect> makeEffect(uint32_t type) {
    std::unique_ptr<Effect> e;
    switch (type) {
    case FxEQ: e = std::make_unique<EqFx>(); break;
    case FxComp: e = std::make_unique<CompFx>(); break;
    case FxLimiter: e = std::make_unique<LimiterFx>(); break;
    case FxReverb: e = std::make_unique<ReverbFx>(); break;
    case FxDelay: e = std::make_unique<DelayFx>(); break;
    case FxDucker: e = std::make_unique<DuckerFx>(); break;
    case FxAtmos: e = std::make_unique<AtmosFx>(); break;
    case FxSaturator: e = std::make_unique<SaturatorFx>(); break;
    case FxFilter: e = std::make_unique<FilterFx>(); break;
    default: return nullptr;
    }
    e->type = type;
    return e;
}

} // namespace padlab
