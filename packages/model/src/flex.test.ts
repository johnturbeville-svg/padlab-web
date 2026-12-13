import { describe, expect, it } from 'vitest';
import { GM_FLEX, flexSound } from './flex';

// the pack's preset list, from FL Studio's "General Midi Library.preset" (FLEX Packs folder)
// prettier-ignore
const GM_LIBRARY =
  '5th Saw Wave|12-String Guitar|808 Tom|Accordion 1|Accordion 2|Acoustic Bass 1|Acoustic Bass 2|Acoustic Bass 3|Acoustic Piano|Agogo|Alto Sax|Applause|Atmosphere|Bagpipe 2|Bagpipe|Bandoneon|Banjo|Baritone Sax|Bass _ Lead|Bassoon|Bird 1|Bird 2|Bottle Blow|Bowed Glass|Brass Section 1|Brass Section 2|Breath NoisE|Brightness 2|Brightness|Burst Noise|Car-Crash|Car-Engine|Carillon|Car-Pass|Car-Stop|Castanets|Celeste 2|Celeste|Cello|Charang|Chiffer Lead|Choir Aahs 2|Choir Aahs|Church Bell|Church Org.1|Church Org.2|Clarinet 1|Clarinet 2|Clavi 2|Clavi|Contrabass|Coupled Hps.|Cowbell|Crystal 2|Crystal|Detuned EP 1|Detuned EP 2|Detuned Or.1|Detuned Or.2|Distortion Guitar|Distortion Wah|Doctor Solo|Door|DoorCreaking|Drum Analog Kit|Drum Brush Kit|Drum Electronic Kit|Drum Jazz Kit|Drum Orchestra Kit|Drum Power Kit|Drum Room Kit|Drum Standard Kit|Dulcimer|Echo Drop|Electric 60s Guitar|Electric Chorus Guitar|Electric Doubled Guitar|Electric Finger Bass|Electric Funk Guitar|Electric Grand Piano|Electric Guitar Clean|Electric Muted Guitar|Electric Piano 1|Electric Piano 2|Electric Piano 3|Electric Pick Bass 2|Electric Pick Bass|Electric Picked Bass|English Horn|Explosion|Fantasia 2|Fantasia|Feedback Guitar|Fiddle|Flute|Footsteps|French Horns|Fretless Bass|Glockenspeil 2|Glockenspeil|Goblin|Guitar Cut Noise|Guitar Fret Noise|Guitar Harmonics|Gunshot|Halo Pad|Harmo Pad|Harmonica|Harp|Harpsichord|Hawaiian Guitar|Heart Beat|Helicopter|Honky Tonk Piano|Ice Rain|Jazz Guitar|Jetplane|Kalimba|Koto|Marimba|Metal Pad|Music Box 2|Music Box|Muted Trumpet 2|Muted Trumpet|Nylon Guitar|Oboe|Ocarina|Orch Horns|Orchestra Hit 1|Orchestra Hit 2|Orchestra Hit 3|Orchestra|Organ 1|Organ 2|Organ 3|Organ 4|Organ 5|Overdriven Guitar|Pan Flute|Piano Bright|Piano Dark|Piano Wide|Piccolo|Pizzcato Strings|Polysynth|Rain|Recorder|Reed Organ|Rev Cymbal|Royal|Rubber Bass|Saw Wave|Saw|Sax 1|Sax 2|Sax 3|Sci-Fi|Seashore|Sforzsando|SFX Kit|Shakuhachi|Shamisen|Shenai|Sine Wave|Siren|Sitar|Slap Bass 1|Slap Bass 2|Solo Vox|Soprano Sax|Soundtrack|Space Voice|Square Wave|Square|Star Theme|Starship|Steel Drums|Steel Guitar|Strings 1|Strings 2|Sweep Pad|Syn Calliope|Syn Mallet|Synth Bass 1|Synth Bass 2|Synth Bass 3|Synth Bass 4|Synth Brass 1|Synth Brass 2|Synth Drum|Synth Strings 1|Synth Strings 2|Synth Voice|SynthBass 101|Taiko|Telephone 2|Telephone|Tenor Sax|Thunder|Timpani|Tinke Bell|Tom|Train|Tremolo Strings|Trombone|Trumpet|Tuba|Tubular Bells|Tutti|Vibraphone|Viola|Violin|Voice Oohs|Warm Pad|Whistle|Wide Marimba|Wind 2|Wind|Woodblock|Xylophone|Xylophone 2';

describe('FLEX General Midi Library', () => {
  const library = GM_LIBRARY.split('|');
  it('every GM program has a preset that exists in the pack', () => {
    expect(GM_FLEX).toHaveLength(128);
    expect(GM_FLEX.filter((n) => !library.includes(n))).toEqual([]);
  });
  it('every preset in the pack reads back as a PADLAB sound', () => {
    // "Royal" has no GM twin anyone documents: the channel's name picks its stand-in instead
    expect(library.filter((n) => flexSound(n) === undefined)).toEqual(['Royal']);
  });
  it('reads drum kits as a kit, GM presets and their variations as their GM sound', () => {
    expect(flexSound('Drum Analog Kit')).toBe('kit');
    expect(flexSound('Drum Standard Kit')).toBe('kit');
    expect(flexSound('Electric Finger Bass')).toBe(33);
    expect(flexSound('Acoustic Bass 3')).toBe(32);
    expect(flexSound('Choir Aahs 2')).toBe(52);
    expect(flexSound('Sine Wave')).toBe(80);
    expect(flexSound('Some Other Pack Preset')).toBeUndefined();
  });
});
