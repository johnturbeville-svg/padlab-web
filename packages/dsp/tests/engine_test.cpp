// Native unit tests for the PADLAB engine (native blueprint M03 acceptance).
#include "engine/engine.h"
#include "snapshot_writer.h"
#include <cstdio>
#include <fstream>
#include <memory>
#include <vector>

using namespace padlab;
using namespace padlab::test;

static int failures = 0;
#define CHECK(cond, ...) do { if (!(cond)) { ++failures; std::printf("FAIL %s:%d  ", __FILE__, __LINE__); std::printf(__VA_ARGS__); std::printf("\n"); } } while (0)

static std::unique_ptr<Engine> makeEngine(const W& w, double sr = 48000) {
    auto e = std::make_unique<Engine>();
    e->prepare(sr);
    auto b = w.bytes();
    if (!e->loadSnapshot(b.data(), uint32_t(b.size()))) { ++failures; std::printf("FAIL snapshot rejected\n"); }
    e->log.enabled = true;
    return e;
}
static void render(Engine& e, int frames) {
    static float L[kMaxBlockFrames], R[kMaxBlockFrames];
    for (int done = 0; done < frames; done += 128) e.process(L, R, 128);
}
static W kickPattern(float bpm, float swing = 0, float human = 0) {
    W w; w.bpm = bpm;
    W::T t; t.kind = kKick; if (swing > 0) { t.flags |= kSwingOn; t.swing = swing; } if (human > 0) { t.flags |= kHumanOn; t.human = human; }
    w.tracks.push_back(t);
    W::B b; for (uint32_t i = 0; i < 16; ++i) b.ev.push_back(step(0, i)); w.blocks.push_back(b);
    return w;
}

static void testSampleAccurate() {
    // A 16-step kick pattern at 140 BPM is sample-accurate (M03 acceptance).
    const double sr = 48000, spt = sr * 60.0 / (140.0 * kPPQ);
    auto e = makeEngine(kickPattern(140));
    e->play(PlayMode::Block, 0, 0, false);
    render(*e, int(sr * 4));
    CHECK(e->log.count >= 32, "expected ≥32 hits over two loops, got %d", e->log.count);
    for (int i = 0; i < 32 && i < e->log.count; ++i) {
        const int64_t want = std::llround(double(i) * 240.0 * spt);
        CHECK(e->log.e[i].sample == want, "hit %d at sample %lld, want %lld", i, (long long)e->log.e[i].sample, (long long)want);
    }
}

static void testSwing() {
    const double sr = 48000, spt = sr * 60.0 / (120.0 * kPPQ);
    auto e = makeEngine(kickPattern(120, 50));
    e->play(PlayMode::Block, 0, 0, false);
    render(*e, int(sr * 2));
    for (int i = 0; i < 16; ++i) {
        const double tick = i * 240.0 + ((i & 1) ? 0.5 * 240.0 * 0.5 : 0.0);   // swing 50 % → odd steps +1/4 step
        CHECK(e->log.e[i].sample == std::llround(tick * spt), "swing hit %d at %lld want %lld", i, (long long)e->log.e[i].sample, (long long)std::llround(tick * spt));
    }
}

static void testHumanFeel() {
    const double sr = 48000, spt = sr * 60.0 / (120.0 * kPPQ);
    auto a = makeEngine(kickPattern(120, 0, 100)), b = makeEngine(kickPattern(120, 0, 100));
    a->play(PlayMode::Block, 0, 0, false); b->play(PlayMode::Block, 0, 0, false);
    render(*a, int(sr * 4)); render(*b, int(sr * 4));
    int moved = 0, velMoved = 0;
    for (int i = 0; i < 32; ++i) {
        const int64_t nominal = std::llround(i * 240.0 * spt), off = a->log.e[i].sample - nominal;
        CHECK(std::llabs(off) <= int64_t(0.020 * sr) + 1, "human offset %lld out of ±20 ms", (long long)off);
        const int dv = int(a->log.e[i].vel) - 100;
        CHECK(dv >= -19 && dv <= 19, "human velocity change %d out of ±19", dv);
        CHECK(a->log.e[i].sample == b->log.e[i].sample && a->log.e[i].vel == b->log.e[i].vel, "human feel not repeatable at hit %d", i);
        moved += off != 0; velMoved += dv != 0;
    }
    CHECK(moved > 20 && velMoved > 20, "human feel barely changed anything (%d, %d)", moved, velMoved);
    // The second pass of the loop differs from the first (variation), but is still repeatable.
    CHECK(a->log.e[0].sample - 0 != a->log.e[16].sample - std::llround(16 * 240.0 * spt) || a->log.e[1].vel != a->log.e[17].vel, "every loop pass identical");
}

static void testChanceRatchetNudge() {
    W w = kickPattern(120);
    w.blocks[0].ev.clear();
    EventInfo r = step(0, 0); r.ratchet = 3; w.blocks[0].ev.push_back(r);
    EventInfo c = step(0, 4); c.chance = 0; w.blocks[0].ev.push_back(c);
    EventInfo n = step(0, 8); n.nudgeMs = -10; w.blocks[0].ev.push_back(n);
    auto e = makeEngine(w);
    e->play(PlayMode::Block, 0, 0, false);
    render(*e, 48000 * 2 - 4800);   // just under one loop
    CHECK(e->log.count == 4, "ratchet 3 + chance 0 + one nudged hit → 4 hits, got %d", e->log.count);
    const double spt = 48000 * 60.0 / (120.0 * kPPQ);
    CHECK(e->log.e[1].sample == std::llround(80.0 * spt), "second ratchet hit at %lld", (long long)e->log.e[1].sample);
    CHECK(e->log.e[3].sample == std::llround(8 * 240.0 * spt) - 480, "nudge −10 ms gave %lld", (long long)e->log.e[3].sample);
}

static void testSongModeAndLoop() {
    W w = kickPattern(120);
    w.blocks[0].ev = { step(0, 0) };                 // one hit per bar
    w.clips.push_back({ 0, 2, 2, 0 });               // block at bars 3–4
    const double barSamples = 48000 * 2.0;           // 120 BPM, 4/4
    auto e = makeEngine(w);
    e->play(PlayMode::Song, 0, 0, false);
    render(*e, int(barSamples * 5));
    CHECK(e->log.count == 2, "song mode: 2 hits expected, got %d", e->log.count);
    CHECK(e->log.count > 0 && e->log.e[0].sample == std::llround(2 * barSamples), "first hit at bar 3");
    CHECK(e->status()[kStPlaying] == 0.f, "song stops at its end when loop is off");

    auto l = makeEngine(w);
    l->setLoop(true, 2, 4);
    l->play(PlayMode::Song, 0, 2 * 3840.0, false);   // start at bar 3, loop bars 3–4
    render(*l, int(barSamples * 6));
    CHECK(l->log.count == 6, "loop bars 3–4 for 6 bars → 6 hits, got %d", l->log.count);
}

static void testCountIn() {
    auto e = makeEngine(kickPattern(120));
    e->play(PlayMode::Block, 0, 0, true);
    static float L[128], R[128];
    float first = -1; bool sawOne = false;
    for (int i = 0; i < 48000 * 2 / 128; ++i) { e->process(L, R, 128); const float c = e->status()[kStCountIn]; if (first < 0) first = c; if (c == 1.f) sawOne = true; }
    CHECK(first == 4.f && sawOne, "count-in should run 4-3-2-1 (first %g)", first);
    render(*e, 4800);
    CHECK(e->log.count > 0 && e->log.e[0].sample == 96000, "first hit after one count-in bar, got %lld", e->log.count ? (long long)e->log.e[0].sample : -1LL);
}

static void testTempoChangeKeepsPosition() {
    auto e = makeEngine(kickPattern(120));
    e->play(PlayMode::Block, 0, 0, false);
    render(*e, 24000);
    const float before = e->status()[kStSongTick];
    W faster = kickPattern(180); auto b = faster.bytes(); e->loadSnapshot(b.data(), uint32_t(b.size()));
    render(*e, 128);
    CHECK(std::fabs(e->status()[kStSongTick] - before) < 40, "tempo change jumped the playhead (%g → %g)", before, e->status()[kStSongTick]);
}

static void testLoudnessAndTruePeak() {
    // 997 Hz stereo sine at amplitude A reads 20·log10(A) LUFS (EBU R128 / BS.1770 calibration).
    const double sr = 48000; Loudness lu; lu.prepare(sr);
    const double A = 0.1;
    for (int i = 0; i < int(sr * 10); ++i) { const float x = float(A * std::sin(2 * kPi * 997.0 * i / sr)); lu.push(x, x); }
    const double want = 20 * std::log10(A);
    CHECK(std::fabs(lu.integratedLufs() - want) < 0.5, "integrated %g LUFS, want %g ±0.5", lu.integratedLufs(), want);
    CHECK(std::fabs(lu.momentaryLufs() - want) < 0.5, "momentary %g", lu.momentaryLufs());
    // Gating: adding silence must not pull integrated loudness down.
    for (int i = 0; i < int(sr * 10); ++i) lu.push(0, 0);
    CHECK(std::fabs(lu.integratedLufs() - want) < 0.5, "gated integrated %g", lu.integratedLufs());

    // True peak: fs/4 sine at 45° has samples at 0.707 but a real peak of 1.0.
    TruePeak tp; tp.prepare(sr);
    for (int i = 0; i < 4800; ++i) { const float x = float(std::sin(kPi / 2 * i + kPi / 4)); tp.push(0, x); }
    const double tpDb = 20 * std::log10(tp.peak);
    CHECK(tpDb > -0.6 && tpDb < 0.6, "true peak %g dB, want ≈ 0 (sample peak is −3 dB)", tpDb);
}

static void testAudibleAndMix() {
    W w = kickPattern(120); w.tracks[0].flags &= ~kAudible;    // muted
    auto e = makeEngine(w);
    e->play(PlayMode::Block, 0, 0, false);
    render(*e, 48000);
    CHECK(e->log.count == 0, "muted track still triggered %d hits", e->log.count);
    auto s = makeEngine(kickPattern(120));
    s->play(PlayMode::Block, 0, 0, false);
    render(*s, 48000);
    CHECK(s->status()[kStMasterPeakL] > 0.05f, "kick should be audible on the master (peak %g)", s->status()[kStMasterPeakL]);
}

static void testBadSnapshotRejected() {
    auto ep = std::make_unique<Engine>(); Engine& e = *ep; e.prepare(48000);
    uint8_t junk[64] = { 1, 2, 3 };
    CHECK(!e.loadSnapshot(junk, sizeof junk), "junk snapshot accepted");
}

#include "sampler_test.hpp"
#include "synth_test.hpp"
#include "arrange_test.hpp"
#include "console_test.hpp"

static void testTypeScriptFixture() {
    // The snapshot written by packages/engine/src/snapshot.ts (see snapshot.test.ts) must parse here.
#ifdef PADLAB_FIXTURES
    std::ifstream f(std::string(PADLAB_FIXTURES) + "/ts_default_song.snap", std::ios::binary);
    std::vector<uint8_t> bytes((std::istreambuf_iterator<char>(f)), {});
    if (bytes.empty()) { std::printf("skip: fixture missing (run pnpm test first)\n"); return; }
    auto ep = std::make_unique<Engine>(); Engine& e = *ep; e.prepare(48000); e.log.enabled = true;
    CHECK(e.loadSnapshot(bytes.data(), uint32_t(bytes.size())), "TypeScript snapshot rejected");
    e.play(PlayMode::Block, 0, 0, false);
    render(e, 48000 * 2);
    // The fixture song: kick on steps 1,5,9,13 and snare on 5,13 at 120 BPM → 6 hits per bar.
    CHECK(e.log.count == 6, "fixture should give 6 hits in one bar, got %d", e.log.count);
#endif
}

static void testNoteRepeat() {
    // LIVE PADS REPEAT: free-running from the press when stopped; on the 1/16 grid while playing; ARP walks its steps.
    const double sr = 48000, spt = sr * 60.0 / (120.0 * kPPQ);
    {
        W w; W::T t; t.kind = kKick; w.tracks.push_back(t); W::B b; w.blocks.push_back(b);
        auto e = makeEngine(w);
        render(*e, 1000);   // press somewhere off the grid
        e->repeatPitch(0, 0, 36);
        e->repeatStart(0, 0, 0.8f, 240, 1, false, 0.5f);
        render(*e, 23000);   // just under 0.5 s (renders round up to 128-sample blocks): hits at 0, 1/8, 1/4, 3/8 s
        e->repeatStop(0);
        render(*e, int(sr * 0.5));
        CHECK(e->log.count == 4, "just under 0.5 s of 1/16 repeats at 120 BPM should give 4 hits, got %d", e->log.count);
        for (int i = 1; i < e->log.count; ++i)
            CHECK(e->log.e[i].sample - e->log.e[0].sample == std::llround(i * 240 * spt), "free-running hit %d off", i);
        CHECK(e->status()[kStLive] == 4.f, "the fired ring counts 4 (%g)", e->status()[kStLive]);
    }
    {
        W w; W::T t; t.kind = kKick; w.tracks.push_back(t); W::B b; w.blocks.push_back(b);
        auto e = makeEngine(w);
        e->play(PlayMode::Block, 0, 0, false);
        render(*e, 3000);   // 3000 samples = 0.0625 s: between grid lines
        for (int k = 0; k < 3; ++k) e->repeatPitch(1, k, uint32_t(60 + 4 * k));
        e->repeatStart(1, 0, 1.f, 240, 3, false, 0.5f);
        render(*e, int(sr * 0.4));
        CHECK(e->log.count >= 4, "playing: repeats keep coming (%d)", e->log.count);
        for (int i = 1; i < e->log.count; ++i) {
            const double tick = double(e->log.e[i].sample) / spt;
            CHECK(std::fabs(tick - std::round(tick / 240) * 240) < 0.6, "playing: hit %d at tick %.2f, off the 1/16 grid", i, tick);
            CHECK(e->log.e[i].pitch == uint32_t(60 + 4 * (i % 3)), "ARP step %d plays %u", i, e->log.e[i].pitch);
        }
        const float* st = e->status();
        CHECK(st[kStLive + 1 + 3 * 1 + 2] == 240.f, "the second fired note is logged at song tick 240 (%g)", st[kStLive + 1 + 3 * 1 + 2]);
    }
}

static void testFinishPro() {
    // MULTIBAND: three bands that sum back flat (a quiet tone passes at the same level, any frequency);
    // a loud low tone is turned down more than a loud mid one. SOFT CLIP never goes past its ceiling.
    const double sr = 48000;
    auto level = [&](double hz, float amp) {
        MultibandComp mb; mb.prepare(sr);
        static float L[48000], R[48000];
        for (int i = 0; i < 48000; ++i) L[i] = R[i] = amp * float(std::sin(2 * kPi * hz * i / sr));
        mb.process(L, R, 48000);
        float pk = 0; for (int i = 24000; i < 48000; ++i) pk = std::fmax(pk, std::fabs(L[i]));
        return pk / amp;
    };
    for (double hz : { 60.0, 150.0, 1000.0, 4000.0, 9000.0 })
        CHECK(std::fabs(level(hz, 0.01f) - 1.f) < 0.06f, "multiband not flat at %g Hz (%g)", hz, level(hz, 0.01f));
    const float lowLoud = level(60, 0.9f), midLoud = level(1000, 0.9f);
    CHECK(lowLoud < 0.6f && lowLoud < midLoud, "loud lows should be tamed most (low %g, mid %g)", lowLoud, midLoud);
    const float t = 0.89f;
    float worst = 0; for (float x = -4.f; x <= 4.f; x += 0.01f) worst = std::fmax(worst, std::fabs(softClip(x, t)));
    CHECK(worst <= t + 1e-4f, "soft clip went over its ceiling (%g)", worst);
    CHECK(softClip(0.3f, t) == 0.3f, "soft clip must leave quiet signals alone");
}

static void testEditSound() {
    // EDIT SOUND: a slow attack starts quiet; a shorter decay ends a drum hit sooner; tune moves the pitch.
    const double sr = 48000;
    static float L[48000], R[48000];
    auto render = [&](uint32_t kind, uint32_t program, uint32_t pitch, float attackWord, float decayWord, float tuneSemis) {
        W w; W::T t; t.kind = kind; t.program = program; t.flags |= kPitched; t.sAttack = attackWord; t.sDecay = decayWord; t.sTune = tuneSemis;
        w.tracks.push_back(t); W::B b; w.blocks.push_back(b);
        auto e = makeEngine(w);
        std::memset(L, 0, sizeof L);
        e->noteOn(0, pitch, 1.f);
        for (int i = 0; i < 48000; i += 128) e->process(L + i, R + i, 128);
        return std::vector<float>(L, L + 48000);
    };
    auto peak = [](const std::vector<float>& x, int a, int z) { float p = 0; for (int i = a; i < z; ++i) p = std::fmax(p, std::fabs(x[i])); return p; };
    const auto own = render(kSynth, 81, 60, 0, 0, 0), slow = render(kSynth, 81, 60, 1.5f, 0, 0);   // attack word = 0.5 s + 1
    CHECK(peak(slow, 0, 960) < 0.2f * peak(own, 0, 960), "slow attack should start quiet (%g vs %g)", peak(slow, 0, 960), peak(own, 0, 960));
    const auto kick = render(kDrumSynth, 1, 36, 0, 0, 0), shortKick = render(kDrumSynth, 1, 36, 0, 0.25f, 0);
    CHECK(peak(shortKick, 14400, 19200) < 0.2f * peak(kick, 14400, 19200), "decay 0.25 should end the kick sooner");
    // tune +12: a pure-ish synth tone crosses zero about twice as often
    auto crossings = [](const std::vector<float>& x) { int c = 0; for (int i = 12001; i < 24000; ++i) c += (x[i - 1] < 0) != (x[i] < 0); return c; };
    const int c0 = crossings(render(kSynth, 81, 48, 0, 0, 0)), c12 = crossings(render(kSynth, 81, 48, 0, 0, 12.f));
    CHECK(c12 > c0 * 1.6 && c12 < c0 * 2.4, "tune +12 should double the pitch (%d → %d crossings)", c0, c12);
}

static void testCutItself() {
    // CUT ITSELF: a second hit on the track stops the first one's tail (808 kick, 0.9 s decay).
    const double sr = 48000;
    static float L[48000], R[48000];
    auto tail = [&](bool cut) {
        W w; W::T t; t.kind = kDrumSynth; if (cut) t.flags |= kCutItself; w.tracks.push_back(t); W::B b; w.blocks.push_back(b);
        auto e = makeEngine(w);
        e->noteOn(0, 36, 1.f);
        for (int i = 0; i < int(sr * 0.3); i += 128) e->process(L + i, R + i, 128);
        e->noteOn(0, 75, 0.01f);   // a short quiet clave: gone by 0.45 s
        for (int i = int(sr * 0.3); i < int(sr * 0.5); i += 128) e->process(L + i, R + i, 128);
        float p = 0; for (int i = int(sr * 0.45); i < int(sr * 0.5); ++i) p = std::fmax(p, std::fabs(L[i]));
        return p;
    };
    const float on = tail(true), off = tail(false);
    CHECK(off > 0.05f, "without CUT ITSELF the kick still rings at 0.45 s (%g)", off);
    CHECK(on < off * 0.05f, "with CUT ITSELF the second hit stops it (%g vs %g; what is left is the clave)", on, off);
}

static void testHatChoke() {
    // A closed (or pedal) hat on another drum track cuts the open hat, as on a real kit; a pitched track's note 42 doesn't.
    const double sr = 48000;
    static float L[48000], R[48000];
    auto tail = [&](int closedOn, uint32_t closedFlags) {
        W w; W::T open; open.kind = kDrumSynth; open.flags = kAudible; w.tracks.push_back(open);
        W::T closed = open; closed.flags = closedFlags; w.tracks.push_back(closed); W::B b; w.blocks.push_back(b);
        auto e = makeEngine(w);
        e->noteOn(0, 46, 1.f);
        for (int i = 0; i < int(sr * 0.1); i += 128) e->process(L + i, R + i, 128);
        if (closedOn >= 0) e->noteOn(uint32_t(closedOn), 42, 0.01f);   // quiet and short: gone by 0.25 s
        for (int i = int(sr * 0.1); i < int(sr * 0.3); i += 128) e->process(L + i, R + i, 128);
        float p = 0; for (int i = int(sr * 0.25); i < int(sr * 0.3); ++i) p = std::fmax(p, std::fabs(L[i]));
        return p;
    };
    const float ringing = tail(-1, kAudible), choked = tail(1, kAudible), pitched = tail(1, kAudible | kPitched);
    CHECK(ringing > 0.01f, "the open hat still rings at 0.25 s on its own (%g)", ringing);
    CHECK(choked < ringing * 0.05f, "a closed hat on another drum track chokes it (%g vs %g)", choked, ringing);
    CHECK(pitched > ringing * 0.5f, "note 42 on a pitched track leaves it ringing (%g vs %g)", pitched, ringing);
}

int main() {
    testSampleAccurate(); testSwing(); testHumanFeel(); testChanceRatchetNudge(); testSongModeAndLoop();
    testCountIn(); testTempoChangeKeepsPosition(); testLoudnessAndTruePeak(); testAudibleAndMix();
    testBadSnapshotRejected(); testTypeScriptFixture(); testSampler(); testSynth(); testAudioClipsAndAutomation(); testConsole(); testNoteRepeat(); testCutItself(); testHatChoke(); testFinishPro(); testEditSound();
    std::printf(failures ? "%d FAILED\n" : "all engine tests passed\n", failures);
    return failures ? 1 : 0;
}
