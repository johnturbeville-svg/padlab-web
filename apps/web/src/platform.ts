/**
 * W17 — PADLAB for Android. The Android app (apps/android) is a thin native shell around this same web build.
 * It exposes `window.PadlabAndroid` (a Java/Kotlin bridge) and serves the app from
 * https://appassets.androidplatform.net/. This module is the only place the web app talks to it:
 *
 *  - saving files (song saves, BOUNCE exports): a WebView can't download blob: links, so the bytes go to the
 *    shell in base64 chunks and Android's own "Save to…" picker writes them;
 *  - printing the NOTEBOOK (Android's print / Save as PDF);
 *  - songs opened from the Files app ("Open with PADLAB"): the shell serves them at /__padlab/launch.
 *
 * In Chrome and Edge `PadlabAndroid` doesn't exist and everything here is a no-op.
 */

export interface AndroidBridge {
  /** App version, e.g. "1.0 (12)". */
  version(): string;
  /** Starts a save; returns an id for the chunks. */
  saveBegin(name: string, mime: string): string;
  /** Appends base64 bytes to the save. */
  saveChunk(id: string, base64: string): void;
  /** Finishes: Android asks where to save. The answer comes back as a `padlab-saved` event. */
  saveEnd(id: string): void;
  /** Opens Android's print dialog (which also offers Save as PDF) for a small HTML page. */
  print(title: string, html: string): void;
}

export interface SavedDetail {
  id: string;
  ok: boolean;
  /** The name the file was saved under (Android may change it), when ok. */
  name?: string;
}

const bridgeOf = (w: unknown): AndroidBridge | undefined =>
  (w as { PadlabAndroid?: AndroidBridge } | undefined)?.PadlabAndroid;

/** True inside the PADLAB Android app. */
export const isAndroidApp = (): boolean => typeof window !== 'undefined' && !!bridgeOf(window);

export const androidVersion = (): string | undefined => {
  try {
    return bridgeOf(window)?.version();
  } catch {
    return undefined;
  }
};

/** Raw bytes per chunk (base64 makes each ~1.4 MB on the bridge). */
export const CHUNK_BYTES = 1024 * 1024;

/** Base64 of a byte range without building one giant string of characters first. */
export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  return btoa(bin);
}

/**
 * Saves bytes through Android's "Save to…" picker. Resolves with the saved file name, or null if the person
 * cancelled. Only call when isAndroidApp().
 */
export function saveBytes(
  name: string,
  mime: string,
  bytes: Uint8Array,
  bridge: AndroidBridge = bridgeOf(window)!,
  target: EventTarget = window,
): Promise<string | null> {
  const id = bridge.saveBegin(name, mime || 'application/octet-stream');
  return new Promise((resolve) => {
    const onSaved = (e: Event) => {
      const d = (e as CustomEvent<SavedDetail>).detail;
      if (d?.id !== id) return;
      target.removeEventListener('padlab-saved', onSaved);
      resolve(d.ok ? (d.name ?? name) : null);
    };
    target.addEventListener('padlab-saved', onSaved);
    for (let i = 0; i < bytes.length; i += CHUNK_BYTES)
      bridge.saveChunk(id, toBase64(bytes.subarray(i, Math.min(i + CHUNK_BYTES, bytes.length))));
    bridge.saveEnd(id);
  });
}

/** Prints a small HTML page (NOTEBOOK). Returns false when not in the Android app. */
export function printHtml(title: string, html: string): boolean {
  const b = isAndroidApp() ? bridgeOf(window) : undefined;
  if (!b) return false;
  b.print(title, html);
  return true;
}

/**
 * In the Android app, every `<a download href="blob:…">` click (song saves, BOUNCE files) goes to saveBytes
 * instead of the WebView, which can't download blob: links. Call once at start-up.
 */
export function installAndroidDownloads(onSaved?: (name: string) => void) {
  if (!isAndroidApp()) return;
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element | null)?.closest?.('a[download]') as HTMLAnchorElement | null;
      if (!a || !a.href.startsWith('blob:')) return;
      e.preventDefault();
      e.stopPropagation();
      const name = a.download || 'PADLAB file';
      void fetch(a.href)
        .then(async (r) => {
          const blob = await r.blob();
          const saved = await saveBytes(name, blob.type, new Uint8Array(await blob.arrayBuffer()));
          if (saved) onSaved?.(saved);
        })
        .catch(() => undefined);
    },
    true,
  );
}

/**
 * Songs opened from Android's Files app. The shell keeps the file and serves it once at /__padlab/launch
 * (200 with the bytes and an X-Padlab-Name header, or 204 when there's nothing). It fires `padlab-launch`
 * when another file arrives while PADLAB is open. Returns a function that stops listening.
 */
export function onAndroidLaunchFile(open: (name: string, bytes: Uint8Array) => void): () => void {
  if (!isAndroidApp()) return () => undefined;
  const check = async () => {
    try {
      const r = await fetch('/__padlab/launch', { cache: 'no-store' });
      if (r.status !== 200) return;
      const name = decodeURIComponent(r.headers.get('X-Padlab-Name') ?? 'Song.padlab');
      open(name, new Uint8Array(await r.arrayBuffer()));
    } catch {
      /* nothing to open */
    }
  };
  const onEvent = () => void check();
  window.addEventListener('padlab-launch', onEvent);
  void check();
  return () => window.removeEventListener('padlab-launch', onEvent);
}
