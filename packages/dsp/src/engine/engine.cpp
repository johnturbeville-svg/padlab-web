#include "engine.h"

namespace padlab {

static constexpr double kLookaheadSec = 0.08;   // > max nudge (50 ms) + max Human Feel (20 ms)

void Engine::prepare(double sampleRate) {
    sr = sampleRate;
    for (auto& m : trackMeter) m.prepare(sr);
    masterMeterL.prepare(sr); masterMeterR.prepare(sr);
    tp.prepare(sr); loud.prepare(sr);
    limRelease = float(std::exp(-1.0 / (0.1 * sr)));
    presets.build();
    for (auto& e : eq) e.prepare(sr);
    for (auto& e : retEq) e.prepare(sr);
    masterEq.prepare(sr);
    for (auto& m : busMeter) m.prepare(sr);
    finish.prepare(sr);
    sideHp.set(sr, 120, 0.7071, true);
    spkHp.set(sr, 400, 0.9, true); spkLp.set(sr, 5000, 0.7071, false);
    for (int t = 0; t < kMaxTracks; ++t) { hpHz[t] = lpHz[t] = -1; gainL[t] = gainR[t] = 0; }
    st[kStSampleRate] = float(sr);
}

bool Engine::loadSnapshot(const uint8_t* data, uint32_t bytes) {
    if (!spare->parse(data, bytes)) return false;
    // Keep the playhead where it is if the tempo changed.
    const double oldSpt = samplesPerTick();
    const double cont = double(now - startSample) / oldSpt;
    Snapshot* old = snap; snap = spare; spare = old;
    if (playing) startSample = now - int64_t(std::llround(cont * samplesPerTick()));
    restoreBaseMix();
    configureMixer();
    return true;
}

/** Creates, keeps or removes effect instances to match the snapshot; an effect keeps its state (tails) if its type is unchanged. */
void Engine::configureMixer() {
    int count[kOwners]{};
    for (uint32_t i = 0; i < snap->nInserts; ++i) {
        const InsertInfo& in = snap->inserts[i];
        const uint32_t o = in.owner; if (o >= uint32_t(kOwners)) continue;
        const int k = count[o]++; if (k >= kSlots) continue;
        if (!fx[o][k] || fx[o][k]->type != in.type) { fx[o][k] = makeEffect(in.type); if (fx[o][k]) fx[o][k]->prepare(sr); }
        if (fx[o][k]) fx[o][k]->setParams(in.p, snap->bpm);
        fxBypass[o][k] = in.bypass; fxMix[o][k] = in.mix; fxSc[o][k] = in.sidechain < snap->nTracks ? in.sidechain : 0xFFFFFFFFu;
    }
    for (int o = 0; o < kOwners; ++o) {
        fxCount[o] = count[o] < kSlots ? count[o] : kSlots;
        for (int k = fxCount[o]; k < kSlots; ++k) fx[o][k].reset();
        float tail = 0; for (int k = 0; k < fxCount[o]; ++k) if (fx[o][k] && !fxBypass[o][k]) tail = std::fmax(tail, fx[o][k]->tail());
        fxTail[o] = tail;
    }
    for (int r = 0; r < 2; ++r) {
        const ReturnInfo& ri = snap->console.ret[r];
        if (!retFx[r] || retFx[r]->type != ri.type) { retFx[r] = makeEffect(ri.type); if (retFx[r]) retFx[r]->prepare(sr); }
        if (retFx[r]) retFx[r]->setParams(ri.p, snap->bpm);
        retEq[r].set(ri.eqLow, 0, ri.eqHigh);
        const float g = dbToGain(ri.levelDb); const double a = (std::fmax(-1.f, std::fmin(1.f, ri.pan)) + 1.0) * kPi / 4.0;
        retGL[r] = g * float(std::cos(a) * std::sqrt(2.0)); retGR[r] = g * float(std::sin(a) * std::sqrt(2.0));
    }
    for (uint32_t t = 0; t < snap->nTracks; ++t) eq[t].set(snap->tracks[t].eqLow, snap->tracks[t].eqMid, snap->tracks[t].eqHigh, snap->tracks[t].eqMidHz);
    // EDIT SOUND: each synth track plays its own copy of its preset with the knobs applied
    for (uint32_t t = 0; t < snap->nTracks; ++t) {
        const TrackInfo& ti = snap->tracks[t];
        SynthPreset& p = trackPreset[t];
        p = presets.get(int(ti.program));
        p.tune = ti.sTune;
        if (ti.sAttack >= 0) p.aA = ti.sAttack;
        p.aD *= ti.sDecay; p.fD *= ti.sDecay;
        if (ti.sSustain >= 0) p.aS = ti.sSustain;
        if (ti.sRelease >= 0) p.aR = ti.sRelease;
        if (ti.sGlide >= 0) { p.glide = ti.sGlide; if (ti.sGlide > 0.001f) p.mono = true; }   // glide slides note to note
    }
    const ConsoleInfo& c = snap->console;
    for (int b = 0; b < kMaxUserBuses; ++b) {
        const float g = dbToGain(c.bus[b].db); const double a = (std::fmax(-1.f, std::fmin(1.f, c.bus[b].pan)) + 1.0) * kPi / 4.0;
        userGL[b] = g * float(std::cos(a) * std::sqrt(2.0)); userGR[b] = g * float(std::sin(a) * std::sqrt(2.0));
    }
    monoBass = c.monoBass;
    masterEq.set(c.masterLow, 0, c.masterHigh);
    masterG = dbToGain(c.masterDb); drumsG = dbToGain(c.drumsDb); widthK = std::fmax(0.f, std::fmin(2.f, c.width));
    balL = c.balance > 0 ? 1.f - c.balance : 1.f; balR = c.balance < 0 ? 1.f + c.balance : 1.f;
    const FinishInfo& fi = c.finish;
    finish.set({ fi.flags, fi.toneLow, fi.toneHigh, fi.glue, fi.warmth, fi.width, fi.gainDb, fi.ceilingDb });
}

void Engine::runInserts(uint32_t owner, float* l, float* r, int n) {
    for (int k = 0; k < fxCount[owner]; ++k) {
        Effect* e = fx[owner][k].get();
        if (!e || fxBypass[owner][k]) continue;
        const uint32_t src = fxSc[owner][k];
        const float mix = fxMix[owner][k];
        if (mix < 0.999f) { std::memcpy(dryL, l, sizeof(float) * n); std::memcpy(dryR, r, sizeof(float) * n); }
        e->process(l, r, n, src < snap->nTracks ? scLevel[src] : nullptr);
        if (mix < 0.999f)
            for (int i = 0; i < n; ++i) { l[i] = dryL[i] + (l[i] - dryL[i]) * mix; r[i] = dryR[i] + (r[i] - dryR[i]) * mix; }
    }
}

void Engine::setTrackFilters(uint32_t t, float wantHp, float wantLp) {
    if (std::fabs(wantHp - hpHz[t]) > 0.5f) { for (auto& b : hp[t]) { if (wantHp > 0) b.set(sr, wantHp, 0.7071, true); else b.identity(); } hpHz[t] = wantHp; }
    if (std::fabs(wantLp - lpHz[t]) > 0.5f) { for (auto& b : lp[t]) { if (wantLp > 0) b.set(sr, wantLp, 0.7071, false); else b.identity(); } lpHz[t] = wantLp; }
}

void Engine::applyTrackMix(uint32_t t, float gainLin, float pan) {
    const float g = (snap->tracks[t].flags & kAudible) ? gainLin : 0.f;
    const double a = (std::fmax(-1.f, std::fmin(1.f, pan)) + 1.0) * kPi / 4.0;   // constant-power pan
    gainL[t] = g * float(std::cos(a) * std::sqrt(2.0));
    gainR[t] = g * float(std::sin(a) * std::sqrt(2.0));
}

/** The mix as the song sets it (no automation). */
void Engine::restoreBaseMix() {
    for (uint32_t t = 0; t < snap->nTracks; ++t) {
        const TrackInfo& ti = snap->tracks[t];
        setTrackFilters(t, (ti.flags & kLowCutOn) ? ti.lowCutHz : 0.f, (ti.flags & kHighCutOn) ? ti.highCutHz : 0.f);
        applyTrackMix(t, ti.gain, ti.pan);
        sendNow[t][0] = ti.sendA; sendNow[t][1] = ti.sendB;
    }
    masterG = dbToGain(snap->console.masterDb);
    automated = false;
}

/** Automation lanes: values at the playhead, held before the first and after the last point. */
void Engine::applyAutomation() {
    const double pos = posAt(contTickAt(now));
    for (uint32_t li = 0; li < snap->nLanes; ++li) {
        const AutoLane& l = snap->lanes[li];
        if (!l.count) continue;
        const AutoPoint* pts = snap->points + l.first;
        float v = pts[0].value;
        if (pos >= pts[l.count - 1].tick) v = pts[l.count - 1].value;
        else for (uint32_t k = 1; k < l.count; ++k) if (pos < pts[k].tick) {
            const AutoPoint& a = pts[k - 1]; const AutoPoint& b = pts[k];
            const double t = b.tick > a.tick ? (pos - a.tick) / double(b.tick - a.tick) : 1.0;
            v = float(a.value + (b.value - a.value) * std::fmax(0.0, t));
            break;
        }
        const TrackInfo& ti = snap->tracks[l.track];
        switch (l.param) {
        case 0: applyTrackMix(l.track, dbToGain(v), ti.pan); break;
        case 1: applyTrackMix(l.track, ti.gain, v); break;
        case 2: setTrackFilters(l.track, v, (ti.flags & kHighCutOn) ? ti.highCutHz : 0.f); break;
        case 3: setTrackFilters(l.track, (ti.flags & kLowCutOn) ? ti.lowCutHz : 0.f, v); break;
        case 4: sendNow[l.track][0] = v; break;
        case 5: sendNow[l.track][1] = v; break;
        case 6: masterG = dbToGain(v); break;   // master fader (track word unused)
        }
    }
    automated = true;
}

void Engine::startAudioClip(const Pending& p) {
    if (p.pitch >= snap->nAudio) return;
    const AudioClipInfo& c = snap->audio[p.pitch];
    if (c.sample >= uint32_t(kMaxSamples) || !bank.samples[c.sample].data) return;
    Voice* slot = nullptr;
    for (auto& v : voices) if (!v.active) { slot = &v; break; }
    if (!slot) return;   // never steal a playing clip
    const SampleBuf& b = bank.samples[c.sample];
    const double spt = samplesPerTick(), into = p.offsetTicks * spt;
    *slot = Voice{};
    slot->active = true; slot->kind = kAudio; slot->track = c.track; slot->startOrder = ++voiceOrder;
    AudioClipVoice& a = slot->clip;
    a.buf = &b; a.gain = c.gain;
    a.clipStart = p.sample - int64_t(std::llround(into));
    a.clipEnd = a.clipStart + int64_t(std::llround(c.lengthTicks * spt));
    a.fadeIn = int64_t(c.fadeIn * spt); a.fadeOut = int64_t(c.fadeOut * spt);
    a.step = c.reverse ? -c.rate : c.rate;
    const double from = c.srcOffset + into * c.rate;
    a.pos = c.reverse ? double(b.frames) - 2.0 - from : from;
}

void Engine::play(PlayMode m, uint32_t blockIndex, double startTick, bool countIn) {
    stop();
    mode = m; block = blockIndex; startPos = startTick < 0 ? 0 : std::floor(startTick);
    const int64_t lead = countIn ? int64_t(std::llround(bar() * samplesPerTick())) : 0;
    countInStart = now;
    startSample = now + lead;
    scanned = countIn ? -bar() : 0.0;
    playing = true; jump = true;
    loud.reset();
    bank.resetRoundRobin();   // so every playback (and BOUNCE) picks the same round robins
}

void Engine::stop() {
    playing = false; nPending = 0;
    if (automated) restoreBaseMix();
    for (auto& v : voices) if (v.active && v.kind == kAudio) v.active = false;
    for (auto& v : voices) if (v.active) { v.gate = false; v.offAt = -1; if (v.kind == kSampler) v.sv.release(); if (v.kind == kSynth) v.syn.release(); }
}

double Engine::posAt(double c) const {
    if (mode == PlayMode::Block) {
        const double lb = snap->nBlocks ? double(snap->blockTicks(snap->blocks[block < snap->nBlocks ? block : 0])) : 3840.0;
        return std::fmod(startPos + c, lb);
    }
    double x = startPos + c;
    if (loopOn && loopB > loopA && startPos < loopB && x >= loopB) x = loopA + std::fmod(x - loopB, loopB - loopA);
    return x;
}

double Engine::nextBoundary(double pos) const {
    if (mode == PlayMode::Block) {
        return snap->nBlocks ? double(snap->blockTicks(snap->blocks[block < snap->nBlocks ? block : 0])) : 3840.0;
    }
    if (loopOn && loopB > loopA && pos < loopB) return loopB;
    return 1e18;
}

/** Schedules everything whose nominal time falls in continuous ticks [c0, c1). */
void Engine::scan(double c0, double c1) {
    // Metronome / count-in clicks on every beat (count-in beats are the negative ticks).
    for (double beat = std::ceil(c0 / kPPQ) * kPPQ; beat < c1; beat += kPPQ) {
        const bool counting = beat < 0;
        if (!counting && !metronome) continue;
        const double pos = counting ? beat + bar() : posAt(beat);
        const bool accent = std::fmod(pos, bar()) < 0.5;
        pushPending({ sampleAtContTick(beat), 0, accent ? 1u : 0u, 100, kClick, -1, true });
    }
    double c = c0 < 0 ? 0 : c0;
    while (c < c1) {
        double pos = posAt(c);
        double boundary = nextBoundary(pos);
        if (boundary - pos < 1e-6) {   // exactly at a wrap (allow for rounding): start the next pass
            pos = mode == PlayMode::Block ? 0.0 : loopA;
            boundary = nextBoundary(pos);
            jump = true;
        }
        if (jump && mode == PlayMode::Song) {   // after play or a loop wrap: audio clips already under way start mid-clip
            for (uint32_t i = 0; i < snap->nAudio; ++i) {
                const AudioClipInfo& a = snap->audio[i];
                if (!a.inBlock && pos > a.startTick && pos < double(a.startTick) + a.lengthTicks && (snap->tracks[a.track].flags & kAudible))
                    pushPending({ sampleAtContTick(c), a.track, i, 127, kAudio, -1, false, pos - a.startTick });
            }
        }
        jump = false;
        const double segEnd = std::fmin(c1, c + (boundary - pos));
        emitRange(pos, pos + (segEnd - c), c - pos);
        if (segEnd <= c) break;
        c = segEnd;
    }
}

/** Song/block positions [p0, p1); continuous tick of position p is base + p. */
void Engine::emitRange(double p0, double p1, double base) {
    if (!snap->nBlocks) return;
    if (mode == PlayMode::Block) {
        const uint32_t bi = block < snap->nBlocks ? block : 0;
        emitBlock(snap->blocks[bi], bi, p0, p1, base, p0, p1);
        return;
    }
    for (uint32_t i = 0; i < snap->nAudio; ++i) {
        const AudioClipInfo& a = snap->audio[i];
        if (!a.inBlock && a.startTick >= p0 && a.startTick < p1 && (snap->tracks[a.track].flags & kAudible))
            pushPending({ sampleAtContTick(base + a.startTick), a.track, i, 127, kAudio, -1, false, 0.0 });
    }
    for (uint32_t i = 0; i < snap->nClips; ++i) {
        const ClipInfo& cl = snap->clips[i];
        const double cs = cl.startTick, ce = double(cl.startTick) + cl.lengthTicks;
        const double a = std::fmax(p0, cs), z = std::fmin(p1, ce);
        if (a >= z) continue;
        const BlockInfo& b = snap->blocks[cl.blockIndex];
        const double lb = double(snap->blockTicks(b));
        const double origin = cs - double(cl.offsetTicks);          // song position of the block's tick 0 (first pass)
        // Every pass k of the looping block that overlaps [a, z).
        for (double k = std::floor((a - origin) / lb); origin + k * lb < z; k += 1.0) {
            const double passStart = origin + k * lb;
            emitBlock(b, cl.blockIndex, a - passStart, z - passStart, base + passStart, a, z);
        }
    }
}

/** Events of block b with local tick in [from, to); continuous tick = base + local. */
void Engine::emitBlock(const BlockInfo& b, uint32_t bi, double from, double to, double base, double, double) {
    const EventInfo* ev = snap->events + b.firstEvent;
    for (uint32_t i = 0; i < b.eventCount; ++i) {
        const double t = ev[i].tick;
        if (t < from) continue;
        if (t >= to) break;   // events are sorted by tick
        schedule(ev[i], b, bi, base + t);
    }
}

void Engine::schedule(const EventInfo& e, const BlockInfo& b, uint32_t bi, double cont) {
    const TrackInfo& tr = snap->tracks[e.track];
    if (!(tr.flags & kAudible)) return;
    if (e.audio) {   // FREEZE: the Pattern's render, from its start
        pushPending({ sampleAtContTick(cont), e.track, e.pitch, 127, kAudio, -1, false, 0.0 });
        return;
    }
    const uint32_t seed = hashMix(hashMix(tr.seed, uint32_t(std::llround(cont))), (e.pitch << 8) ^ bi);
    if (e.chance < 100 && hashUnit(hashMix(seed, 0xC4A1)) * 100.0 >= e.chance) return;

    const double stepT = double(kPPQ) / b.stepsPerBeat;
    double tick = cont;
    // Swing: every odd step is delayed by swing% × half a step (native "Timing").
    if ((tr.flags & kSwingOn) && std::fmod(double(e.tick), stepT) == 0.0 && (uint32_t(e.tick / stepT) & 1u))
        tick += (tr.swing / 100.0) * stepT * 0.5;
    double offsetSec = e.nudgeMs / 1000.0;
    int vel = int(e.vel);
    if (tr.flags & kHumanOn) {
        offsetSec += hashSigned(hashMix(seed, 0x71)) * (tr.human / 100.0) * 0.020;
        vel += int(std::lround(hashSigned(hashMix(seed, 0x7E)) * (tr.human / 100.0) * 0.15 * 127.0));
    }
    vel = vel < 1 ? 1 : vel > 127 ? 127 : vel;
    const uint32_t pitch = e.isStep ? tr.stepNote : e.pitch;
    const int64_t at = sampleAtContTick(tick) + int64_t(std::llround(offsetSec * sr));
    const int n = int(e.ratchet ? e.ratchet : 1);
    const double durT = e.isStep ? stepT : double(e.durTicks);
    for (int r = 0; r < n; ++r) {
        const int64_t s = at + int64_t(std::llround(r * (durT / n) * samplesPerTick()));
        const bool gated = tr.kind == kSampler ? (tr.program < kMaxInstruments && !bank.inst[tr.program].oneShot)
                         : tr.kind == kSynth ? true : tr.kind == kDrumSynth ? false : kindIsGated(tr.kind);
        const int64_t off = gated ? s + int64_t(std::llround((durT / n) * samplesPerTick() * 0.95)) : -1;
        pushPending({ s, e.track, pitch, uint32_t(vel), tr.kind, off, false });
    }
}

void Engine::repeatStart(int slot, uint32_t track, float vel01, double rateTicks, uint32_t steps, bool chord, float gate) {
    if (slot < 0 || slot >= kRepeatSlots || track >= snap->nTracks || !(rateTicks >= 30.0) || !steps) return;
    RepeatSlot& r = rep[slot];
    const uint32_t v = uint32_t(std::lround(vel01 * 127));
    if (r.on && r.track == track && r.rate == rateTicks) {   // the same ARP with other notes held: keep its timing
        r.n = steps < uint32_t(kRepeatSteps) ? steps : uint32_t(kRepeatSteps); r.chord = chord;
        r.vel = v < 1 ? 1 : v > 127 ? 127 : v;
        return;
    }
    r.on = true; r.track = track; r.vel = v < 1 ? 1 : v > 127 ? 127 : v; r.rate = rateTicks; r.step = 0;
    r.n = steps < uint32_t(kRepeatSteps) ? steps : uint32_t(kRepeatSteps); r.chord = chord;
    r.gate = gate > 0.05f && gate <= 1.f ? gate : 0.5f;
    fireRepeat(r, now);   // the first hit sounds at once
    r.locked = playing && contTickAt(now) >= 0;
    if (r.locked) { r.nextTick = (std::floor(contTickAt(now) / r.rate) + 1) * r.rate; r.next = sampleAtContTick(r.nextTick); }
    else r.next = now + std::max<int64_t>(1, std::llround(r.rate * samplesPerTick()));
}
void Engine::fireRepeat(RepeatSlot& r, int64_t sample) {
    if (r.track >= snap->nTracks) { r.on = false; return; }
    const int64_t off = sample + std::max<int64_t>(1, std::llround(r.rate * samplesPerTick() * r.gate));
    const double c = playing ? contTickAt(sample) : -1.0;
    const float tick = c >= 0 ? float(posAt(c)) : -1.f;
    const uint32_t first = r.chord ? 0 : r.step % r.n, count = r.chord ? r.n : 1;
    for (uint32_t k = 0; k < count; ++k) {
        const uint32_t pitch = r.pitch[first + k];
        pushPending({ sample, r.track, pitch, r.vel, snap->tracks[r.track].kind, off, false });
        const int at = kStLive + 1 + int(liveCount % kStLiveRing) * 3;
        st[at] = float(r.track); st[at + 1] = float(pitch); st[at + 2] = tick;
        ++liveCount;
    }
    if (!r.chord) ++r.step;
    st[kStLive] = float(liveCount);
}
void Engine::runRepeats(int len) {
    const int64_t end = now + len;
    for (auto& r : rep) {
        if (!r.on) continue;
        const bool locked = playing && contTickAt(now) >= 0;
        if (locked != r.locked) {   // the transport started or stopped: lock to the beat, or run free
            r.locked = locked;
            if (locked) { r.nextTick = (std::floor(contTickAt(now) / r.rate) + 1) * r.rate; r.next = sampleAtContTick(r.nextTick); }
            else r.next = now + std::max<int64_t>(1, std::llround(r.rate * samplesPerTick()));
        }
        while (r.on && r.next < end) {
            fireRepeat(r, r.next > now ? r.next : now);
            if (r.locked) { r.nextTick += r.rate; r.next = sampleAtContTick(r.nextTick); }
            else r.next += std::max<int64_t>(1, std::llround(r.rate * samplesPerTick()));
        }
    }
}
void Engine::pushPending(const Pending& p) {
    if (nPending >= kMaxPending) return;   // overload: drop rather than allocate
    int i = nPending++;
    while (i > 0 && pending[i - 1].sample > p.sample) { pending[i] = pending[i - 1]; --i; }   // keep sorted
    pending[i] = p;
}

void Engine::noteOn(uint32_t track, uint32_t pitch, float vel01) {
    if (track >= snap->nTracks) return;
    const uint32_t v = uint32_t(std::lround(vel01 * 127)); 
    trigger({ now, track, pitch, v < 1 ? 1 : v > 127 ? 127 : v, snap->tracks[track].kind, -1, false });
}

void Engine::noteOff(uint32_t track, uint32_t pitch) {
    for (auto& v : voices) if (v.active && v.track == track && v.pitch == pitch) { v.gate = false; if (v.kind == kSampler) v.sv.release(); if (v.kind == kSynth) v.syn.release(); }
}

void Engine::trigger(const Pending& p) {
    if (p.click) {
        for (auto& v : voices) if (!v.active) {
            v = Voice{}; v.active = true; v.kind = kClick; v.track = 0; v.targetFreq = p.pitch ? 1760.0 : 1320.0; v.vel = 0.5f; v.startOrder = ++voiceOrder;
            v.pitch = 0xFFFF; return;
        }
        return;
    }
    if (p.kind == kAudio) { startAudioClip(p); return; }
    log.add(p.sample, p.track, p.pitch, p.vel);
    auto cut = [&](Voice& v) {
        if (v.kind == kSampler) v.sv.choke(sr);
        else if (v.kind == kSynth) v.syn.cut();
        else if (v.kind == kDrumSynth) v.drum.cut();
        else v.gate = false;
    };
    // CUT ITSELF: the new note stops what this track is still sounding (808s, subs, basses by default)
    if (p.track < snap->nTracks && (snap->tracks[p.track].flags & kCutItself))
        for (auto& v : voices) {
            if (!v.active || v.track != p.track || v.kind == kClick || v.kind == kAudio) continue;
            if (v.kind == kSynth && trackPreset[p.track].mono) continue;   // mono presets glide instead
            cut(v);
        }
    // Hi-hat choke, as on a real kit: a closed or pedal hat on any drum track cuts every open hat still ringing,
    // whichever track, kit or sound plays it (John 2026-12-13).
    auto drumTrack = [&](uint32_t t) { return t < snap->nTracks && !(snap->tracks[t].flags & kPitched); };
    if ((p.pitch == 42 || p.pitch == 44) && drumTrack(p.track))
        for (auto& v : voices)
            if (v.active && v.pitch == 46 && v.kind != kClick && v.kind != kAudio && drumTrack(v.track)) cut(v);
    if (p.kind == kSampler) {
        const uint32_t instId = p.track < snap->nTracks ? snap->tracks[p.track].program : 0;
        const int zi = bank.pick(instId, p.pitch, p.vel);
        if (zi < 0) return;
        const SZone& z = bank.zones[zi];
        if (z.sample >= uint32_t(kMaxSamples) || !bank.samples[z.sample].data) return;
        // Choke: e.g. a closed hi-hat silences the open hi-hat still ringing on this track.
        if (z.group >= 0)
            for (auto& v : voices) if (v.active && v.kind == kSampler && v.track == p.track && v.sv.zone && v.sv.zone->offBy == z.group) v.sv.choke(sr);
        Voice* slot = nullptr;
        for (auto& v : voices) if (!v.active) { slot = &v; break; }
        if (!slot) { slot = &voices[0]; for (auto& v : voices) if (v.startOrder < slot->startOrder) slot = &v; }
        *slot = Voice{};
        slot->active = true; slot->kind = kSampler; slot->track = p.track; slot->pitch = p.pitch; slot->gate = true;
        slot->offAt = p.offSample; slot->startOrder = ++voiceOrder;
        slot->sv.start(z, bank.samples[z.sample], bank.inst[instId], p.pitch, p.vel, sr);
        if (p.track < snap->nTracks) {
            const TrackInfo& ti = snap->tracks[p.track];
            slot->sv.edit(ti.sTune, ti.sAttack, ti.sDecay, ti.sSustain, ti.sRelease, sr);
        }
        return;
    }
    if (p.kind == kSynth || p.kind == kDrumSynth) {
        const SynthPreset& pr = p.track < snap->nTracks ? trackPreset[p.track] : presets.get(1);
        if (p.kind == kSynth && pr.mono)   // mono presets glide from the note already sounding
            for (auto& v : voices) if (v.active && v.kind == kSynth && v.track == p.track && v.syn.amp.stage < 3) {
                v.syn.start(pr, p.pitch, p.vel / 127.f, sr, v.syn.line, voiceOrder * 2654435761u, true);
                v.pitch = p.pitch; v.offAt = p.offSample; v.gate = true; return;
            }
        Voice* slot = nullptr; int si = 0;
        for (int k = 0; k < kMaxVoices; ++k) if (!voices[k].active) { slot = &voices[k]; si = k; break; }
        if (!slot) { si = 0; for (int k = 0; k < kMaxVoices; ++k) if (voices[k].startOrder < voices[si].startOrder) si = k; slot = &voices[si]; }
        slot->active = true; slot->kind = p.kind; slot->track = p.track; slot->pitch = p.pitch; slot->gate = true;
        slot->offAt = p.offSample; slot->startOrder = ++voiceOrder;
        if (p.kind == kSynth) slot->syn.start(pr, p.pitch, p.vel / 127.f, sr, pluckBuf[si], voiceOrder * 2654435761u, false);
        else {
            slot->drum.start(p.pitch, p.vel / 127.f, sr, voiceOrder * 2654435761u);
            if (p.track < snap->nTracks) slot->drum.edit(snap->tracks[p.track].sTune, snap->tracks[p.track].sDecay);
        }
        return;
    }
    const double f = 440.0 * std::pow(2.0, (int(p.pitch) - 69) / 12.0);
    if (p.kind == kSub) {   // HALO SUBS test voice: mono with glide
        for (auto& v : voices) if (v.active && v.track == p.track && v.kind == kSub && v.gate) {
            v.targetFreq = f; v.pitch = p.pitch; v.vel = p.vel / 127.f; v.age = 0; v.offAt = p.offSample; return;
        }
    }
    Voice* slot = nullptr;
    for (auto& v : voices) if (!v.active) { slot = &v; break; }
    if (!slot) {   // steal the oldest
        slot = &voices[0];
        for (auto& v : voices) if (v.startOrder < slot->startOrder) slot = &v;
    }
    *slot = Voice{};
    slot->active = true; slot->kind = p.kind; slot->track = p.track; slot->pitch = p.pitch; slot->vel = p.vel / 127.f;
    slot->freq = slot->targetFreq = f; slot->gate = true; slot->offAt = p.offSample; slot->startOrder = ++voiceOrder;
    slot->noise = hash32(voiceOrder * 7919u + p.pitch) | 1u;
}

void Engine::renderChunk(int64_t s0, int n, float* L, float* R) {
    for (uint32_t t = 0; t < snap->nTracks; ++t) if (trackActive[t]) { std::memset(trackBuf[t][0], 0, sizeof(float) * n); std::memset(trackBuf[t][1], 0, sizeof(float) * n); }
    std::memset(clickBuf, 0, sizeof(float) * n);
    for (auto& v : voices) {
        if (!v.active) continue;
        if (v.kind == kClick) { v.active = v.render(clickBuf, n, sr, s0); continue; }
        if (v.track >= snap->nTracks) { v.active = false; continue; }
        float* bl = trackBuf[v.track][0]; float* br = trackBuf[v.track][1];
        if (!trackActive[v.track]) { std::memset(bl, 0, sizeof(float) * kChunk); std::memset(br, 0, sizeof(float) * kChunk); trackActive[v.track] = true; }
        if (v.kind == kSampler || v.kind == kSynth) {
            // Note-off lands on its exact sample: render up to it, start the release, render the rest.
            auto rend = [&](float* a, float* b, int m) { return v.kind == kSampler ? v.sv.render(a, b, m) : v.syn.render(a, b, m); };
            int split = (v.offAt >= s0 && v.offAt < s0 + n) ? int(v.offAt - s0) : -1;
            if (split >= 0) {
                bool alive = split == 0 || rend(bl, br, split);
                if (v.kind == kSampler) v.sv.release(); else v.syn.release();
                v.offAt = -1;
                v.active = alive && rend(bl + split, br + split, n - split);
            } else v.active = rend(bl, br, n);
        } else if (v.kind == kDrumSynth) {
            v.active = v.drum.render(bl, br, n);
        } else if (v.kind == kAudio) {
            v.active = v.clip.render(bl, br, n, s0);
        } else {
            float mono[kChunk]; std::memset(mono, 0, sizeof(float) * n);
            v.active = v.render(mono, n, sr, s0);
            for (int i = 0; i < n; ++i) { bl[i] += mono[i]; br[i] += mono[i]; }
        }
    }
    // ---- mixer: strips → drums bus / sends → returns → master ----
    float* dL = busBuf[0][0]; float* dR = busBuf[0][1];
    for (int b = 0; b < 3; ++b) { std::memset(busBuf[b][0], 0, sizeof(float) * n); std::memset(busBuf[b][1], 0, sizeof(float) * n); }
    bool userUsed[kMaxUserBuses]{};
    for (int i = 0; i < n; ++i) { L[i] = 0; R[i] = 0; }
    const int64_t end = s0 + n;
    // Sidechain keys: each track's raw level before any processing.
    for (uint32_t t = 0; t < snap->nTracks; ++t) {
        if (!trackActive[t]) { std::memset(scLevel[t], 0, sizeof(float) * n); continue; }
        for (int i = 0; i < n; ++i) scLevel[t][i] = std::fmax(std::fabs(trackBuf[t][0][i]), std::fabs(trackBuf[t][1][i]));
    }
    bool drumsUsed = false;
    for (uint32_t t = 0; t < snap->nTracks; ++t) {
        const bool ringing = tailUntil[t] > s0;   // effect tails keep a track alive after its voices end
        if (!trackActive[t] && !ringing) { for (int i = 0; i < n; ++i) trackMeter[t].push(0.f); continue; }
        float* bl = trackBuf[t][0]; float* br = trackBuf[t][1];
        if (!trackActive[t]) { std::memset(bl, 0, sizeof(float) * n); std::memset(br, 0, sizeof(float) * n); }
        float raw = 0;
        for (int i = 0; i < n; ++i) { raw += std::fabs(bl[i]) + std::fabs(br[i]); bl[i] = lp[t][0].process(hp[t][0].process(bl[i])); br[i] = lp[t][1].process(hp[t][1].process(br[i])); }
        eq[t].process(bl, br, n);
        runInserts(t, bl, br, n);
        const TrackInfo& ti = snap->tracks[t];
        const bool toDrums = ti.route == 1;
        const uint32_t ub = ti.route >= 2 ? ti.route - 2 : uint32_t(kMaxUserBuses);
        if (ub < uint32_t(kMaxUserBuses) && !userUsed[ub]) { std::memset(userBuf[ub][0], 0, sizeof(float) * n); std::memset(userBuf[ub][1], 0, sizeof(float) * n); }
        float* oL = toDrums ? dL : ub < uint32_t(kMaxUserBuses) ? userBuf[ub][0] : L;
        float* oR = toDrums ? dR : ub < uint32_t(kMaxUserBuses) ? userBuf[ub][1] : R;
        drumsUsed |= toDrums;
        if (ub < uint32_t(kMaxUserBuses)) userUsed[ub] = true;
        const float sa = sendNow[t][0], sb = sendNow[t][1];
        for (int i = 0; i < n; ++i) {
            const float l = bl[i] * gainL[t], r = br[i] * gainR[t];
            oL[i] += l; oR[i] += r;
            if (sa > 0) { busBuf[1][0][i] += l * sa; busBuf[1][1][i] += r * sa; }
            if (sb > 0) { busBuf[2][0][i] += l * sb; busBuf[2][1][i] += r * sb; }
            trackMeter[t].push(std::fabs(l) > std::fabs(r) ? l : r);
        }
        if (raw > 1e-7f) tailUntil[t] = end + int64_t((fxTail[t] + 0.05f) * sr);
        // A track goes idle once its voices have ended.
        if (trackActive[t] && raw < 1e-7f) {
            bool voicesLeft = false;
            for (auto& v : voices) if (v.active && v.track == t && v.kind != kClick) { voicesLeft = true; break; }
            if (!voicesLeft) trackActive[t] = false;
        }
    }
    // Drums bus
    if (drumsUsed || tailUntil[kOwnerDrums] > s0) {
        float raw = 0; for (int i = 0; i < n; ++i) raw += std::fabs(dL[i]) + std::fabs(dR[i]);
        runInserts(kOwnerDrums, dL, dR, n);
        for (int i = 0; i < n; ++i) { dL[i] *= drumsG; dR[i] *= drumsG; L[i] += dL[i]; R[i] += dR[i]; busMeter[0].push(std::fmax(std::fabs(dL[i]), std::fabs(dR[i]))); }
        if (raw > 1e-7f) tailUntil[kOwnerDrums] = end + int64_t((fxTail[kOwnerDrums] + 0.05f) * sr);
    } else for (int i = 0; i < n; ++i) busMeter[0].push(0.f);
    // User buses (mixed with the drums bus, before the returns, as on Windows)
    for (uint32_t b = 0; b < uint32_t(kMaxUserBuses); ++b) {
        const uint32_t owner = kOwnerBus0 + b;
        const bool ringing = b < snap->console.nBuses && tailUntil[owner] > s0;
        if (!userUsed[b] && !ringing) { for (int i = 0; i < n; ++i) busMeter[3 + b].push(0.f); continue; }
        float* bl = userBuf[b][0]; float* br = userBuf[b][1];
        if (!userUsed[b]) { std::memset(bl, 0, sizeof(float) * n); std::memset(br, 0, sizeof(float) * n); }
        float raw = 0; for (int i = 0; i < n; ++i) raw += std::fabs(bl[i]) + std::fabs(br[i]);
        runInserts(owner, bl, br, n);
        for (int i = 0; i < n; ++i) {
            const float l = bl[i] * userGL[b], r = br[i] * userGR[b];
            L[i] += l; R[i] += r; busMeter[3 + b].push(std::fmax(std::fabs(l), std::fabs(r)));
        }
        if (raw > 1e-7f) tailUntil[owner] = end + int64_t((fxTail[owner] + 0.05f) * sr);
    }
    // Returns A and B (their effect runs fully wet)
    for (int r = 0; r < 2; ++r) {
        float* xl = busBuf[1 + r][0]; float* xr = busBuf[1 + r][1];
        if (retFx[r] && !snapBypassAll()) retFx[r]->process(xl, xr, n, nullptr);
        retEq[r].process(xl, xr, n);
        for (int i = 0; i < n; ++i) { const float l = xl[i] * retGL[r], rr = xr[i] * retGR[r]; L[i] += l; R[i] += rr; busMeter[1 + r].push(std::fmax(std::fabs(l), std::fabs(rr))); }
    }
    // Click (metronome) bypasses the mix
    for (int i = 0; i < n; ++i) { L[i] += clickBuf[i]; R[i] += clickBuf[i]; }
    // Master: tone, width, balance, inserts, fader
    masterEq.process(L, R, n);
    for (int i = 0; i < n; ++i) {
        const float m = 0.5f * (L[i] + R[i]), sd = 0.5f * (L[i] - R[i]) * widthK;
        L[i] = (m + sd) * balL; R[i] = (m - sd) * balR;
    }
    runInserts(kOwnerMaster, L, R, n);
    for (int i = 0; i < n; ++i) { L[i] *= masterG; R[i] *= masterG; }
    if (monoBass)
        for (int i = 0; i < n; ++i) {
            const float m = 0.5f * (L[i] + R[i]), sd = sideHp.process(0.5f * (L[i] - R[i]));
            L[i] = m + sd; R[i] = m - sd;
        }
    if (!(monitor & 4)) finish.process(L, R, n);   // FINISH mastering chain (W09); MIX ONLY skips it while listening
    // Safety limiter at −1 dBFS (instant attack, 100 ms release). W09's FINISH chain replaces it.
    const float ceiling = 0.891f;
    for (int i = 0; i < n; ++i) {
        const float a = std::fmax(std::fabs(L[i]), std::fabs(R[i]));
        const float want = a > ceiling ? ceiling / a : 1.f;
        limGain = want < limGain ? want : 1.f - (1.f - limGain) * limRelease;
        L[i] *= limGain; R[i] *= limGain;
    }
    for (int i = 0; i < n; ++i) {
        masterMeterL.push(L[i]); masterMeterR.push(R[i]);
        tp.push(0, L[i]); tp.push(1, R[i]);
        loud.push(L[i], R[i]);
    }
    // FINISH listening checks, after the meters (they keep measuring the real mix): mono, then a small speaker's band
    if (monitor & 3)
        for (int i = 0; i < n; ++i) {
            float m = 0.5f * (L[i] + R[i]);
            if (monitor & 2) m = spkLp.process(spkHp.process(m)) * 1.4f;
            L[i] = R[i] = m;
        }
}

void Engine::process(float* L, float* R, int n) {
    if (n > kMaxBlockFrames) n = kMaxBlockFrames;
    int done = 0;
    while (done < n) {
        const int len = (n - done) < kChunk ? (n - done) : kChunk;
        if (playing) {
            // Whole ticks only: events sit on whole ticks, so integer windows make every wrap exact.
            const double target = std::floor(contTickAt(now + len + int64_t(kLookaheadSec * sr)));
            if (target > scanned) { scan(scanned, target); scanned = target; }
            const double c = contTickAt(now);
            if (mode == PlayMode::Song && snap->nLanes && c >= 0) applyAutomation();
            if (mode == PlayMode::Song && !loopOn && c >= 0) {
                const double end = double(snap->songEndTicks());
                if (end <= 0 || posAt(c) >= end) stop();
            }
        }
        runRepeats(len);
        // Render in sub-chunks split exactly at each pending trigger (sample-accurate).
        int pos = 0;
        while (pos < len) {
            while (nPending && pending[0].sample <= now + pos) {   // due now (or late): start it here
                trigger(pending[0]);
                std::memmove(pending, pending + 1, sizeof(Pending) * --nPending);
            }
            int64_t next = now + len;
            if (nPending && pending[0].sample < next) next = pending[0].sample;
            const int sub = int(next - (now + pos));
            renderChunk(now + pos, sub, L + done + pos, R + done + pos);
            pos += sub;
        }
        now += len; done += len;
    }
    publish();
}

void Engine::publish() {
    st[kStPlaying] = playing ? 1.f : 0.f;
    st[kStMode] = float(uint32_t(mode));
    st[kStBlockIndex] = float(block);
    const double c = playing ? contTickAt(now) : 0.0;
    const double pos = playing && c >= 0 ? posAt(c) : startPos;
    st[kStSongTick] = float(pos);
    const double barT = bar();
    st[kStBar] = float(std::floor(pos / barT) + 1);
    st[kStBeat] = float(std::floor(std::fmod(pos, barT) / kPPQ) + 1);
    st[kStStep] = float(std::floor(std::fmod(pos, double(kPPQ)) / (kPPQ / 4)) + 1);
    st[kStCountIn] = playing && c < 0 ? float(std::ceil(-c / kPPQ)) : 0.f;   // 4-3-2-1
    st[kStMasterPeakL] = masterMeterL.peak; st[kStMasterPeakR] = masterMeterR.peak;
    st[kStMasterRms] = 0.5f * (masterMeterL.rms() + masterMeterR.rms());
    st[kStTruePeak] = tp.peak > 1e-6f ? 20.f * std::log10(tp.peak) : -120.f;
    st[kStLufsM] = float(loud.momentaryLufs()); st[kStLufsS] = float(loud.shortTermLufs()); st[kStLufsI] = float(loud.integratedCached());
    for (int b = 0; b < 3 + kMaxUserBuses; ++b) st[kStBuses + b] = busMeter[b].peak;
    for (uint32_t t = 0; t < kMaxTracks; ++t) {
        st[kStTracks + t * 2] = t < snap->nTracks ? trackMeter[t].peak : 0.f;
        st[kStTracks + t * 2 + 1] = t < snap->nTracks ? trackMeter[t].rms() : 0.f;
    }
}

} // namespace padlab
