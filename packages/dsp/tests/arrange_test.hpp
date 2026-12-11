// ARRANGE engine tests (W07): audio clips and automation. Included by engine_test.cpp.
#pragma once

static void testAudioClipsAndAutomation() {
    const double sr = 48000, spt = sr * 60.0 / (120.0 * kPPQ), barS = 2 * sr;   // 120 BPM: a bar is 2 s
    static float L[48000 * 8], R[48000 * 8];
    std::vector<int16_t> tone = sine(440, 3.0, 0.5);   // a 3-second "recording"

    auto mk = [&](W& w) {
        auto e = std::make_unique<Engine>(); e->prepare(sr);
        e->bank.setSample(12288, tone.data(), uint32_t(tone.size()), 1);
        auto b = w.bytes(); CHECK(e->loadSnapshot(b.data(), uint32_t(b.size())), "v2 snapshot rejected");
        return e;
    };
    auto renderInto = [&](Engine& e, int frames) { for (int i = 0; i < frames; i += 128) e.process(L + i, R + i, 128); };
    auto peak = [&](int a, int b) { float p = 0; for (int i = a; i < b; ++i) p = std::fmax(p, std::fabs(L[i])); return p; };

    // A clip at bar 2 (tick 3840), 1 bar long: silent before, sounding during, silent after.
    W w; W::T t; t.kind = kAudio; w.tracks.push_back(t); W::B blk; w.blocks.push_back(blk);
    w.clips.push_back({ 0, 0, 4 });   // keeps song mode going for 4 bars
    w.audio.push_back({ 0, 12288, 3840, 3840 });
    auto e = mk(w);
    e->play(PlayMode::Song, 0, 0, false);
    renderInto(*e, int(barS * 3));
    CHECK(peak(0, int(barS) - 64) < 1e-4f, "clip sounded before its bar");
    CHECK(peak(int(barS) + 256, int(barS * 2) - 256) > 0.3f, "clip silent during its bar (%g)", peak(int(barS) + 256, int(barS * 2) - 256));
    CHECK(peak(int(barS * 2) + 64, int(barS * 3)) < 1e-4f, "clip kept playing after its end");

    // Starting playback half-way through the clip resumes it mid-way (not from its start, not silent).
    auto e2 = mk(w);
    e2->play(PlayMode::Song, 0, 3840 + 1920, false);
    renderInto(*e2, int(barS * 0.5));
    CHECK(peak(256, int(barS * 0.5) - 256) > 0.3f, "clip should resume when playback starts inside it");

    // Fade in: the first part of the clip is quieter than the middle.
    W wf = w; wf.audio[0].fadeIn = 960;   // one beat
    auto e3 = mk(wf);
    e3->play(PlayMode::Song, 0, 0, false);
    renderInto(*e3, int(barS * 2));
    CHECK(peak(int(barS), int(barS) + 2400) < 0.15f && peak(int(barS * 1.5), int(barS * 1.6)) > 0.4f, "fade-in not applied");

    // Automation: the fader falls from 0 dB to −60 dB (silence) across bar 2 on a looping block track.
    W wa; W::T k; k.kind = kSampler; k.program = 99; wa.tracks.push_back(k);   // no instrument: use the audio track instead
    wa.tracks[0].kind = kAudio;
    W::B blk2; wa.blocks.push_back(blk2); wa.clips.push_back({ 0, 0, 4 });
    wa.audio.push_back({ 0, 12288, 0, 3840 * 2 });
    wa.lanes.push_back({ 0, 0, { { 0, 0.f }, { 3840, 0.f }, { 3840 * 2 - 960, -60.f } } });
    auto e4 = mk(wa);
    e4->play(PlayMode::Song, 0, 0, false);
    renderInto(*e4, int(barS * 2));
    CHECK(peak(int(barS * 0.4), int(barS * 0.6)) > 0.4f, "automation: full level in bar 1");
    CHECK(peak(int(barS * 1.8), int(barS * 1.9)) < 0.01f, "automation: faded out by the end of bar 2 (%g)", peak(int(barS * 1.8), int(barS * 1.9)));

    // Master automation (param 6, v5): the master fader drops to −60 dB at bar 2.
    W wm = wa; wm.lanes = { { 0, 6, { { 0, 0.f }, { 3840, 0.f }, { 3840 + 1, -60.f } } } };
    auto e5 = mk(wm);
    e5->play(PlayMode::Song, 0, 0, false);
    renderInto(*e5, int(barS * 2));
    CHECK(peak(int(barS * 0.4), int(barS * 0.6)) > 0.4f, "master automation: full level in bar 1");
    CHECK(peak(int(barS * 1.4), int(barS * 1.6)) < 0.01f, "master automation: silent in bar 2 (%g)", peak(int(barS * 1.4), int(barS * 1.6)));
    // Stopping puts the song's own master level back.
    e5->stop(); e5->play(PlayMode::Song, 0, 0, false); wm.lanes.clear();
    auto e6 = mk(wm); e6->play(PlayMode::Song, 0, 3840, false);
    renderInto(*e6, int(barS * 0.5));
    CHECK(peak(int(barS * 0.1), int(barS * 0.4)) > 0.4f, "without automation bar 2 plays at full level");
    (void)spt;
}
