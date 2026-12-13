/** FL Studio's FLEX plugin and its "General Midi Library" presets: PADLAB writes them on export and reads them on import. */

/** FL Studio's FLEX "General Midi Library" preset for each GM program 1–128 (its own spellings: "Glockenspeil"). */
// prettier-ignore
export const GM_FLEX = [
  'Acoustic Piano', 'Piano Bright', 'Electric Grand Piano', 'Honky Tonk Piano', 'Electric Piano 1', 'Electric Piano 2',
  'Harpsichord', 'Clavi', 'Celeste', 'Glockenspeil', 'Music Box', 'Vibraphone', 'Marimba', 'Xylophone', 'Tubular Bells',
  'Dulcimer', 'Organ 1', 'Organ 2', 'Organ 3', 'Church Org.1', 'Reed Organ', 'Accordion 1', 'Harmonica', 'Bandoneon',
  'Nylon Guitar', 'Steel Guitar', 'Jazz Guitar', 'Electric Guitar Clean', 'Electric Muted Guitar', 'Overdriven Guitar',
  'Distortion Guitar', 'Guitar Harmonics', 'Acoustic Bass 1', 'Electric Finger Bass', 'Electric Pick Bass',
  'Fretless Bass', 'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2', 'Violin', 'Viola', 'Cello',
  'Contrabass', 'Tremolo Strings', 'Pizzcato Strings', 'Harp', 'Timpani', 'Strings 1', 'Strings 2', 'Synth Strings 1',
  'Synth Strings 2', 'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit 1', 'Trumpet', 'Trombone', 'Tuba',
  'Muted Trumpet', 'French Horns', 'Brass Section 1', 'Synth Brass 1', 'Synth Brass 2', 'Soprano Sax', 'Alto Sax',
  'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn', 'Bassoon', 'Clarinet 1', 'Piccolo', 'Flute', 'Recorder',
  'Pan Flute', 'Bottle Blow', 'Shakuhachi', 'Whistle', 'Ocarina', 'Square Wave', 'Saw Wave', 'Syn Calliope',
  'Chiffer Lead', 'Charang', 'Solo Vox', '5th Saw Wave', 'Bass _ Lead', 'Fantasia', 'Warm Pad', 'Polysynth',
  'Space Voice', 'Bowed Glass', 'Metal Pad', 'Halo Pad', 'Sweep Pad', 'Ice Rain', 'Soundtrack', 'Crystal', 'Atmosphere',
  'Brightness', 'Goblin', 'Echo Drop', 'Star Theme', 'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bagpipe',
  'Fiddle', 'Shenai', 'Tinke Bell', 'Agogo', 'Steel Drums', 'Woodblock', 'Taiko', 'Tom', 'Synth Drum', 'Rev Cymbal',
  'Guitar Fret Noise', 'Breath NoisE', 'Seashore', 'Bird 1', 'Telephone', 'Helicopter', 'Applause', 'Gunshot',
];

/**
 * The PADLAB sound for a FLEX "General Midi Library" preset: 'kit' for its drum kits, else the GM program (0–127).
 * Its variations ("Electric Pick Bass 2", "Choir Aahs 2") play their GM sound; a preset with no GM twin is undefined.
 */
export function flexSound(preset: string): 'kit' | number | undefined {
  if (/^(Drum .* Kit|SFX Kit)$/.test(preset)) return 'kit';
  const base = preset.replace(/\s*\d+$/, ''); // "Acoustic Bass 3" → "Acoustic Bass" (→ "Acoustic Bass 1")
  for (const name of [preset, base, `${base} 1`]) {
    const i = GM_FLEX.indexOf(name);
    if (i >= 0) return i;
  }
  return FLEX_EXTRA[preset] ?? FLEX_EXTRA[base];
}
/** Variations whose names are not "GM name + number" (from the pack's own list). */
// prettier-ignore
const FLEX_EXTRA: Record<string, number> = {
  'Piano Dark': 0, 'Piano Wide': 0, 'Electric Piano 3': 4, 'Detuned EP 1': 4, 'Detuned EP 2': 5, 'Coupled Hps.': 6,
  'Wide Marimba': 12, Carillon: 14, 'Church Bell': 14, 'Detuned Or.1': 16, 'Detuned Or.2': 17, 'Church Org.2': 19, 'Organ 4': 16,
  'Organ 5': 17, '12-String Guitar': 25, 'Hawaiian Guitar': 25, 'Electric 60s Guitar': 27,
  'Electric Chorus Guitar': 27, 'Electric Doubled Guitar': 27, 'Electric Funk Guitar': 28, 'Feedback Guitar': 29,
  'Distortion Wah': 30, 'Electric Picked Bass': 34, 'Rubber Bass': 38, SynthBass101: 38, 'SynthBass 101': 38,
  'Synth Bass 3': 38, 'Synth Bass 4': 39, Orchestra: 48, 'Orch Horns': 60, Sforzsando: 61, Tutti: 61,
  'Sax 1': 65, 'Sax 2': 66, 'Sax 3': 67, 'Sine Wave': 80, Square: 80, Saw: 81, 'Doctor Solo': 81, 'Harmo Pad': 88,
  'Syn Mallet': 98, 'Sci-Fi': 103, Castanets: 115, Cowbell: 113, '808 Tom': 117, 'Guitar Cut Noise': 120,
  'Burst Noise': 121, Rain: 122, Thunder: 122, Wind: 122, Door: 125, DoorCreaking: 125, Footsteps: 125,
  'Heart Beat': 125, 'Car-Crash': 125, 'Car-Engine': 125, 'Car-Pass': 125, 'Car-Stop': 125, Train: 125,
  Jetplane: 125, Starship: 125, Explosion: 127, Siren: 125,
};
