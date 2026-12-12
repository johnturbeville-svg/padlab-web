import { describe, expect, it } from 'vitest';
import { layerVelocity, piecesForKit, planKitSamples } from '../src';

describe('Kit Samples folder (Windows KitSamples)', () => {
  const plan = planKitSamples(
    [
      '36 Kick Acoustic v2.wav',
      '36 Kick Acoustic v1.wav',
      '38 Snare Acoustic.wav',
      '42 Closed Hat Crisp v1.wav',
      'Kit 2 808/36 Kick 808 v1.wav',
      'Kit 2 808/39 Clap 808 v1.wav',
      'Extras/Perc Shaker 01.wav',
      'Loops/36 Kick Loop.wav',
      'readme.txt',
      'Kick without a number.wav',
    ].map((path) => ({ path })),
  );
  it('groups pieces by kit and GM note, softest layer first; Extras and other folders are ignored', () => {
    expect([...plan.keys()].sort()).toEqual([0, 2]);
    expect(plan.get(0)!.get(36)).toEqual(['36 Kick Acoustic v1.wav', '36 Kick Acoustic v2.wav']);
    expect(plan.get(0)!.get(38)).toEqual(['38 Snare Acoustic.wav']);
    expect(plan.get(2)!.get(39)).toEqual(['Kit 2 808/39 Clap 808 v1.wav']);
  });
  it("a kit's own folder wins piece by piece over the root", () => {
    const k2 = piecesForKit(plan, 2);
    expect(k2.get(36)).toEqual(['Kit 2 808/36 Kick 808 v1.wav']);
    expect(k2.get(38)).toEqual(['38 Snare Acoustic.wav']);
    expect(piecesForKit(plan, 3).get(36)).toEqual(['36 Kick Acoustic v1.wav', '36 Kick Acoustic v2.wav']);
  });
  it('named one-shots ("Kick_001.wav"): the sound from the name, the lowest number plays, numbered files win', () => {
    const p = planKitSamples(
      [
        'Kick_002.wav',
        'Kick_001.wav',
        'Hat_001.wav',
        'Closed_Hat_003.wav',
        'Open_Hat_001.wav',
        'Snare_001.wav',
        'Snare_Rim_001.wav',
        'Snare_Side_001.wav',
        'Riser_001.wav',
        '38 Snare Acoustic.wav',
      ].map((path) => ({ path })),
    ).get(0)!;
    expect(Object.fromEntries(p)).toEqual({
      36: ['Kick_001.wav'],
      37: ['Snare_Side_001.wav'], // GM 37 is Side Stick
      38: ['38 Snare Acoustic.wav'],
      42: ['Closed_Hat_003.wav'],
      46: ['Open_Hat_001.wav'],
    });
  });
  it('velocity layers cover 1–127 without gaps', () => {
    expect([0, 1, 2].map((i) => layerVelocity(i, 3))).toEqual([
      [1, 42],
      [43, 85],
      [86, 127],
    ]);
    expect(layerVelocity(0, 1)).toEqual([1, 127]);
  });
});
