/**
 * Track families (PADLAB for Windows src/model/Families.*, John 2026-11-13/14): tracks are kept grouped by family in
 * John's order, every track in its family's colour — DRUMS red · BASS blue · PIANOS & KEYS green · ORCHESTRAL yellow ·
 * GUITARS aquamarine · PADS & ARPEGGIATORS orange · (other grey) · FX purple, always last.
 */
import type { Instrument, Song, Track } from './types';

export type Family = 'drums' | 'bass' | 'keys' | 'orchestral' | 'guitars' | 'pads' | 'other' | 'fx';
export const FAMILIES: Record<Family, { name: string; colour: string }> = {
  drums: { name: 'DRUMS', colour: '#FF3B3B' },
  bass: { name: 'BASS', colour: '#3A7BFF' },
  keys: { name: 'PIANOS & KEYS', colour: '#3BD95A' },
  orchestral: { name: 'ORCHESTRAL', colour: '#FFD23A' },
  guitars: { name: 'GUITARS', colour: '#5CF2C8' },
  pads: { name: 'PADS & ARPEGGIATORS', colour: '#FF8A1F' },
  other: { name: 'OTHER', colour: '#9AA0A8' },
  fx: { name: 'FX', colour: '#A65CFF' },
};

const has = (s: string, words: string[]) => {
  const l = s.toLowerCase();
  return words.some((w) => l.includes(w));
};

/** The family of a GM program, 1–128 (Windows ofProgram works 0-based). */
export function familyOfProgram(program: number): Family {
  const p = Math.max(0, Math.min(127, program - 1));
  if (p <= 23) return 'keys'; // pianos, chromatic percussion, organs, accordion
  if (p <= 31) return 'guitars';
  if (p <= 39) return 'bass';
  if (p === 55) return 'fx'; // orchestra hit
  if (p <= 79) return 'orchestral'; // strings, ensembles, brass, reeds, pipes
  if (p <= 103) return 'pads'; // synth leads, pads, synth FX
  if (p >= 104 && p <= 107) return 'guitars'; // sitar, banjo, shamisen, koto
  if (p === 108) return 'keys'; // kalimba
  if (p <= 111) return 'orchestral'; // bagpipe, fiddle, shanai
  if (p === 119) return 'fx'; // reverse cymbal
  if (p <= 118) return 'drums'; // percussive
  return 'fx'; // sound effects 120–127
}

/** The family from words in a name ("Riser", "Upright Bass", "Banjo"…); `other` when no word matches. */
export function familyOfName(n: string): Family {
  if (
    has(n, ['riser', 'sweep', 'impact', 'whoosh', 'downlifter', 'uplifter', 'sfx', ' fx', 'reverse']) ||
    n.trim().toLowerCase() === 'fx'
  )
    return 'fx';
  if (has(n, ['upright', 'bass', 'sub', '808 bass', 'reese'])) return 'bass';
  if (
    has(n, [
      'drum',
      'kick',
      'snare',
      'hat',
      'clap',
      'perc',
      'cymbal',
      'crash',
      'ride',
      'tom',
      'conga',
      'bongo',
      'shaker',
      'tambourine',
      'rim',
      'kit',
    ])
  )
    return 'drums';
  if (has(n, ['guitar', 'gtr', 'banjo', 'ukulele', 'mandolin', 'sitar', 'koto'])) return 'guitars';
  if (
    has(n, [
      'piano',
      'keys',
      'rhodes',
      'organ',
      'clav',
      'wurli',
      'epiano',
      'e.piano',
      'celesta',
      'vibe',
      'vibraphone',
      'xylophone',
      'kalimba',
      'marimba',
      'bell',
      'glock',
    ])
  )
    return 'keys';
  if (
    has(n, [
      'string',
      'violin',
      'viola',
      'cello',
      'horn',
      'brass',
      'trumpet',
      'trombone',
      'sax',
      'flute',
      'clarinet',
      'oboe',
      'bassoon',
      'choir',
      'orch',
      'harp',
      'tuba',
    ])
  )
    return 'orchestral';
  if (has(n, ['pad', 'arp', 'lead', 'synth', 'pluck', 'atmos'])) return 'pads';
  return 'other';
}

const FX_PIECES = [106, 107, 108, 123, 124]; // studio FX and EDM risers (Windows GmKit)

/** A PADLAB drum (library "drum-…", one synthesized hit): it plays the track's kit piece, like a kit does. */
export const isDrumSound = (i: Instrument) => i.type === 'sampler' && i.id.startsWith('drum-');

/** A track's family: its instrument first, its name when the instrument says nothing; an ARP on a tonal track = pads. */
export function familyOf(t: Track): Family {
  const i = t.instrument;
  const arp = !!t.arp?.on;
  if (i.type === 'kit' || isDrumSound(i))
    return t.kitPiece !== undefined && FX_PIECES.includes(t.kitPiece) ? 'fx' : 'drums';
  if (i.type === 'vrfx') return i.id === 'halo-subs' ? 'bass' : i.id === 'atmospheric' ? 'pads' : 'drums';
  let f: Family;
  if (i.type === 'gm' && i.id === 'gm-perc') f = 'drums';
  else if (i.type === 'gm') f = familyOfProgram(i.program ?? 1);
  else {
    f = familyOfName(i.id.replace(/[-_]/g, ' '));
    if (f === 'other') f = familyOfName(t.name);
  }
  return arp && f !== 'drums' && f !== 'fx' ? 'pads' : f;
}

/**
 * Where a track sits in John's order (2026-11-14): 10 bass drum, 20 snare, 30 closed hats, 40 open hats, 50 crash,
 * 55 other drums, 60 sub / 808, 70 bass guitar, 80 bass synth, 90 piano, 100 plucked strings, 110 sustained strings,
 * 120 horns sustained, 130 horns short, 140 bells, 150 pad, 155 other, 160 riser / FX.
 */
export function rank(t: Track): number {
  const i = t.instrument;
  const arp = !!t.arp?.on;
  const byName = (n: string): number => {
    if (
      has(n, ['riser', 'sweep', 'impact', 'whoosh', 'downlifter', 'uplifter', 'sfx', ' fx', 'reverse']) ||
      n.trim().toLowerCase() === 'fx'
    )
      return 160;
    if (has(n, ['808', 'sub'])) return 60;
    if (has(n, ['kick', 'bass drum'])) return 10;
    if (has(n, ['snare', 'clap', 'rim'])) return 20;
    if (has(n, ['open hat', 'open hi'])) return 40;
    if (has(n, ['hat', 'hh'])) return 30;
    if (has(n, ['crash', 'cymbal', 'ride', 'splash'])) return 50;
    if (has(n, ['drum', 'perc', 'tom', 'conga', 'bongo', 'shaker', 'tambourine', 'kit'])) return 55;
    if (has(n, ['synth bass', 'bass synth', 'reese'])) return 80;
    if (has(n, ['bass'])) return 70;
    if (has(n, ['piano', 'keys', 'rhodes', 'organ', 'clav', 'wurli'])) return 90;
    if (
      has(n, [
        'bell',
        'glock',
        'vibe',
        'vibraphone',
        'xylophone',
        'kalimba',
        'marimba',
        'celesta',
        'music box',
      ])
    )
      return 140;
    if (has(n, ['pluck', 'pizz', 'guitar', 'harp', 'banjo', 'ukulele', 'mandolin', 'sitar', 'koto']))
      return 100;
    if (has(n, ['stab', 'short']) && has(n, ['horn', 'brass', 'trumpet', 'trombone', 'sax'])) return 130;
    if (
      has(n, ['horn', 'brass', 'trumpet', 'trombone', 'sax', 'flute', 'clarinet', 'oboe', 'bassoon', 'tuba'])
    )
      return 120;
    if (has(n, ['string', 'violin', 'viola', 'cello', 'choir', 'orch'])) return 110;
    if (has(n, ['pad', 'arp', 'lead', 'synth', 'atmos'])) return 150;
    return 155;
  };
  if (i.type === 'kit' || isDrumSound(i)) {
    const p = t.kitPiece ?? 0;
    if (p === 0) return 10; // a whole kit on one track
    if ([35, 36, 104, 105].includes(p)) return 10;
    if ((p >= 37 && p <= 40) || (p >= 111 && p <= 122)) return 20;
    if (p === 42 || p === 44 || (p >= 82 && p <= 85) || p === 90 || p === 91 || (p >= 96 && p <= 99))
      return 30;
    if (p === 46 || (p >= 86 && p <= 89) || (p >= 92 && p <= 95) || p === 100 || p === 101) return 40;
    if ([49, 51, 52, 53, 55, 57, 59, 102, 103].includes(p)) return 50;
    if (p === 109) return 60; // 808 Sub
    if (FX_PIECES.includes(p)) return 160;
    return 55;
  }
  if (i.type === 'vrfx') return i.id === 'halo-subs' ? 60 : i.id === 'atmospheric' ? 150 : 55;
  if (i.type === 'gm' && i.id === 'gm-perc') return 55;
  if (i.type === 'gm') {
    const p = Math.max(0, Math.min(127, (i.program ?? 1) - 1));
    if (arp) return 150;
    if (p <= 7) return 90;
    if (p <= 15) return 140; // bells and mallets
    if (p <= 23) return 90; // organs
    if (p <= 31) return 100; // guitars: plucked
    if (p <= 37) return 70; // bass guitars
    if (p <= 39) return 80; // synth basses
    if (p === 45 || p === 46) return 100; // pizzicato, harp
    if (p === 47) return 55; // timpani
    if (p === 55) return 160; // orchestra hit
    if (p <= 54) return 110; // strings, ensembles, voices
    if (p <= 79) return p === 62 || p === 63 || has(t.name, ['short', 'stab']) ? 130 : 120; // brass, reeds, pipes
    if (p <= 103) return 150; // leads, pads, synth FX
    if (p <= 111) return 100; // sitar, banjo, koto… plucked
    if (p >= 112 && p <= 114) return 140; // tinkle bell, agogo, steel drums: tonal bells
    if (p <= 118) return 55;
    return 160; // reverse cymbal, sound effects
  }
  let r = byName(i.id.replace(/[-_]/g, ' '));
  if (r === 155) r = byName(t.name);
  return arp && r < 160 && r > 55 ? 150 : r;
}

/**
 * Puts the tracks in family order (stable: tracks keep their order inside a place) and paints each its family's colour.
 * Call inside the edit that added a track or changed a sound, so it is the same undo step. Returns true if anything moved.
 */
export function regroup(song: Song): boolean {
  const before = song.tracks.map((t) => `${t.id}${t.color}`).join();
  const order = song.tracks.map((t, k) => ({ t, k, r: rank(t) }));
  order.sort((a, b) => a.r - b.r || a.k - b.k);
  song.tracks = order.map(({ t }) => t);
  for (const t of song.tracks) t.color = FAMILIES[familyOf(t)].colour;
  return song.tracks.map((t) => `${t.id}${t.color}`).join() !== before;
}

/** Bass-family sounds cut their own tail by default (CUT ITSELF, John's FL Studio pick): 808s, subs, basses. */
export const cutsItselfByDefault = (t: Track) => familyOf(t) === 'bass' || t.kitPiece === 109;
export const cutsItself = (t: Track) => t.cutItself ?? cutsItselfByDefault(t);

export type TrackIcon =
  | 'kick'
  | 'snare'
  | 'hat'
  | 'cymbal'
  | 'perc'
  | 'sub'
  | 'bass'
  | 'piano'
  | 'organ'
  | 'guitar'
  | 'strings'
  | 'voice'
  | 'brass'
  | 'wind'
  | 'bells'
  | 'synth'
  | 'fx'
  | 'note';

const WIND = [
  'sax',
  'flute',
  'clarinet',
  'oboe',
  'bassoon',
  'recorder',
  'pipe',
  'harmonica',
  'whistle',
  'piccolo',
];

/** Every picture, with the name the track menu shows. */
export const TRACK_ICONS: [TrackIcon, string][] = [
  ['kick', 'KICK'],
  ['snare', 'SNARE'],
  ['hat', 'HI-HAT'],
  ['cymbal', 'CYMBAL'],
  ['perc', 'PERCUSSION'],
  ['sub', '808 / SUB'],
  ['bass', 'BASS'],
  ['piano', 'PIANO'],
  ['organ', 'ORGAN'],
  ['guitar', 'GUITAR'],
  ['strings', 'STRINGS'],
  ['voice', 'VOICE'],
  ['brass', 'BRASS'],
  ['wind', 'WIND'],
  ['bells', 'BELLS'],
  ['synth', 'SYNTH'],
  ['fx', 'FX'],
  ['note', 'NOTE'],
];

/** The picture beside a track's name (Windows C18): one chosen by hand, else automatic from the sound. */
export function iconOf(t: Track): TrackIcon {
  if (t.icon && TRACK_ICONS.some(([k]) => k === t.icon)) return t.icon as TrackIcon;
  return autoIcon(t);
}

/** The picture the sound itself suggests, built on the same places as `rank`. */
export function autoIcon(t: Track): TrackIcon {
  const i = t.instrument;
  const words = i.type === 'gm' ? t.name : `${i.id.replace(/[-_]/g, ' ')} ${t.name}`;
  const p = i.type === 'gm' && i.id !== 'gm-perc' ? (i.program ?? 1) - 1 : -1; // 0-based GM program, -1 = none
  switch (rank(t)) {
    case 10:
      return 'kick';
    case 20:
      return 'snare';
    case 30:
    case 40:
      return 'hat';
    case 50:
      return 'cymbal';
    case 55:
      return 'perc';
    case 60:
      return 'sub';
    case 70:
    case 80:
      return 'bass';
    case 90:
      return (p >= 16 && p <= 23) || has(words, ['organ']) ? 'organ' : 'piano';
    case 100:
      return (p >= 24 && p <= 31) ||
        (p >= 104 && p <= 107) ||
        has(words, ['guitar', 'banjo', 'ukulele', 'mandolin', 'sitar', 'koto'])
        ? 'guitar'
        : 'strings';
    case 110:
      return (p >= 52 && p <= 54) || has(words, ['choir', 'voice', 'vox', 'aah', 'ooh'])
        ? 'voice'
        : 'strings';
    case 120:
    case 130:
      return (p >= 64 && p <= 79) || has(words, WIND) ? 'wind' : 'brass';
    case 140:
      return 'bells';
    case 150:
      return 'synth';
    case 160:
      return 'fx';
    default:
      return has(words, WIND) ? 'wind' : 'note';
  }
}
