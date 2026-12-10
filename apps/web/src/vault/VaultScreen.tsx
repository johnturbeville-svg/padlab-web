import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { ChromeButton, GlossPanel, useHint } from '@padlab/ui-kit';
import { SYNC_FOLDERS, listVersions, readPadlab, type CloudFile } from '@padlab/model';
import { autosaveStorage, autosaver, useRevision, useSong } from '../state';
import { AudioStatus } from '../AudioStatus';
import { Credits } from '../Credits';
import { forgetRecent, listRecent, recentListeners, type RecentSong } from './db';
import {
  GoogleError,
  disconnectGoogle,
  googleAccount,
  googleConfigured,
  googleConnected,
  googleDrive,
  onGoogleChange,
  resumeGoogle,
  signInGoogle,
} from './google';
import { isAndroidApp } from '../platform';
import {
  describeOpenError,
  deviceName,
  flushQueue,
  hasSavePicker,
  loadSong,
  openFromDevice,
  openFromGoogle,
  openRecentDevice,
  saveTo,
  saveToDevice,
  saveToGoogle,
  setDeviceName,
  setSaveTo,
  useVault,
  type OpenResult,
} from './session';

const when = (iso: string) =>
  iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
const kb = (n?: number) =>
  n === undefined ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`;

/** Re-renders when Google sign-in changes. */
function useGoogle() {
  const [, bump] = useState(0);
  useEffect(() => onGoogleChange(() => bump((x) => x + 1)), []);
  return { configured: googleConfigured(), connected: googleConnected(), account: googleAccount() };
}

/** The recent list (this device's IndexedDB). */
export function useRecent(): RecentSong[] {
  const [list, setList] = useState<RecentSong[]>([]);
  useEffect(() => {
    const load = () => void listRecent().then(setList);
    load();
    recentListeners.add(load);
    return () => void recentListeners.delete(load);
  }, []);
  return list;
}

/** VAULT (W11) — from Cloud.dc.html: this song's file, cloud sign-in, recent songs and version history. */
export function VaultScreen({ onOpened }: { onOpened?: () => void }) {
  const { say } = useHint();
  const file = useVault();
  const rev = useRevision();
  const title = useSong((s) => s.meta.title);
  const g = useGoogle();
  const recent = useRecent();
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [cloud, setCloud] = useState<CloudFile[] | null>(null);
  const [versions, setVersions] = useState<{ name: string; title: string }[]>([]);
  const [device, setDevice] = useState(deviceName());
  const dirty = rev !== file.savedRevision;
  const where = saveTo();

  const run = useCallback(
    async (label: string, fn: () => Promise<string | void>) => {
      setErr('');
      setBusy(label);
      try {
        const msg = await fn();
        if (msg) say(msg);
      } catch (e) {
        const m = e instanceof GoogleError ? e.message : describeOpenError(e);
        setErr(m);
        say(m);
      } finally {
        setBusy('');
      }
    },
    [say],
  );

  const opened = (r: OpenResult | null) => {
    if (!r) return 'Open cancelled.';
    onOpened?.();
    return `Opened “${r.title}”.${r.notes.length ? ' ' + r.notes.join(' ') : ''}`;
  };

  const refreshCloud = useCallback(async () => {
    if (!googleConnected()) return setCloud(null);
    setCloud(await googleDrive.list('Projects'));
  }, []);

  useEffect(() => {
    let live = true;
    // After any pending autosave, list the versions with the song title each one holds.
    void autosaver
      .saveNow('vault')
      .then(() => listVersions(autosaveStorage))
      .then((names) =>
        Promise.all(
          names.map(async (name) => {
            const bytes = await autosaveStorage.read(name);
            let title = '';
            try {
              title = bytes ? readPadlab(bytes).song.meta.title : '';
            } catch {
              title = '(damaged)';
            }
            return { name, title };
          }),
        ),
      )
      .then((v) => live && setVersions(v));
    return () => {
      live = false;
    };
  }, [rev]);
  useEffect(() => {
    if (!g.connected) return;
    void resumeGoogle().then(async (ok) => {
      if (!ok) return;
      const n = await flushQueue();
      if (n) say(`Uploaded ${n} song${n > 1 ? 's' : ''} saved while offline.`);
      await refreshCloud().catch(() => undefined);
    });
    const online = () => void flushQueue().then((n) => (n ? refreshCloud() : undefined));
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [g.connected, refreshCloud, say]);

  const place =
    file.where === 'google'
      ? `Google Drive · PADLAB/Projects/${file.fileName}`
      : file.where === 'device'
        ? `This device · ${file.fileName}`
        : 'Not saved to a file yet (autosave keeps it safe in this browser)';

  return (
    <div className="vault">
      <GlossPanel title="THIS SONG">
        <div className="vault-song">
          <div>
            <div className="vault-title">{title}</div>
            <div className="hint" style={{ marginTop: 4 }} data-testid="vault-where">
              {place}
            </div>
            <div className={`hint${dirty ? ' warn' : ''}`} style={{ marginTop: 2 }}>
              {dirty ? 'Changes not saved to the file yet.' : 'All changes saved.'}
            </div>
          </div>
          <div className="row">
            <ChromeButton
              className="go big"
              disabled={!!busy}
              onClick={() =>
                void run('Saving…', async () => {
                  if (
                    file.where === 'google' ||
                    (file.where === 'new' && where === 'google' && g.connected)
                  ) {
                    const r = await saveToGoogle();
                    await refreshCloud().catch(() => undefined);
                    return r.queued
                      ? `You're offline. “${r.name}” will upload when you're back online.`
                      : r.keptBoth
                        ? `Someone else saved this song in Google Drive, so yours was kept as “${r.name}”. Both are there.`
                        : `Saved “${r.name}” to Google Drive.`;
                  }
                  const n = await saveToDevice(false);
                  return n ? (hasSavePicker() ? `Saved “${n}”.` : `Downloaded “${n}”.`) : 'Save cancelled.';
                })
              }
              data-hint="Save the song (Ctrl+S). It goes back where it came from, or to your default save location."
            >
              SAVE
            </ChromeButton>
            <ChromeButton
              className="big"
              disabled={!!busy}
              onClick={() =>
                void run('Saving…', async () => {
                  const n = await saveToDevice(true);
                  return n ? `Saved “${n}”.` : 'Save cancelled.';
                })
              }
              data-hint="Save a copy on this device under a new name (Ctrl+Shift+S). On Android it downloads."
            >
              SAVE AS…
            </ChromeButton>
            <ChromeButton
              className="big"
              disabled={!!busy}
              onClick={() => void run('Opening…', async () => opened(await openFromDevice()))}
              data-hint="Open a .padlab song or import a MIDI file from this device (Ctrl+O)."
            >
              OPEN…
            </ChromeButton>
            {g.connected && (
              <ChromeButton
                className="big"
                disabled={!!busy}
                onClick={() =>
                  void run('Saving to Google Drive…', async () => {
                    const r = await saveToGoogle();
                    await refreshCloud().catch(() => undefined);
                    return r.queued
                      ? `Will upload “${r.name}” when you're back online.`
                      : `Saved “${r.name}” to Google Drive.`;
                  })
                }
                data-hint="Save this song to PADLAB/Projects in Google Drive."
              >
                SAVE TO DRIVE
              </ChromeButton>
            )}
          </div>
        </div>
        {busy && <p className="hint">{busy}</p>}
        {err && <p className="hint warn">{err}</p>}
        <div className="row" style={{ marginTop: 12 }}>
          <span className="vault-lab">DEFAULT SAVE LOCATION</span>
          <ChromeButton
            on={where === 'device'}
            onClick={() => setSaveTo('device')}
            data-hint="New songs save on this device."
          >
            THIS DEVICE
          </ChromeButton>
          <ChromeButton
            on={where === 'google'}
            disabled={!g.connected}
            onClick={() => setSaveTo('google')}
            data-hint={g.connected ? 'New songs save to Google Drive.' : 'Connect Google Drive first.'}
          >
            GOOGLE DRIVE
          </ChromeButton>
          <label className="vault-lab" style={{ marginLeft: 12 }}>
            THIS DEVICE’S NAME
            <input
              className="input-inline"
              value={device}
              onChange={(e) => setDevice(e.target.value)}
              onBlur={() => setDeviceName(device || deviceName())}
              aria-label="This device's name"
              data-hint="Shown on recent songs and on the second copy when two devices save the same song."
              style={{ width: 200, padding: '0 10px' }}
            />
          </label>
        </div>
      </GlossPanel>

      <GlossPanel title="CLOUD">
        <div className="clouds">
          <div className={`cloud${g.connected ? ' on' : ''}`}>
            <div className="cloud-name">Google Drive</div>
            {!g.configured ? (
              <p className="hint" style={{ margin: 0 }}>
                {isAndroidApp()
                  ? 'Not in the Android app yet. Save songs with SAVE (Android asks where), or use PADLAB.Web in Chrome for Google Drive.'
                  : 'Not set up yet: this copy of PADLAB needs a Google client ID (see docs/modules/W11_VAULT.md).'}
              </p>
            ) : g.connected ? (
              <>
                <p className="hint" style={{ margin: 0 }}>
                  Connected{g.account ? ` as ${g.account.email || g.account.name}` : ''}. Songs go to
                  PADLAB/Projects.
                </p>
                <ChromeButton
                  onClick={() =>
                    void run('Disconnecting…', async () => {
                      await disconnectGoogle();
                      setCloud(null);
                      if (saveTo() === 'google') setSaveTo('device');
                      return 'Google Drive disconnected. PADLAB no longer has access.';
                    })
                  }
                  data-hint="Sign out and remove PADLAB's access tokens."
                >
                  DISCONNECT
                </ChromeButton>
              </>
            ) : (
              <>
                <p className="hint" style={{ margin: 0 }}>
                  Sign in on Google’s own page. PADLAB only sees the files it makes.
                </p>
                <ChromeButton
                  className="go"
                  disabled={!!busy}
                  onClick={() =>
                    void run('Waiting for Google…', async () => {
                      await signInGoogle();
                      await refreshCloud();
                      return 'Google Drive connected.';
                    })
                  }
                  data-hint="Connect your Google Drive."
                >
                  CONNECT
                </ChromeButton>
              </>
            )}
          </div>
          {['OneDrive', 'Dropbox', 'Box'].map((n) => (
            <div key={n} className="cloud off">
              <div className="cloud-name">{n}</div>
              <p className="hint" style={{ margin: 0 }}>
                Coming in a later update.
              </p>
            </div>
          ))}
        </div>
        {g.connected && (
          <>
            <div className="row" style={{ marginTop: 12 }}>
              <span className="vault-lab">GOOGLE DRIVE · PADLAB/PROJECTS</span>
              <ChromeButton
                onClick={() => void run('Refreshing…', refreshCloud)}
                data-hint="Look for songs saved from other devices."
              >
                REFRESH
              </ChromeButton>
            </div>
            <div className="filelist">
              {cloud === null && <p className="hint">Loading…</p>}
              {cloud?.length === 0 && (
                <p className="hint">No songs in Google Drive yet. Use SAVE TO DRIVE.</p>
              )}
              {cloud?.map((f) => (
                <button
                  key={f.id}
                  className="fileitem"
                  onClick={() => void run('Opening…', async () => opened(await openFromGoogle(f.id, f.name)))}
                  data-hint={`Open ${f.name} from Google Drive.`}
                >
                  <b>{f.name.replace(/\.padlab$/, '')}</b>
                  <span>
                    {when(f.modified)} · {kb(f.size)}
                  </span>
                </button>
              ))}
            </div>
            <p className="hint">
              Folders PADLAB uses: {SYNC_FOLDERS.join(', ')}. Saving never replaces someone else’s newer save
              — both copies are kept.
            </p>
          </>
        )}
      </GlossPanel>

      <GlossPanel title="RECENT SONGS">
        {recent.length === 0 ? (
          <p className="hint" style={{ marginTop: 0 }}>
            Songs you open or save show up here.
          </p>
        ) : (
          <RecentTiles
            list={recent}
            onOpen={(r) =>
              void run('Opening…', async () => {
                if (r.where === 'google' && r.link)
                  return opened(await openFromGoogle(r.link.fileId, r.fileName));
                if (!r.handle)
                  return 'That song was downloaded, so open it with OPEN… from where you saved it.';
                return opened(await openRecentDevice(r));
              })
            }
            onForget={(r) => void forgetRecent(r.id)}
          />
        )}
      </GlossPanel>

      <GlossPanel title="VERSION HISTORY">
        <p className="hint" style={{ marginTop: 0 }}>
          Autosave keeps the last 20 versions in this browser (every 2 minutes and on every screen change).
          {g.connected ? ' Google Drive keeps its own history of each song too.' : ''}
        </p>
        <div className="filelist">
          {versions.map(({ name: v, title: vt }) => (
            <button
              key={v}
              className="fileitem"
              onClick={() =>
                void run('Restoring…', async () => {
                  const bytes = await autosaveStorage.read(v);
                  if (!bytes) return 'That version is gone.';
                  const c = readPadlab(bytes);
                  loadSong(c, { fileName: '', where: 'new' });
                  return `Restored the version from ${when(versionTime(v))}. Save it to keep it as a file.`;
                })
              }
              data-hint="Open this autosaved version. The song you have open now is autosaved first."
            >
              <b>{vt}</b>
              <span>{when(versionTime(v))} · RESTORE</span>
            </button>
          ))}
          {!versions.length && <p className="hint">No versions yet.</p>}
        </div>
      </GlossPanel>

      <AudioStatus />
      <Credits />
    </div>
  );
}

/** "v-2026-12-08T17-05-03-123Z.padlab" → ISO time. */
const versionTime = (name: string) => {
  const m = /^v-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d+)Z/.exec(name);
  return m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z` : '';
};

/** Album-cover tiles for recent songs (VAULT and START). */
export function RecentTiles({
  list,
  onOpen,
  onForget,
}: {
  list: RecentSong[];
  onOpen: (r: RecentSong) => void;
  onForget?: (r: RecentSong) => void;
}) {
  return (
    <div className="tiles">
      {list.map((r) => (
        <div key={r.id} className="tile">
          <button
            className="tile-cover"
            style={{ '--c': r.color } as CSSProperties}
            onClick={() => onOpen(r)}
            data-hint={`Open ${r.title} (${r.where === 'google' ? 'Google Drive' : 'this device'}).`}
          >
            <span className="tile-badge">{r.where === 'google' ? 'DRIVE' : 'DEVICE'}</span>
            <span className="tile-title">{r.title}</span>
          </button>
          <div className="tile-meta">
            {r.device} · {when(r.at)}
          </div>
          {onForget && (
            <button
              className="tile-x"
              onClick={() => onForget(r)}
              aria-label={`Remove ${r.title} from recent songs`}
            >
              REMOVE
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
