import { describe, expect, it } from 'vitest';
import {
  addKitPieceTrack,
  arpSequence,
  capturePhrase,
  keyChords,
  makeCaptureBlock,
  newSong,
  notePads,
  patternHasNotes,
  qwertySemitone,
  routeKitNotes,
  trackForPiece,
  writePass,
  type LiveNote,
} from '../src';

const A_MINOR = { root: 9, scale: 'minor' as const };

describe('LIVE PADS (batch 4)', () => {
  it('the PC keyboard uses the Windows map: A-row white keys, W-row black keys, from C', () => {
    expect([...'awsedftgyhujk'].map(qwertySemitone)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(qwertySemitone('L')).toBe(14);
    expect(qwertySemitone('z')).toBe(-1); // octave key, not a note
    expect(qwertySemitone('Shift')).toBe(-1);
  });

  it('note pads walk the key, each row a fourth up', () => {
    const pads = notePads(A_MINOR, 3); // A3 = 57
    expect(pads[0]!.slice(0, 8)).toEqual([57, 59, 60, 62, 64, 65, 67, 69]);
    expect(pads[1]![0]).toBe(62); // D4: three scale steps up
  });

  it("the key's 8 chords are its triads plus the tonic an octave up", () => {
    expect(keyChords(A_MINOR, 3).map((c) => c.name)).toEqual(['Am', 'Bdim', 'C', 'Dm', 'Em', 'F', 'G', 'Am']);
    expect(keyChords({ root: 0, scale: 'major' }, 4)[0]!.pitches).toEqual([60, 64, 67]);
  });

  it('ARP orders: up, down, up-down, as played, octaves', () => {
    expect(arpSequence([64, 60, 67], 0, 1)).toEqual([60, 64, 67]);
    expect(arpSequence([64, 60, 67], 1, 1)).toEqual([67, 64, 60]);
    expect(arpSequence([64, 60, 67], 2, 1)).toEqual([60, 64, 67, 64]);
    expect(arpSequence([64, 60, 67], 5, 1)).toEqual([64, 60, 67]);
    expect(arpSequence([60, 64], 0, 2)).toEqual([60, 64, 72, 76]);
    expect(arpSequence([60, 64, 67], 4, 1, 7)).toEqual(arpSequence([60, 64, 67], 4, 1, 7)); // seeded
  });

  it('kit pieces play on their own track, hats on a hat track, others on the kit', () => {
    const s = newSong();
    expect(trackForPiece(s, 38)!.name).toBe('Snare');
    expect(trackForPiece(s, 46)!.name).toBe('Open Hat');
    expect(trackForPiece(s, 44)!.name).toBe('Closed Hat'); // the pedal hat: a hat track
    expect(trackForPiece(s, 50)!.name).toBe('Bass Drum');
    const tom = addKitPieceTrack(s, 50);
    expect([tom.name, tom.kitPiece, tom.pitched]).toEqual(['Tom 1', 50, false]);
    expect(trackForPiece(s, 50)).toBe(tom);
  });

  it('REPLACE clears only the span on the tracks played; OVERDUB adds; FILL GAPS keeps what is there', () => {
    const s = newSong();
    const [kick, snare] = s.tracks;
    const piano = s.tracks.find((t) => t.name === 'Acoustic Grand Piano')!;
    const b = s.blocks[0]!;
    b.parts = [
      {
        trackId: kick!.id,
        steps: [0, 4, 8, 12].map((i) => ({ i, vel: 100, chance: 100, ratchet: 1, nudgeMs: 0 })),
        notes: [],
      },
      { trackId: snare!.id, steps: [{ i: 4, vel: 90, chance: 100, ratchet: 1, nudgeMs: 0 }], notes: [] },
      { trackId: piano.id, steps: [], notes: [{ pitch: 60, start: 0, length: 1, vel: 90 }] },
    ];
    expect(patternHasNotes(s, 0)).toBe(true);
    const played: LiveNote[] = [
      { trackId: kick!.id, pitch: 36, start: 0.98, length: 0.1, vel: 120 }, // a little early for beat 2
      { trackId: piano.id, pitch: 64, start: 2.07, length: 0.9, vel: 80 },
    ];
    writePass(s, 0, played, [0.5, 4], 'replace', 4);
    expect(b.parts[0]!.steps.map((x) => x.i)).toEqual([0, 4]); // 8 and 12 cleared, the hit lands on step 4
    expect(b.parts[0]!.steps[1]!.vel).toBe(120);
    expect(b.parts[1]!.steps).toHaveLength(1); // the snare wasn't played: untouched
    expect(b.parts[2]!.notes.map((n) => [n.pitch, n.start, n.length])).toEqual([
      [60, 0, 1], // before the span: kept
      [64, 2, 1], // quantized to 1/16
    ]);
    writePass(s, 0, [{ trackId: piano.id, pitch: 67, start: 2.5, length: 0.5, vel: 80 }], [0, 4], 'fill', 4);
    expect(b.parts[2]!.notes).toHaveLength(2); // overlaps the E: not a gap
    writePass(
      s,
      0,
      [{ trackId: piano.id, pitch: 67, start: 2.5, length: 0.5, vel: 80 }],
      [0, 4],
      'overdub',
      4,
    );
    expect(b.parts[2]!.notes).toHaveLength(3);
  });

  it('CAPTURE turns the last phrase into a new Pattern, first note on beat 1', () => {
    const s = newSong();
    const piano = s.tracks.find((t) => t.name === 'Acoustic Grand Piano')!;
    const kick = s.tracks[0]!;
    const at120 = 500; // ms per beat
    const played = [
      { trackId: piano.id, pitch: 50, vel: 90, t: 0, len: 200 }, // an old phrase, then a long pause
      ...[0, 1, 2, 3, 4, 5].map((k) => ({
        trackId: kick.id,
        pitch: 36,
        vel: 100,
        t: 10000 + k * at120 + 7,
        len: 50,
      })),
      { trackId: piano.id, pitch: 60, vel: 80, t: 10000 + 2 * at120, len: 2 * at120 },
    ];
    const ph = capturePhrase(played, 120)!;
    expect(ph.bars).toBe(2);
    const bi = makeCaptureBlock(s, ph);
    const b = s.blocks[bi]!;
    expect([b.name, b.lengthSteps]).toEqual(['Captured 1', 32]);
    expect(b.parts.find((p) => p.trackId === kick.id)!.steps.map((x) => x.i)).toEqual([0, 4, 8, 12, 16, 20]);
    expect(b.parts.find((p) => p.trackId === piano.id)!.notes).toEqual([
      { pitch: 60, start: 2, length: 2, vel: 80 },
    ]);
    expect(capturePhrase([], 120)).toBeNull();
  });

  it('a piece played through another kit track is recorded on its own track (made if needed)', () => {
    const s = newSong();
    const hats = s.tracks.find((t) => t.name === 'Closed Hat')!;
    const out = routeKitNotes(s, [
      { trackId: hats.id, pitch: 42, start: 0, length: 0.1, vel: 100 },
      { trackId: hats.id, pitch: 46, start: 1, length: 0.1, vel: 100 }, // the song's own Open Hat
      { trackId: hats.id, pitch: 50, start: 2, length: 0.1, vel: 100 }, // no tom yet: one is made
    ]);
    expect(out[0]!.trackId).toBe(hats.id);
    expect(out[1]!.trackId).toBe(s.tracks.find((t) => t.name === 'Open Hat')!.id);
    const tom = s.tracks.find((t) => t.kitPiece === 50)!;
    expect([tom.name, out[2]!.trackId]).toEqual(['Tom 1', tom.id]);
  });
});
