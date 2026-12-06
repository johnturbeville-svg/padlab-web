// Metering (native M03): peak + RMS per track and master; true peak and EBU R128 loudness on the master.
#pragma once
#include "common.h"

namespace padlab {

/** Peak with fall-back and RMS over ~300 ms, both linear. */
struct LevelMeter {
    float peak = 0, ms = 0, peakFall = 0.999f, rmsCoef = 0.001f;
    void prepare(double sr) {
        peakFall = float(std::exp(-1.0 / (0.35 * sr)));   // ~20 dB fall in about 0.8 s
        rmsCoef = float(1.0 - std::exp(-1.0 / (0.3 * sr)));
    }
    inline void push(float x) {
        const float a = std::fabs(x);
        peak = a > peak ? a : peak * peakFall;
        ms += rmsCoef * (x * x - ms);
    }
    float rms() const { return std::sqrt(ms); }
    void reset() { peak = 0; ms = 0; }
};

/** True peak: 4x oversampling with a 48-tap windowed-sinc interpolator (BS.1770 annex 2 style). */
struct TruePeak {
    static constexpr int kTaps = 12, kPhases = 4;
    float coef[kPhases][kTaps]{};
    float hist[2][kTaps]{};
    float peak = 0, fall = 0.9999f;
    void prepare(double sr) {
        const int n = kTaps * kPhases;
        for (int ph = 0; ph < kPhases; ++ph)
            for (int k = 0; k < kTaps; ++k) {
                const double m = k * kPhases + ph - (n - 1) / 2.0;
                const double x = m / kPhases;
                const double sinc = x == 0 ? 1.0 : std::sin(kPi * x) / (kPi * x);
                const double win = 0.5 - 0.5 * std::cos(2 * kPi * (k * kPhases + ph + 0.5) / n);
                coef[ph][k] = float(sinc * win);
            }
        fall = float(std::exp(-1.0 / (1.0 * sr)));
        reset();
    }
    void reset() { std::memset(hist, 0, sizeof hist); peak = 0; }
    inline void push(int ch, float x) {
        float* h = hist[ch];
        std::memmove(h + 1, h, sizeof(float) * (kTaps - 1));
        h[0] = x;
        float best = std::fabs(x);
        for (int ph = 0; ph < kPhases; ++ph) {
            float y = 0;
            for (int k = 0; k < kTaps; ++k) y += coef[ph][k] * h[k];
            const float a = std::fabs(y);
            if (a > best) best = a;
        }
        peak = best > peak ? best : peak * fall;
    }
};

/**
 * EBU R128 / ITU-R BS.1770-4 loudness: K-weighting, momentary (400 ms), short-term (3 s) and gated
 * integrated loudness. 100 ms sub-blocks; integrated history is a fixed array (2 hours).
 */
struct Loudness {
    static constexpr int kMaxBlocks = 72000;  // 100 ms blocks → 2 hours
    Biquad pre[2], rlb[2];
    double sub[30]{};        // last 30 sub-block energies (3 s)
    int subCount = 0, subPos = 0;
    double acc = 0; int accN = 0, subLen = 4800;
    float blocks400[kMaxBlocks]{}; int nBlocks = 0;  // mean-square of each 400 ms gating block (75 % overlap)
    double momentary = 0, shortTerm = 0;

    void prepare(double sr) {
        // Coefficients for any sample rate (same derivation as libebur128).
        double f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
        double K = std::tan(kPi * f0 / sr), Vh = std::pow(10.0, G / 20.0), Vb = std::pow(Vh, 0.4996667741545416);
        double a0 = 1.0 + K / Q + K * K;
        for (auto& b : pre) {
            b.b0 = float((Vh + Vb * K / Q + K * K) / a0); b.b1 = float(2.0 * (K * K - Vh) / a0); b.b2 = float((Vh - Vb * K / Q + K * K) / a0);
            b.a1 = float(2.0 * (K * K - 1.0) / a0); b.a2 = float((1.0 - K / Q + K * K) / a0); b.reset();
        }
        f0 = 38.13547087602444; Q = 0.5003270373238773; K = std::tan(kPi * f0 / sr);
        for (auto& b : rlb) {
            b.b0 = 1; b.b1 = -2; b.b2 = 1;
            const double d = 1.0 + K / Q + K * K;
            b.a1 = float(2.0 * (K * K - 1.0) / d); b.a2 = float((1.0 - K / Q + K * K) / d); b.reset();
        }
        subLen = int(sr / 10); reset();
    }
    void reset() {
        for (auto& b : pre) b.reset();
        for (auto& b : rlb) b.reset();
        std::memset(sub, 0, sizeof sub); subCount = subPos = 0; acc = 0; accN = 0; nBlocks = 0; momentary = shortTerm = 0; cachedI = -120.0; cachedN = -1;
    }
    inline void push(float l, float r) {
        const double kl = rlb[0].process(pre[0].process(l)), kr = rlb[1].process(pre[1].process(r));
        acc += kl * kl + kr * kr;
        if (++accN < subLen) return;
        sub[subPos] = acc / accN; subPos = (subPos + 1) % 30; if (subCount < 30) ++subCount;
        acc = 0; accN = 0;
        double m = 0; const int nm = subCount < 4 ? subCount : 4;
        for (int i = 1; i <= nm; ++i) m += sub[(subPos - i + 30) % 30];
        momentary = m / 4.0;
        double s = 0; for (int i = 0; i < subCount; ++i) s += sub[i];
        shortTerm = s / 30.0;
        if (subCount >= 4 && nBlocks < kMaxBlocks) blocks400[nBlocks++] = float(momentary);
    }
    static double lufs(double meanSquare) { return meanSquare > 1e-12 ? -0.691 + 10.0 * std::log10(meanSquare) : -120.0; }
    double momentaryLufs() const { return lufs(momentary); }
    double shortTermLufs() const { return lufs(shortTerm); }
    /** Integrated loudness, recomputed at most once a second (it scans the whole history). */
    double integratedCached() {
        if (nBlocks != cachedN && (nBlocks - cachedN >= 10 || nBlocks < 10)) { cachedI = integratedLufs(); cachedN = nBlocks; }
        return cachedI;
    }
    double cachedI = -120.0; int cachedN = -1;
    double integratedLufs() const {
        double sum = 0; int n = 0;
        for (int i = 0; i < nBlocks; ++i) if (lufs(blocks400[i]) > -70.0) { sum += blocks400[i]; ++n; }
        if (!n) return -120.0;
        const double rel = lufs(sum / n) - 10.0;
        sum = 0; n = 0;
        for (int i = 0; i < nBlocks; ++i) if (lufs(blocks400[i]) > rel) { sum += blocks400[i]; ++n; }
        return n ? lufs(sum / n) : -120.0;
    }
};

} // namespace padlab
