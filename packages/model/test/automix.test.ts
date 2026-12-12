import { describe, expect, it } from 'vitest';
import { applyAutoMix, newSong, resetAutoMix, roleOf, STYLES, styleByName } from '../src';

describe('AutoMix (native M09)', () => {
  it('has the 20 styles from the mockup', () => {
    expect(STYLES.map((s) => s.name)).toEqual([
      'Pop',
      'Hip-Hop/Trap',
      'R&B',
      'Rock',
      'Metal',
      'Country',
      'Folk',
      'Jazz',
      'Latin',
      'Reggaeton',
      'Disco',
      'House',
      'EDM',
      'Techno',
      'Rave',
      'Dubstep',
      'BroStep',
      'Orchestral',
      'Symphonic Band',
      'Marching Band',
    ]);
  });
  it('finds each default track role', () => {
    const s = newSong();
    expect(s.tracks.map(roleOf)).toEqual([
      'kick',
      'snare',
      'hats',
      'hats',
      'cymbals',
      'sub',
      'bass',
      'bass',
      'keys',
      'strings',
      'strings',
      'brass',
      'brass',
      'keys',
      'pad',
      'fx',
    ]);
  });
  it('never touches locked tracks; reset brings the original mix back', () => {
    const s = newSong();
    s.tracks[2]!.automixLocked = true;
    s.tracks[2]!.fader = -4.5;
    s.tracks[0]!.fader = -2;
    applyAutoMix(s, 'EDM', 80);
    expect(s.tracks[2]!.fader).toBe(-4.5);
    expect(s.tracks[2]!.inserts).toEqual([]);
    expect(s.tracks[9]!.sends.A).toBeGreaterThan(0);
    expect(s.tracks[6]!.inserts.some((i) => i.id === 'ducker' && i.sidechain === 't1')).toBe(true); // HALO SUBS pumps from the kick
    resetAutoMix(s);
    expect(s.tracks[0]!.fader).toBe(-2);
    expect(s.tracks.every((t) => t.inserts.every((i) => !i.auto))).toBe(true);
    expect(s.finish.original).toBeUndefined();
  });
  it('running again replaces its own inserts instead of piling up', () => {
    const s = newSong();
    applyAutoMix(s, 'Rock', 100);
    applyAutoMix(s, 'Rock', 100);
    expect(s.tracks[0]!.inserts.filter((i) => i.auto).length).toBe(1);
  });
  it('styles differ and intensity scales them', () => {
    const a = newSong(),
      b = newSong(),
      c = newSong();
    applyAutoMix(a, 'Jazz', 100);
    applyAutoMix(b, 'Dubstep', 100);
    applyAutoMix(c, 'Dubstep', 30);
    expect(JSON.stringify(a.tracks)).not.toEqual(JSON.stringify(b.tracks));
    expect(Math.abs(c.tracks[6]!.eq!.low)).toBeLessThan(Math.abs(b.tracks[6]!.eq!.low));
    expect(styleByName('nope').name).toBe('Pop');
  });
});
