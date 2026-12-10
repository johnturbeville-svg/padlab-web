/**
 * W13 installable app: the service worker (offline cache), the "update ready" prompt, the browser's
 * install offer, and opening .padlab files the installed app was launched with.
 */
import { useSyncExternalStore } from 'react';
import { isAndroidApp, onAndroidLaunchFile } from '../platform';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const state = {
  updateReady: false,
  installable: null as InstallPrompt | null,
  installed: false,
  offlineReady: false,
};
let version = 0;
const listeners = new Set<() => void>();
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export function usePwa() {
  useSyncExternalStore(subscribe, () => version);
  return state;
}

let waiting: ServiceWorker | null = null;

export function registerPwa() {
  // W17: the Android app is already installed and serves the app from inside the APK — no service worker.
  if (isAndroidApp()) {
    state.installed = true;
    return;
  }
  state.installed = window.matchMedia('(display-mode: standalone)').matches;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.installable = e as InstallPrompt;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    state.installable = null;
    state.installed = true;
    emit();
  });
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.register('/sw.js').then((reg) => {
    const watch = (sw: ServiceWorker | null) => {
      if (!sw) return;
      const check = () => {
        if (sw.state === 'installed') {
          if (navigator.serviceWorker.controller) {
            waiting = sw;
            state.updateReady = true;
          } else state.offlineReady = true;
          emit();
        }
      };
      sw.addEventListener('statechange', check);
      check();
    };
    watch(reg.waiting);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    if (reg.active && !navigator.serviceWorker.controller) state.offlineReady = true;
    // Look for a new version every hour while PADLAB stays open.
    setInterval(() => void reg.update().catch(() => undefined), 60 * 60 * 1000);
  });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (waiting && !reloading) {
      reloading = true;
      location.reload();
    }
  });
}

/** UPDATE: save first (the caller autosaves), then switch to the new version and reload. */
export function applyUpdate() {
  waiting?.postMessage('skipWaiting');
}

export async function installApp() {
  const p = state.installable;
  if (!p) return false;
  await p.prompt();
  const { outcome } = await p.userChoice;
  state.installable = null;
  emit();
  return outcome === 'accepted';
}

/**
 * When the installed app is opened from a .padlab file (Windows "Open with PADLAB", or Android's Files app in
 * the PADLAB Android app). Returns a function that stops listening.
 */
export function onLaunchFile(open: (name: string, bytes: Uint8Array) => void): () => void {
  if (isAndroidApp()) return onAndroidLaunchFile(open);
  const lq = (
    window as unknown as {
      launchQueue?: { setConsumer(cb: (p: { files: FileSystemFileHandle[] }) => void): void };
    }
  ).launchQueue;
  lq?.setConsumer((p) => {
    const h = p.files[0];
    if (h) void h.getFile().then(async (f) => open(f.name, new Uint8Array(await f.arrayBuffer())));
  });
  return () => undefined;
}
