// Sampler tests (W04). Included by engine_test.cpp.
#pragma once
#include <vector>

struct TestInst {
    std::vector<int16_t> soft, loud, hat;
    std::vector<uint32_t> def;
    void zone(uint32_t sample, int lokey, int hikey, int root, int lovel, int hivel, int rr, int rrCount, int group, int offBy, uint32_t ls, uint32_t le) {
        float z = 0; uint32_t zu; std::memcpy(&zu, &z, 4);
        uint32_t q[16] = { sample, uint32_t(lokey), uint32_t(hikey), uint32_t(root), uint32_t(lovel), uint32_t(hivel), uint32_t(rr), uint32_t(rrCount), 0,
                           uint32_t(group + 1), uint32_t(offBy + 1), zu, zu, zu, ls, le };
        def.insert(def.end(), q, q + 16);
    }
};

static std::vector<int16_t> sine(double hz, double secs, double amp, double sr = 48000) {
    std::vector<int16_t> v(size_t(secs * sr));
    for (size_t i = 0; i < v.size(); ++i) v[i] = int16_t(amp * 32767 * std::sin(2 * kPi * hz * i / sr));
    return v;
}
static std::vector<uint32_t> header(float a, float d, float s, float r, float vc, uint32_t flags, uint32_t zones) {
    auto f = [](float x) { uint32_t u; std::memcpy(&u, &x, 4); return u; };
    return { f(a), f(d), f(s), f(r), f(vc), flags, zones };
}
/** Counts rising zero crossings — a frequency estimate. */
static int crossings(const float* x, int n) { int c = 0; for (int i = 1; i < n; ++i) if (x[i - 1] < 0 && x[i] >= 0) ++c; return c; }

static void testSampler() {
    const double sr = 48000;
    auto e = std::make_unique<Engine>(); e->prepare(sr);
    W w; W::T t; t.kind = kSampler; t.program = 3; w.tracks.push_back(t);
    W::B b; w.blocks.push_back(b);
    auto snap = w.bytes(); e->loadSnapshot(snap.data(), uint32_t(snap.size()));

    // Instrument 3: soft and loud layers of a 440 Hz tone rooted at A4 (69); loud has 2 round robins.
    TestInst ti;
    ti.soft = sine(440, 1.0, 0.2); ti.loud = sine(440, 1.0, 0.8); ti.hat = sine(3000, 2.0, 0.5);
    e->bank.setSample(10, ti.soft.data(), uint32_t(ti.soft.size()), 1);
    e->bank.setSample(11, ti.loud.data(), uint32_t(ti.loud.size()), 1);
    e->bank.setSample(12, ti.loud.data(), uint32_t(ti.loud.size()), 1);
    ti.def = header(0.0005f, 0, 1, 0.05f, 1.0f, 0, 3);
    ti.zone(10, 0, 127, 69, 1, 63, 1, 1, -1, -1, 24000, 47000);     // soft, looped
    ti.zone(11, 0, 127, 69, 64, 127, 1, 2, -1, -1, 0, 0);
    ti.zone(12, 0, 127, 69, 64, 127, 2, 2, -1, -1, 0, 0);
    auto* bytes = reinterpret_cast<const uint8_t*>(ti.def.data());
    CHECK(e->bank.loadInstrument(3, bytes, uint32_t(ti.def.size() * 4)), "instrument rejected");

    CHECK(e->bank.pick(3, 69, 30) == int(e->bank.inst[3].firstZone), "soft velocity should pick the soft layer");
    const int r1 = e->bank.pick(3, 69, 120), r2 = e->bank.pick(3, 69, 120), r3 = e->bank.pick(3, 69, 120);
    CHECK(r1 != r2 && r1 == r3, "loud hits should alternate round robins (%d %d %d)", r1, r2, r3);
    e->bank.resetRoundRobin();

    // Playing A5 (81) doubles the pitch of the A4 sample.
    static float L[48000], R[48000];
    e->noteOn(0, 81, 0.25f);
    for (int i = 0; i < 48000; i += 128) e->process(L + i, R + i, 128);
    const int c = crossings(L + 4800, 24000);   // 0.5 s window → ~440 crossings at 880 Hz
    CHECK(c > 430 && c < 450, "A5 from an A4 sample should be ~880 Hz (%d crossings in 0.5 s)", c);

    // The soft layer loops: still sounding 2.5 s after the note started (sample is 1 s long).
    auto e2 = std::make_unique<Engine>(); e2->prepare(sr); e2->loadSnapshot(snap.data(), uint32_t(snap.size()));
    e2->bank.setSample(10, ti.soft.data(), uint32_t(ti.soft.size()), 1);
    e2->bank.loadInstrument(3, bytes, uint32_t(ti.def.size() * 4));
    e2->noteOn(0, 69, 0.2f);
    float pk = 0;
    for (int i = 0; i < int(2.6 * sr); i += 128) { e2->process(L, R, 128); if (i > 2.4 * sr) for (int j = 0; j < 128; ++j) pk = std::fmax(pk, std::fabs(L[j])); }
    CHECK(pk > 0.02f, "looped sample should still sound at 2.5 s (peak %g)", pk);
    e2->noteOff(0, 69);
    for (int i = 0; i < int(0.3 * sr); i += 128) e2->process(L, R, 128);
    pk = 0; for (int j = 0; j < 128; ++j) pk = std::fmax(pk, std::fabs(L[j]));
    CHECK(pk < 0.001f, "note-off should release the looped note (peak %g)", pk);

    // Choke: open hat (group 2, offBy 1) is silenced by a closed hat (group 1).
    auto e3 = std::make_unique<Engine>(); e3->prepare(sr); e3->loadSnapshot(snap.data(), uint32_t(snap.size()));
    TestInst kit; kit.hat = ti.hat;
    e3->bank.setSample(20, kit.hat.data(), uint32_t(kit.hat.size()), 1);
    kit.def = header(0.0005f, 0, 1, 0.1f, 1.0f, 1, 2);
    kit.zone(20, 46, 46, 46, 1, 127, 1, 1, 2, 1, 0, 0);   // open hat
    kit.zone(20, 42, 42, 42, 1, 127, 1, 1, 1, -1, 0, 0);  // closed hat
    e3->bank.loadInstrument(3, reinterpret_cast<const uint8_t*>(kit.def.data()), uint32_t(kit.def.size() * 4));
    e3->noteOn(0, 46, 1.f);
    for (int i = 0; i < 4800; i += 128) e3->process(L, R, 128);
    e3->noteOn(0, 42, 0.01f);   // very quiet closed hat
    for (int i = 0; i < 2400; i += 128) e3->process(L, R, 128);
    pk = 0; for (int j = 0; j < 128; ++j) pk = std::fmax(pk, std::fabs(L[j]));
    CHECK(pk < 0.02f, "closed hat should choke the open hat within 50 ms (peak %g)", pk);
}
