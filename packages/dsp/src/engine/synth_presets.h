// Synth presets for General MIDI programs the sample library doesn't cover (and Kit 2).
// Programs the library does cover still have a preset here, used only until/unless the library is available.
#pragma once
#include "synth.h"
#include <initializer_list>

namespace padlab {

inline SynthPreset makeGmPreset(int program) {
    SynthPreset p;
    auto va = [&](Wave a, Wave b, float mix, float cutoff, float res, float env, float aA, float aD, float aS, float aR) {
        p.engine = Engine2::VA; p.w1 = a; p.w2 = b; p.mix2 = mix; p.cutoff = cutoff; p.reso = res; p.envAmt = env;
        p.aA = aA; p.aD = aD; p.aS = aS; p.aR = aR; p.fA = 0.003f; p.fD = 0.4f; p.fS = 0.3f; p.fR = aR;
    };
    auto pluck = [&](float damp, float bright, float pick, float body, float dist, float rel) {
        p.engine = Engine2::Pluck; p.pluckDamp = damp; p.pluckBright = bright; p.pickPos = pick; p.body = body; p.dist = dist;
        p.aA = 0.001f; p.aD = 0; p.aS = 1; p.aR = rel; p.gain = 0.55f;
    };
    auto organ = [&](std::initializer_list<float> bars, float perc, float rotary, float click) {
        p.engine = Engine2::Organ; int i = 0; for (float b : bars) p.drawbars[i++] = b; for (; i < 9; ++i) p.drawbars[i] = 0;
        p.perc = perc; p.rotary = rotary; p.click = click; p.lfoRate = 6.5f; p.aA = 0.004f; p.aD = 0; p.aS = 1; p.aR = 0.06f; p.gain = 0.45f;
    };
    const int pr = program < 1 ? 1 : program > 128 ? 128 : program;
    switch (pr) {
    // Piano family (1–4 and 7 come from samples; these are the stand-ins)
    case 1: case 2: case 3: case 4: case 7: case 8: p.engine = Engine2::FMPiano; p.fmIndex = 1.2f; p.tine = 0.3f; p.bell = 0.08f; p.aR = 0.4f; p.gain = 0.45f; break;
    case 5: p.engine = Engine2::FMPiano; p.fmIndex = 1.0f; p.tine = 0.9f; p.bell = 0.18f; p.trem = 0.25f; p.lfoRate = 4.5f; p.aR = 0.35f; p.gain = 0.5f; break;   // Electric Piano 1 (tine)
    case 6: p.engine = Engine2::FMPiano; p.fmIndex = 2.2f; p.fmRatio = 1; p.tine = 1.2f; p.bell = 0.35f; p.aR = 0.3f; p.gain = 0.45f; break;                     // Electric Piano 2 (FM)
    // Chromatic percussion
    case 9: case 10: case 11: case 15: p.engine = Engine2::FMPiano; p.fmIndex = 0.6f; p.fmRatio = 3.5f; p.tine = 0.2f; p.bell = 0.6f; p.aR = 0.8f; p.gain = 0.4f; break;
    case 12: case 13: case 14: case 16: p.engine = Engine2::FMPiano; p.fmIndex = 0.8f; p.fmRatio = 4; p.tine = 0.4f; p.bell = 0.4f; p.aR = 0.3f; p.gain = 0.45f; break;
    // Organs
    case 17: organ({ 8, 8, 8, 0, 0, 0, 0, 0, 0 }, 0.35f, 1, 0.4f); break;            // Drawbar
    case 18: organ({ 8, 8, 8, 8, 0, 0, 0, 0, 0 }, 0.6f, 1, 0.6f); break;            // Percussive
    case 19: organ({ 8, 8, 8, 8, 8, 8, 8, 8, 8 }, 0, 1.4f, 0.5f); p.drive = 0.4f; break; // Rock (full bars)
    case 20: organ({ 6, 0, 8, 8, 4, 6, 0, 4, 6 }, 0, 0, 0); p.aA = 0.05f; p.aR = 0.4f; break;   // Church (samples preferred)
    case 21: organ({ 0, 0, 8, 6, 0, 4, 0, 0, 0 }, 0, 0.3f, 0); p.aA = 0.03f; break; // Reed organ
    case 22: case 23: case 24: va(Wave::Pulse, Wave::Saw, 0.3f, 2500, 0.1f, 0.5f, 0.03f, 0.1f, 0.9f, 0.15f); p.pulseWidth = 0.3f; p.vibrato = 0.08f; p.lfoRate = 5.5f; break; // accordion, harmonica, tango
    // Guitars (modeled)
    case 25: pluck(0.45f, 0.55f, 0.18f, 0.7f, 0, 0.25f); break;   // nylon
    case 26: pluck(0.25f, 0.8f, 0.12f, 0.5f, 0, 0.2f); break;     // steel
    case 27: pluck(0.35f, 0.75f, 0.15f, 0.2f, 0, 0.2f); break;    // jazz
    case 28: pluck(0.3f, 0.85f, 0.1f, 0.15f, 0, 0.18f); break;    // clean electric
    case 29: pluck(0.8f, 0.7f, 0.1f, 0.1f, 0, 0.08f); break;      // muted
    case 30: pluck(0.3f, 0.85f, 0.1f, 0.1f, 0.5f, 0.2f); break;   // overdrive
    case 31: pluck(0.25f, 0.9f, 0.1f, 0.1f, 1.0f, 0.2f); break;   // distortion
    case 32: pluck(0.2f, 0.9f, 0.05f, 0.05f, 0.2f, 0.4f); break;  // harmonics
    // Basses
    case 33: pluck(0.55f, 0.5f, 0.2f, 0.3f, 0, 0.15f); break;     // acoustic bass
    case 34: pluck(0.6f, 0.45f, 0.25f, 0.2f, 0, 0.12f); break;    // finger
    case 35: pluck(0.45f, 0.7f, 0.12f, 0.15f, 0, 0.12f); break;   // pick
    case 36: pluck(0.4f, 0.4f, 0.3f, 0.3f, 0, 0.2f); break;       // fretless
    case 37: case 38: pluck(0.4f, 0.9f, 0.08f, 0.1f, 0.15f, 0.12f); break;   // slap
    case 39: va(Wave::Saw, Wave::Square, 0.5f, 400, 0.45f, 3.0f, 0.002f, 0.3f, 0.6f, 0.1f); p.fD = 0.25f; p.sub = 0.5f; p.mono = true; p.glide = 0.04f; p.drive = 0.3f; break; // Synth Bass 1
    case 40: va(Wave::Square, Wave::Saw, 0.4f, 300, 0.6f, 3.5f, 0.002f, 0.2f, 0.5f, 0.1f); p.fD = 0.18f; p.sub = 0.6f; p.mono = true; p.glide = 0.03f; break;
    // Strings & ensembles (most come from samples; these back them up)
    case 41: case 42: case 43: case 44: case 45: case 49: case 50:
        va(Wave::Saw, Wave::Saw, 0.8f, 3000, 0.05f, 0.5f, 0.12f, 0.3f, 0.9f, 0.4f); p.unison = 5; p.spread = 0.12f; p.ladder = false; p.vibrato = 0.12f; p.lfoRate = 5.2f; break;
    case 46: pluck(0.6f, 0.6f, 0.3f, 0.6f, 0, 0.12f); break;                   // pizzicato
    case 47: pluck(0.15f, 0.6f, 0.3f, 0.6f, 0, 0.8f); break;                   // harp
    case 48: va(Wave::Sine, Wave::Noise, 0.15f, 800, 0.2f, 1.5f, 0.002f, 0.6f, 0, 0.6f); p.pitchEnv = 4; p.pitchDecay = 0.05f; break; // timpani
    case 51: case 52: va(Wave::Saw, Wave::Pulse, 0.6f, 2200, 0.1f, 1.0f, 0.3f, 0.5f, 0.85f, 0.8f); p.unison = 7; p.spread = 0.18f; p.width = 0.9f; break; // synth strings
    case 53: case 54: case 55: va(Wave::Saw, Wave::Triangle, 0.5f, 1400, 0.2f, 0.8f, 0.25f, 0.4f, 0.9f, 0.6f); p.unison = 5; p.vibrato = 0.1f; p.ladder = false; break; // choir / voice
    case 56: va(Wave::Saw, Wave::Saw, 0.9f, 3500, 0.2f, 2.0f, 0.001f, 0.3f, 0, 0.3f); p.unison = 7; p.spread = 0.2f; break;   // orchestra hit
    // Brass
    case 57: case 58: case 59: case 60: case 61: case 62: case 63: case 64:
        va(Wave::Saw, Wave::Saw, 0.6f, 900, 0.15f, 2.2f, 0.04f, 0.3f, 0.85f, 0.25f); p.fA = 0.06f; p.fD = 0.5f; p.fS = 0.5f;
        if (pr >= 63) { p.unison = 5; p.spread = 0.15f; p.width = 0.8f; }   // synth brass
        p.vibrato = 0.08f; p.vibDelay = 0.4f; break;
    // Reeds & pipes (sax/recorder from samples; these back them up)
    case 65: case 66: case 67: case 68: case 69: case 70: case 71: case 72:
        va(Wave::Pulse, Wave::Saw, 0.3f, 1600, 0.25f, 1.2f, 0.03f, 0.2f, 0.85f, 0.15f); p.pulseWidth = pr >= 69 ? 0.2f : 0.35f; p.noise = 0.04f; p.vibrato = 0.1f; p.vibDelay = 0.35f; break;
    case 73: case 74: case 75: case 76: case 77: case 78: case 79: case 80:
        va(Wave::Sine, Wave::Triangle, 0.3f, 3000, 0.1f, 0.3f, 0.06f, 0.2f, 0.9f, 0.2f); p.noise = 0.06f; p.vibrato = 0.12f; p.vibDelay = 0.3f; break;
    // Synth leads
    case 81: va(Wave::Square, Wave::Square, 0.5f, 3500, 0.3f, 1.0f, 0.003f, 0.2f, 0.8f, 0.12f); p.detune2 = 0.12f; p.mono = true; p.glide = 0.03f; break;
    case 82: va(Wave::Saw, Wave::Saw, 0.8f, 3000, 0.35f, 1.5f, 0.003f, 0.3f, 0.75f, 0.15f); p.unison = 3; p.mono = true; p.glide = 0.04f; break;
    case 83: va(Wave::Triangle, Wave::Sine, 0.4f, 5000, 0.1f, 0.2f, 0.02f, 0.2f, 0.9f, 0.15f); p.noise = 0.05f; p.vibrato = 0.15f; break;   // calliope
    case 84: va(Wave::Pulse, Wave::Saw, 0.4f, 4000, 0.2f, 1.0f, 0.002f, 0.15f, 0.4f, 0.1f); p.pulseWidth = 0.15f; break;                      // chiff
    case 85: va(Wave::Saw, Wave::Square, 0.6f, 2500, 0.5f, 2.0f, 0.002f, 0.25f, 0.6f, 0.15f); p.drive = 0.7f; p.mono = true; break;       // charang
    case 86: va(Wave::Saw, Wave::Triangle, 0.5f, 1800, 0.3f, 1.0f, 0.05f, 0.3f, 0.8f, 0.3f); p.vibrato = 0.15f; p.unison = 3; break;     // voice lead
    case 87: va(Wave::Saw, Wave::Saw, 0.7f, 2500, 0.4f, 1.5f, 0.003f, 0.3f, 0.7f, 0.15f); p.oct2 = 1.58f; p.mono = true; break;          // fifths
    case 88: va(Wave::Saw, Wave::Square, 0.6f, 900, 0.55f, 3.0f, 0.003f, 0.25f, 0.5f, 0.12f); p.sub = 0.5f; p.mono = true; p.glide = 0.05f; break; // bass + lead
    // Synth pads
    case 89: va(Wave::Saw, Wave::Sine, 0.5f, 2500, 0.15f, 0.8f, 0.6f, 1.0f, 0.85f, 1.2f); p.unison = 5; p.width = 0.9f; break;              // new age
    case 90: va(Wave::Saw, Wave::Saw, 0.7f, 1300, 0.15f, 0.6f, 0.5f, 1.0f, 0.9f, 1.0f); p.unison = 7; p.spread = 0.15f; p.width = 1.0f; p.lfoFilter = 0.2f; p.lfoRate = 0.3f; break; // warm
    case 91: va(Wave::Saw, Wave::Pulse, 0.6f, 1800, 0.3f, 1.2f, 0.8f, 1.5f, 0.7f, 1.5f); p.unison = 5; p.lfoFilter = 0.5f; p.lfoRate = 0.15f; break; // polysynth
    case 92: va(Wave::Triangle, Wave::Saw, 0.3f, 1500, 0.1f, 0.4f, 0.7f, 1.2f, 0.9f, 1.4f); p.unison = 5; p.vibrato = 0.08f; break;      // choir pad
    case 93: va(Wave::Saw, Wave::Square, 0.5f, 2200, 0.4f, 2.0f, 0.4f, 2.0f, 0.6f, 1.5f); p.unison = 3; p.lfoFilter = 0.8f; p.lfoRate = 0.5f; break; // bowed
    case 94: va(Wave::Pulse, Wave::Saw, 0.6f, 2800, 0.3f, 1.0f, 0.6f, 1.2f, 0.8f, 1.6f); p.unison = 5; p.width = 1.0f; break;           // metallic
    case 95: va(Wave::Saw, Wave::Saw, 0.7f, 1000, 0.25f, 1.6f, 1.2f, 2.5f, 0.8f, 2.0f); p.unison = 7; p.width = 1.0f; p.fA = 1.5f; break; // halo
    case 96: va(Wave::Saw, Wave::Saw, 0.7f, 600, 0.5f, 3.0f, 0.4f, 1.0f, 0.85f, 1.2f); p.unison = 5; p.fA = 1.2f; p.fD = 2.0f; p.fS = 0.2f; break; // sweep
    // Synth FX
    case 97: case 98: case 99: case 100: case 101: case 102: case 103: case 104:
        va(Wave::Saw, Wave::Pulse, 0.6f, 1500 + 300.f * (pr - 97), 0.5f, 2.0f, 0.3f, 1.5f, 0.6f, 1.5f); p.unison = 5; p.lfoFilter = 1.0f; p.lfoRate = 0.2f + 0.1f * (pr - 97);
        p.width = 1.0f; break;
    // Ethnic (kalimba from samples)
    case 105: case 106: case 107: case 108: pluck(0.3f, 0.85f, 0.08f, 0.6f, 0, 0.4f); if (pr == 105) p.dist = 0.1f; break;   // sitar, banjo, shamisen, koto
    case 109: p.engine = Engine2::FMPiano; p.fmIndex = 0.5f; p.fmRatio = 5; p.bell = 0.3f; p.aR = 0.3f; p.gain = 0.45f; break;
    case 110: va(Wave::Pulse, Wave::Saw, 0.5f, 2200, 0.3f, 0.5f, 0.02f, 0.2f, 0.9f, 0.1f); p.pulseWidth = 0.25f; p.vibrato = 0.15f; p.noise = 0.03f; break; // bagpipe
    case 111: va(Wave::Saw, Wave::Saw, 0.5f, 3500, 0.1f, 0.5f, 0.15f, 0.3f, 0.9f, 0.3f); p.vibrato = 0.18f; break;  // fiddle
    case 112: va(Wave::Pulse, Wave::Pulse, 0.5f, 2600, 0.2f, 0.8f, 0.01f, 0.2f, 0.85f, 0.1f); p.pulseWidth = 0.18f; p.vibrato = 0.1f; break;    // shanai
    // Percussive
    case 113: case 114: case 115: case 116: case 117: case 118: case 119: case 120:
        p.engine = Engine2::FMPiano; p.fmIndex = 2.0f; p.fmRatio = 1.4f + 0.3f * (pr - 113); p.tine = 0.2f; p.bell = 0.4f; p.aR = 0.2f; p.gain = 0.45f; break;
    // Sound effects
    default:
        va(Wave::Noise, Wave::Saw, 0.2f, 1200, 0.5f, 2.0f, 0.05f, 0.8f, 0.3f, 0.8f); p.lfoFilter = 1.0f; p.lfoRate = 3.0f; break;
    }
    return p;
}

/** All 128 presets, built once at prepare(). */
struct GmPresetTable {
    SynthPreset p[128];
    void build() { for (int i = 0; i < 128; ++i) p[i] = makeGmPreset(i + 1); }
    const SynthPreset& get(int program) const { return p[(program < 1 ? 1 : program > 128 ? 128 : program) - 1]; }
};

} // namespace padlab
