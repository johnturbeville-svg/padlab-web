/**
 * Loudness of rendered audio (ITU-R BS.1770-4 / EBU R128): integrated LUFS with K-weighting and gating,
 * and an inter-sample (true) peak estimate. Used by FINISH (ANALYZE & MATCH) and BOUNCE on offline renders.
 */

/** K-weighting biquads for any sample rate (pre-filter high shelf + RLB high-pass), as in pyloudnorm. */
function kWeighting(sr: number) {
  const shelf = (() => {
    const G = 3.99984385397,
      Q = 0.7071752369554193,
      fc = 1681.974450955533;
    const K = Math.tan((Math.PI * fc) / sr),
      Vh = Math.pow(10, G / 20),
      Vb = Math.pow(Vh, 0.499666774155);
    const a0 = 1 + K / Q + K * K;
    return {
      b: [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0],
      a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0],
    };
  })();
  const hp = (() => {
    const Q = 0.5003270373253953,
      fc = 38.13547087613982,
      K = Math.tan((Math.PI * fc) / sr);
    const a0 = 1 + K / Q + K * K;
    return { b: [1, -2, 1], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  })();
  return [shelf, hp];
}

function filter(x: Float32Array, f: { b: number[]; a: number[] }): Float64Array {
  const y = new Float64Array(x.length);
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  const [b0, b1, b2] = f.b as [number, number, number],
    [a1, a2] = f.a as [number, number];
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i]! + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i]!;
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** Integrated loudness in LUFS (−Infinity for silence). */
export function integratedLufs(channels: Float32Array[], sr: number): number {
  const [shelf, hp] = kWeighting(sr);
  const z = channels.map((ch) => {
    const a = filter(ch, shelf!),
      f32 = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) f32[i] = a[i]!;
    return filter(f32, hp!);
  });
  const block = Math.round(0.4 * sr),
    hop = Math.round(0.1 * sr),
    n = z[0]?.length ?? 0;
  const powers: number[] = [];
  for (let s = 0; s + block <= n; s += hop) {
    let p = 0;
    for (const c of z) {
      let sum = 0;
      for (let i = s; i < s + block; i++) sum += c[i]! * c[i]!;
      p += sum / block;
    }
    powers.push(p);
  }
  const lk = (p: number) => -0.691 + 10 * Math.log10(p);
  const abs = powers.filter((p) => lk(p) > -70);
  if (!abs.length) return -Infinity;
  const rel = lk(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const gated = abs.filter((p) => lk(p) > rel);
  return lk(gated.reduce((a, b) => a + b, 0) / gated.length);
}

/** True-peak estimate in dBTP (4× cubic interpolation between samples). */
export function truePeakDb(channels: Float32Array[]): number {
  let pk = 0;
  for (const x of channels)
    for (let i = 1; i + 2 < x.length; i++) {
      const y0 = x[i - 1]!,
        y1 = x[i]!,
        y2 = x[i + 1]!,
        y3 = x[i + 2]!;
      pk = Math.max(pk, Math.abs(y1));
      const a = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3,
        b = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3,
        c = -0.5 * y0 + 0.5 * y2;
      for (const t of [0.25, 0.5, 0.75]) pk = Math.max(pk, Math.abs(((a * t + b) * t + c) * t + y1));
    }
  return pk > 0 ? 20 * Math.log10(pk) : -Infinity;
}
