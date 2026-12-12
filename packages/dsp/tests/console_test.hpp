// CONSOLE engine tests (W08): sends/returns, inserts, sidechain, drums bus, master. Included by engine_test.cpp.
#pragma once

static void testConsole() {
    const double sr = 48000;
    static float L[48000 * 3], R[48000 * 3];
    auto mk = [&](W& w) { auto e = std::make_unique<Engine>(); e->prepare(sr); auto b = w.bytes(); CHECK(e->loadSnapshot(b.data(), uint32_t(b.size())), "v3 snapshot rejected"); return e; };
    auto run = [&](Engine& e, int frames) { for (int i = 0; i < frames; i += 128) e.process(L + i, R + i, 128); };
    auto peak = [&](int a, int b) { float p = 0; for (int i = a; i < b; ++i) p = std::fmax(p, std::fmax(std::fabs(L[i]), std::fabs(R[i]))); return p; };
    W::B blk;

    // 1. A drum hit sent to Return A (reverb) rings on after the hit; without the send it doesn't.
    for (float send : { 1.f, 0.f }) {
        W w; W::T t; t.kind = kDrumSynth; t.sendA = send; w.tracks.push_back(t); w.blocks.push_back(blk);
        w.ret[0].type = FxReverb; float rp[8] = { 0.8f, 3.f, 0.3f, 0.f, 1.f, 1.f, 20.f, 18000.f }; std::memcpy(w.ret[0].p, rp, sizeof rp);
        auto e = mk(w); e->noteOn(0, 37, 1.f); run(*e, int(sr * 1.5));   // rim shot: dies in ~50 ms
        const float late = peak(int(sr * 0.6), int(sr * 1.0));
        if (send > 0) CHECK(late > 1e-3f, "reverb tail missing (%g)", late); else CHECK(late < 1e-5f, "dry hit should be silent at 0.6 s (%g)", late);
    }
    // 2. A delay insert repeats the hit at the delay time and keeps the track alive for the echoes.
    {
        W w; W::T t; t.kind = kDrumSynth; w.tracks.push_back(t); w.blocks.push_back(blk);
        W::Ins d{ 0, FxDelay }; float dp[8] = { 1.f, 0.5f, 0.5f, 0.f, 20.f, 18000.f, 0.f, 0.f }; std::memcpy(d.p, dp, sizeof dp); w.inserts.push_back(d);   // 1 beat = 0.5 s
        auto e = mk(w); e->noteOn(0, 37, 1.f); run(*e, int(sr * 1.2));
        CHECK(peak(int(sr * 0.35), int(sr * 0.45)) < 2e-3f, "near-silence between hit and echo (%g)", peak(int(sr * 0.35), int(sr * 0.45)));
        CHECK(peak(int(sr * 0.49), int(sr * 0.56)) > 0.05f, "echo missing at 0.5 s (%g)", peak(int(sr * 0.49), int(sr * 0.56)));
        CHECK(peak(int(sr * 0.99), int(sr * 1.06)) > 0.02f, "second echo missing");
    }
    // 3. Compressor lowers a loud steady tone; bypass restores it.
    for (bool bypass : { false, true }) {
        W w; W::T t; t.kind = kSynth; t.program = 81; w.tracks.push_back(t); w.blocks.push_back(blk);
        W::Ins c{ 0, FxComp }; c.bypass = bypass; float cp[8] = { -30.f, 10.f, 1.f, 50.f, 0.f, 0.f, 1.f, 0.f }; std::memcpy(c.p, cp, sizeof cp); w.inserts.push_back(c);
        auto e = mk(w); e->noteOn(0, 69, 1.f); run(*e, int(sr * 0.5));
        const float pk = peak(int(sr * 0.3), int(sr * 0.5));
        if (!bypass) CHECK(pk < 0.12f, "compressor didn't reduce the tone (%g)", pk); else CHECK(pk > 0.15f, "bypassed compressor still reducing (%g)", pk);
    }
    // 4. Sidechain ducker: the pad dips when the kick (another track) hits.
    {
        W w; W::T kick; kick.kind = kDrumSynth; kick.flags = 0;   // the key track itself is muted: we only hear the pad
        W::T pad; pad.kind = kSynth; pad.program = 81;
        w.tracks.push_back(kick); w.tracks.push_back(pad); w.blocks.push_back(blk);
        W::Ins dk{ 1, FxDucker }; dk.sc = 0; float dp[8] = { 18.f, 1.f, 150.f, -30.f, 1.f }; std::memcpy(dk.p, dp, sizeof dp); w.inserts.push_back(dk);
        auto e = mk(w); e->noteOn(1, 69, 1.f); run(*e, int(sr * 0.4));
        const float before = peak(int(sr * 0.3), int(sr * 0.4));
        e->noteOn(0, 36, 1.f);
        for (int i = 0; i < int(sr * 0.1); i += 128) e->process(L + i, R + i, 128);
        const float during = peak(int(sr * 0.03), int(sr * 0.08));
        CHECK(during < before * 0.3f, "ducker should dip the pad on the kick (%g vs %g)", during, before);
    }
    // 5. Drums bus: a track routed to it follows the bus fader.
    {
        W w; W::T t; t.kind = kDrumSynth; t.route = 1; w.tracks.push_back(t); w.blocks.push_back(blk); w.drumsDb = -60;
        auto e = mk(w); e->noteOn(0, 36, 1.f); run(*e, int(sr * 0.2));
        CHECK(peak(0, int(sr * 0.2)) < 1e-4f, "drums bus fader at −∞ should silence routed tracks");
    }
    // 6. Strip EQ: +12 dB low shelf lifts a low tone by about 12 dB.
    {
        auto level = [&](float low) {
            W w; W::T t; t.kind = kSynth; t.program = 81; t.eqLow = low; t.gain = 0.2f; w.tracks.push_back(t); w.blocks.push_back(blk);
            auto e = mk(w); e->noteOn(0, 28, 1.f); run(*e, int(sr * 0.5)); return peak(int(sr * 0.3), int(sr * 0.5)); };
        const double gainDb = 20 * std::log10(level(12) / level(0));
        CHECK(gainDb > 6 && gainDb < 14, "low shelf +12 dB gave %+.1f dB on a 41 Hz square", gainDb);
    }
    // 7. Master width 0 makes the mix mono.
    {
        W w; W::T t; t.kind = kSynth; t.program = 90; t.pan = -1; w.tracks.push_back(t); w.blocks.push_back(blk); w.width = 0;
        auto e = mk(w); e->noteOn(0, 60, 0.8f); run(*e, int(sr * 0.5));
        float diff = 0; for (int i = 0; i < int(sr * 0.5); ++i) diff = std::fmax(diff, std::fabs(L[i] - R[i]));
        CHECK(diff < 1e-5f, "width 0 should be mono (L−R %g)", diff);
    }
    // 8. Every effect stays finite and bounded on loud noise.
    for (uint32_t type = FxEQ; type <= FxFilter; ++type) {
        auto e = makeEffect(type); e->prepare(sr);
        // Typical settings per effect (real units, as the app sends them)
        static const float P[10][8] = {
            {}, { 6, 100, -4, 1000, 1, 6, 8000, 0 }, { -24, 6, 5, 100, 6, 6, 1, 1 }, { -1, 50, 6, 0 }, { 0.8f, 4, 0.3f, 20, 1, 0.5f, 100, 12000 },
            { 0.75f, 0.9f, 0.5f, 1, 100, 8000, 0.5f, 0 }, { 12, 2, 150, -30, 1 }, { 0.8f, 0.5f, 0.8f, 0.8f, 0.8f, 0.8f, 0.6f, 200 },
            { 18, 0.5f, 1, -6 }, { 0, 800, 0.9f, 2, 2, 1, 6 } };
        float p[8]; std::memcpy(p, P[type], sizeof p);
        e->setParams(p, 120);
        static float a[1024], b[1024]; uint32_t rng = 7; bool ok = true; float pk = 0;
        for (int blkI = 0; blkI < 200; ++blkI) {
            for (int i = 0; i < 1024; ++i) { rng = rng * 1664525u + 1013904223u; a[i] = b[i] = ((rng >> 8) / 8388608.f - 1.f); }
            e->process(a, b, 1024, a);
            for (int i = 0; i < 1024; ++i) { if (!std::isfinite(a[i]) || !std::isfinite(b[i])) ok = false; pk = std::fmax(pk, std::fabs(a[i])); }
        }
        CHECK(ok && pk < 20.f, "effect %u unstable (peak %g)", type, pk);
    }

    // 9. FINISH: +12 dB into the true-peak limiter at −1 dBTP never goes over the ceiling; without the limiter, gain raises loudness 1:1.
    {
        auto finishRun = [&](uint32_t flags, float gainDb, float& tpDb, float& lufs) {
            W w; W::T t; t.kind = kSynth; t.program = 82; t.gain = 0.5f; w.tracks.push_back(t); w.blocks.push_back(blk);
            w.fin.flags = flags; w.fin.gainDb = gainDb; w.fin.ceilingDb = -1;
            auto e = mk(w); e->resetLoudness();
            for (uint32_t p : { 48u, 52u, 55u, 60u }) e->noteOn(0, p, 0.9f);
            run(*e, int(sr * 2.5)); tpDb = e->truePeakDb(); lufs = float(e->integratedLufs());
        };
        float tp0, l0, tp1, l1, tp2, l2;
        finishRun(1, 0, tp0, l0);            // chain on, nothing else
        finishRun(1, 6, tp1, l1);            // +6 dB, no limiter
        finishRun(1 | 32, 12, tp2, l2);      // +12 dB into the limiter
        CHECK(std::fabs((l1 - l0) - 6.f) < 0.3f, "gain should raise loudness by 6 LU (got %.2f)", l1 - l0);
        CHECK(tp2 <= -0.7f, "true peak %.2f dBTP is over the −1 dBTP ceiling", tp2);
        CHECK(l2 > l0 + 4.f, "limited version should still be louder (%.1f vs %.1f LUFS)", l2, l0);
    }

    // 10. User bus (v6): a track routed to BUS 2 follows that bus's fader and its inserts; other buses don't touch it.
    {
        auto busRun = [&](float busDb, bool withComp) {
            W w; W::T t; t.kind = kSynth; t.program = 81; t.route = 2 + 1; w.tracks.push_back(t); w.blocks.push_back(blk);
            w.buses = { W::Bus{ -60 }, W::Bus{ busDb } };
            if (withComp) { W::Ins c{ kOwnerBus0 + 1, FxComp }; float cp[8] = { -30.f, 10.f, 1.f, 50.f, 0.f, 0.f, 1.f, 0.f }; std::memcpy(c.p, cp, sizeof cp); w.inserts.push_back(c); }
            auto e = mk(w); e->noteOn(0, 69, 1.f); run(*e, int(sr * 0.5)); return peak(int(sr * 0.3), int(sr * 0.5));
        };
        const float at0 = busRun(0, false), atMinus12 = busRun(-12, false), comp = busRun(0, true);
        CHECK(at0 > 0.1f, "bus at 0 dB should pass the track (%g)", at0);
        CHECK(std::fabs(20 * std::log10(atMinus12 / at0) + 12) < 0.5f, "bus fader −12 dB gave %+.1f dB", 20 * std::log10(atMinus12 / at0));
        CHECK(comp < at0 * 0.7f, "the bus's compressor should work on the routed track (%g vs %g)", comp, at0);
        W bad; W::T t; t.route = 2 + 3; bad.tracks.push_back(t); bad.blocks.push_back(blk); bad.buses = { W::Bus{}, W::Bus{} };
        auto e = std::make_unique<Engine>(); e->prepare(sr); auto by = bad.bytes();
        CHECK(!e->loadSnapshot(by.data(), uint32_t(by.size())), "a route to a bus that isn't there must be refused");
    }
    // 11. Insert MIX (v6): a delay at mix 0 is dry, at 0.5 its echo is half as loud as fully wet.
    {
        auto echo = [&](float mix) {
            W w; W::T t; t.kind = kDrumSynth; w.tracks.push_back(t); w.blocks.push_back(blk);
            W::Ins d{ 0, FxDelay }; float dp[8] = { 1.f, 0.5f, 0.5f, 0.f, 20.f, 18000.f, 0.f, 0.f }; std::memcpy(d.p, dp, sizeof dp); d.mix = mix; w.inserts.push_back(d);
            auto e = mk(w); e->noteOn(0, 37, 1.f); run(*e, int(sr * 0.6)); return peak(int(sr * 0.49), int(sr * 0.56));
        };
        const float wet = echo(1), half = echo(0.5f), dry = echo(0);
        CHECK(dry < 1e-4f, "mix 0 should leave no echo (%g)", dry);
        CHECK(std::fabs(half / wet - 0.5f) < 0.08f, "mix 0.5 echo should be half of fully wet (%g / %g)", half, wet);
    }
    // 12. MONO BASS (v6): a hard-left bass comes out with the lows in the middle; the highs stay wide.
    {
        auto side = [&](bool mono, uint32_t pitch) {
            W w; W::T t; t.kind = kSynth; t.program = 81; t.pan = -1; t.gain = 0.3f; w.tracks.push_back(t); w.blocks.push_back(blk); w.monoBass = mono;
            auto e = mk(w); e->noteOn(0, pitch, 1.f); run(*e, int(sr * 0.6));
            double s = 0, m = 0; for (int i = int(sr * 0.3); i < int(sr * 0.6); ++i) { s += std::fabs(L[i] - R[i]); m += std::fabs(L[i] + R[i]); }
            return s / m;   // 1 = hard left, 0 = centre
        };
        CHECK(side(false, 33) > 0.9, "without MONO BASS the bass stays left (%g)", side(false, 33));
        CHECK(side(true, 33) < 0.35, "MONO BASS should pull a 55 Hz bass to the middle (%g)", side(true, 33));
        CHECK(side(true, 93) > 0.8, "MONO BASS must leave a 1.8 kHz part wide (%g)", side(true, 93));
    }
    // 13. Mid SWEEP (v6): +12 dB on the mid moves with eqMidHz.
    {
        auto lvl = [&](float hz, float gain) {
            W w; W::T t; t.kind = kSynth; t.program = 81; t.eqMid = gain; t.eqMidHz = hz; t.gain = 0.1f; w.tracks.push_back(t); w.blocks.push_back(blk);
            auto e = mk(w); e->noteOn(0, 45, 1.f); run(*e, int(sr * 0.4)); return peak(int(sr * 0.2), int(sr * 0.4));   // 110 Hz square
        };
        const double near = 20 * std::log10(lvl(220, 12) / lvl(220, 0)), far = 20 * std::log10(lvl(6000, 12) / lvl(6000, 0));
        CHECK(near > 3, "mid boost swept near the tone should lift it (%+.1f dB)", near);
        CHECK(near > far + 2, "sweeping away should lift it less (%+.1f vs %+.1f dB)", near, far);
    }
}
