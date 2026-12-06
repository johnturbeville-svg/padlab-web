// Synth tests (W04). Included by engine_test.cpp.
#pragma once
#include <chrono>

static double pitchHz(const float* x, int n, double sr) {
    // Autocorrelation peak between 30 Hz and 2 kHz.
    int best = 0; double bestV = -1;
    for (int lag = int(sr / 2000); lag < int(sr / 30) && lag < n / 2; ++lag) {
        double s = 0; for (int i = 0; i < n / 2; ++i) s += double(x[i]) * x[i + lag];
        if (s > bestV) { bestV = s; best = lag; }
    }
    return best ? sr / best : 0;
}

static std::unique_ptr<Engine> synthEngine(uint32_t kind, uint32_t program) {
    auto e = std::make_unique<Engine>(); e->prepare(48000);
    W w; W::T t; t.kind = kind; t.program = program; w.tracks.push_back(t); W::B b; w.blocks.push_back(b);
    auto snap = w.bytes(); e->loadSnapshot(snap.data(), uint32_t(snap.size()));
    return e;
}

static void testSynth() {
    static float L[48000], R[48000];
    // Every GM program makes a clean, bounded sound on middle C.
    for (int prog = 1; prog <= 128; ++prog) {
        auto e = synthEngine(kSynth, uint32_t(prog));
        e->noteOn(0, 60, 0.8f);
        float pk = 0; bool finite = true;
        for (int i = 0; i < 24000; i += 128) {
            e->process(L, R, 128);
            for (int j = 0; j < 128; ++j) { if (!std::isfinite(L[j])) finite = false; pk = std::fmax(pk, std::fabs(L[j])); }
        }
        CHECK(finite, "program %d produced NaN/inf", prog);
        CHECK(pk > 0.005f, "program %d is silent (peak %g)", prog, pk);
        CHECK(pk < 0.95f, "program %d is too hot (peak %g)", prog, pk);
    }
    // Tuning: a saw lead and two modeled strings land on their notes within 1 %.
    for (int prog : { 81, 26, 34 }) {
        auto e = synthEngine(kSynth, uint32_t(prog));
        e->noteOn(0, prog == 34 ? 45 : 57, 0.8f);
        for (int i = 0; i < 48000; i += 128) e->process(L + i, R + i, 128);
        const double want = prog == 34 ? 110.0 : 220.0, hz = pitchHz(L + 4800, 9600, 48000);
        CHECK(std::fabs(hz / want - 1.0) < 0.01, "program %d: %.1f Hz, want %.1f", prog, hz, want);
    }
    // 808 kit: the kick sounds; the closed hat chokes the open hat.
    auto d = synthEngine(kDrumSynth, 0);
    d->noteOn(0, 36, 1.f);
    float pk = 0;
    for (int i = 0; i < 4800; i += 128) { d->process(L, R, 128); for (int j = 0; j < 128; ++j) pk = std::fmax(pk, std::fabs(L[j])); }
    CHECK(pk > 0.2f, "808 kick too quiet (%g)", pk);
    d = synthEngine(kDrumSynth, 0);   // fresh kit so the kick isn't still ringing
    d->noteOn(0, 46, 1.f); for (int i = 0; i < 2400; i += 128) d->process(L, R, 128);
    d->noteOn(0, 42, 0.01f); for (int i = 0; i < int(0.35 * 48000); i += 128) d->process(L, R, 128);   // let the closed hat die away
    pk = 0; for (int j = 0; j < 128; ++j) pk = std::fmax(pk, std::fabs(L[j]));
    CHECK(pk < 0.02f, "closed hat should choke the open hat (%g)", pk);
    // Performance: 16 notes of the 7-voice-unison warm pad render well faster than real time.
    auto p = synthEngine(kSynth, 90);
    for (int k = 0; k < 16; ++k) p->noteOn(0, uint32_t(48 + k), 0.7f);
    const auto t0 = std::chrono::steady_clock::now();
    for (int i = 0; i < 48000; i += 128) p->process(L, R, 128);
    const double secs = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
    std::printf("  16-note unison pad: %.0fx real time (native)\n", 1.0 / secs);
    CHECK(secs < 0.5, "16-note pad too slow: %.2f s per second of audio", secs);
}
