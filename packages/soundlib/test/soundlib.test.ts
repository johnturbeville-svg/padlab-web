import { describe, expect, it } from 'vitest';
import {
  noteNumber,
  parseLayerRR,
  parseSampleName,
  parseSfz,
  pickEven,
  zonesFromFiles,
  zonesFromSfz,
} from '../src';

describe('sample names', () => {
  it('reads note, layer and round robin from the libraries’ naming styles', () => {
    expect(noteNumber('C4')).toBe(60);
    expect(noteNumber('A0')).toBe(21);
    expect(parseSampleName('Strings/Violin Section/susVib/VlnEns_susVib_E4_v2.wav')).toEqual({
      note: 64,
      layer: 2,
      rr: 1,
      release: false,
    });
    expect(parseSampleName('UR1_C4_mf_RR2.wav')).toMatchObject({ note: 60, rr: 2 });
    expect(parseSampleName('UR1_C4_pp_RR1.wav')!.layer).toBeLessThan(
      parseSampleName('UR1_C4_f_RR1.wav')!.layer,
    );
    expect(parseSampleName('susvib_E1_v3_1.wav')).toMatchObject({ note: 28, layer: 3, rr: 1 });
    expect(parseSampleName('Rode_Blower.wav')).toBeNull();
    expect(parseSampleName('Samples/A0v12.flac')).toMatchObject({ note: 21, layer: 12 }); // Salamander
    expect(parseLayerRR('mid_kick_snon_vl3_rr2.flac')).toEqual({ layer: 3, rr: 2 });
    expect(parseLayerRR('agogoBell3_ff_2.wav').layer).toBeGreaterThan(
      parseLayerRR('agogoBell3_mp_1.wav').layer,
    );
    expect(parseLayerRR('agogoBell3_ff_2.wav').rr).toBe(2); // Virtuosity (note comes from the recipe)
  });
});

describe('zones from files', () => {
  const files = ['C2', 'C3', 'C4'].flatMap((n) =>
    ['pp', 'mf', 'f'].flatMap((d) => [1, 2].map((r) => `UR1_${n}_${d}_RR${r}.wav`)),
  );
  it('splits keys halfway between sampled notes and velocity across layers', () => {
    const { zones, used } = zonesFromFiles(files, { maxLayers: 2, maxRR: 1 });
    expect(used).toHaveLength(6);
    const c3 = zones.filter((z) => z.root === 48);
    expect(c3[0]).toMatchObject({ lokey: 43, hikey: 54, lovel: 1, hivel: 63 });
    expect(c3[1]).toMatchObject({ lovel: 64, hivel: 127 });
  });
  it('maps files numbered by key (organ) from a base note', () => {
    const { zones } = zonesFromFiles(['Rode_Man3Open_01.wav', 'Rode_Man3Open_04.wav'], { indexBase: 36 });
    expect(zones.map((z) => z.root)).toEqual([36, 39]);
  });
  it('keeps the softest and loudest layers when thinning', () => {
    expect(pickEven([1, 2, 3, 4, 5], 3)).toEqual([1, 3, 5]);
  });
});

describe('SFZ', () => {
  it('inherits group opcodes and reads keys, velocity and choke groups', () => {
    const sfz = `<control> default_path=samples/
      <group> lovel=1 hivel=64 group=1 off_by=2
      <region> sample=hat closed.wav key=42
      <group> lovel=65 hivel=127
      <region> sample=kick.wav lokey=c2 hikey=c2 pitch_keycenter=c2 volume=-3`;
    const regions = parseSfz(sfz);
    expect(regions.map((r) => r.sample)).toEqual(['samples/hat closed.wav', 'samples/kick.wav']);
    const zones = zonesFromSfz(regions, (p) => regions.findIndex((r) => r.sample === p));
    expect(zones[0]).toMatchObject({
      lokey: 42,
      hikey: 42,
      root: 42,
      lovel: 1,
      hivel: 64,
      group: 1,
      offBy: 2,
    });
    expect(zones[1]).toMatchObject({ lokey: 36, root: 36, lovel: 65, gainDb: -3 });
  });
  it('expands #define and #include', () => {
    const regions = parseSfz('#define $K 60\n#include "inc.sfz"', () => '<region> sample=a.wav key=$K');
    expect(zonesFromSfz(regions, () => 0)[0]).toMatchObject({ lokey: 60 });
  });
});
