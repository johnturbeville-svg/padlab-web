import { describe, expect, it } from 'vitest';
import { CHUNK_BYTES, isAndroidApp, saveBytes, toBase64, type AndroidBridge } from './platform';

/** A pretend Android shell: collects chunks, then answers like MainActivity does after the Save picker. */
function fakeBridge(target: EventTarget, answer: { ok: boolean; name?: string }) {
  const saves = new Map<string, { name: string; mime: string; chunks: string[] }>();
  let n = 0;
  const bridge: AndroidBridge = {
    version: () => '1.0 (1)',
    saveBegin: (name, mime) => {
      const id = `s${++n}`;
      saves.set(id, { name, mime, chunks: [] });
      return id;
    },
    saveChunk: (id, b64) => void saves.get(id)!.chunks.push(b64),
    saveEnd: (id) =>
      queueMicrotask(() => {
        // Another save's answer first: saveBytes must ignore answers for other ids.
        target.dispatchEvent(new CustomEvent('padlab-saved', { detail: { id: 'other', ok: true } }));
        target.dispatchEvent(new CustomEvent('padlab-saved', { detail: { id, ...answer } }));
      }),
    print: () => undefined,
  };
  return { bridge, saves };
}

const decode = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

describe('W17 Android bridge', () => {
  it('is off in a normal browser (and in Node)', () => {
    expect(isAndroidApp()).toBe(false);
  });

  it('base64-encodes bytes exactly, including large ranges', () => {
    const bytes = new Uint8Array(100_003).map((_, i) => (i * 31) & 255);
    expect(decode(toBase64(bytes))).toEqual(bytes);
    expect(toBase64(new Uint8Array([]))).toBe('');
  });

  it('sends a file in 1 MB chunks that rebuild the original bytes', async () => {
    const target = new EventTarget();
    const { bridge, saves } = fakeBridge(target, { ok: true, name: 'My Song (1).padlab' });
    const bytes = new Uint8Array(CHUNK_BYTES * 2 + 12345).map((_, i) => (i * 7) & 255);
    const saved = await saveBytes('My Song.padlab', 'application/x-padlab', bytes, bridge, target);
    expect(saved).toBe('My Song (1).padlab');
    const s = saves.get('s1')!;
    expect(s.mime).toBe('application/x-padlab');
    expect(s.chunks).toHaveLength(3);
    const parts = s.chunks.map(decode);
    const joined = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
    let o = 0;
    for (const p of parts) joined.set(p, (o += p.length) - p.length);
    expect(joined).toEqual(bytes);
  });

  it('resolves null when the person cancels the Save picker', async () => {
    const target = new EventTarget();
    const { bridge } = fakeBridge(target, { ok: false });
    expect(await saveBytes('Mix.wav', '', new Uint8Array([1, 2, 3]), bridge, target)).toBeNull();
  });
});
