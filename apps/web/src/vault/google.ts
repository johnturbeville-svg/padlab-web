/**
 * Google Drive for VAULT (W11). Sign-in is OAuth 2.0 with PKCE in a popup on Google's own page — PADLAB never
 * sees the password. The one Pages Function (/api/google/*, decision 5) swaps the code for tokens with the
 * client secret and keeps the refresh token in an HttpOnly cookie, so page scripts never hold it.
 * Scope is drive.file only: PADLAB sees just the files it created, in /PADLAB/<folder>.
 */
import { SYNC_FOLDERS, type CloudDrive, type CloudFile, type SyncFolder } from '@padlab/model';
import { isAndroidApp } from '../platform';

/**
 * W17: Google blocks its sign-in page inside app WebViews, and the token exchange needs the hosted Pages
 * Function, so the Android app has no Google Drive until it signs in through Chrome (W17 "Later").
 */
export const GOOGLE_CLIENT_ID: string = isAndroidApp() ? '' : (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '');
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const CONNECTED_KEY = 'padlab.google.connected';
const FOLDERS_KEY = 'padlab.google.folders';

export class GoogleError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const randomString = (n = 48) => b64url(crypto.getRandomValues(new Uint8Array(n)));

let token: { value: string; expires: number } | null = null;
let account: { name: string; email: string } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export const onGoogleChange = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

const readFlag = () => {
  try {
    return localStorage.getItem(CONNECTED_KEY) === '1';
  } catch {
    return false;
  }
};
const writeFlag = (on: boolean) => {
  try {
    if (on) localStorage.setItem(CONNECTED_KEY, '1');
    else {
      localStorage.removeItem(CONNECTED_KEY);
      localStorage.removeItem(FOLDERS_KEY);
    }
  } catch {
    /* private mode */
  }
};

export const googleConfigured = () => !!GOOGLE_CLIENT_ID;
/** Signed in on this device (the cookie may still need a refresh to prove it). */
export const googleConnected = () => readFlag();
export const googleAccount = () => account;

async function post(path: string, body: unknown = {}): Promise<Record<string, unknown>> {
  const r = await fetch(`/api/google/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new GoogleError(String(data.error ?? `Google sign-in failed (${r.status})`), r.status);
  return data;
}

function setToken(data: Record<string, unknown>) {
  token = {
    value: String(data.access_token),
    expires: Date.now() + (Number(data.expires_in) || 3600) * 1000 - 60_000,
  };
}

/** Open Google's sign-in page. Resolves when the person has allowed PADLAB, rejects if they close it. */
export async function signInGoogle(): Promise<void> {
  if (!GOOGLE_CLIENT_ID) throw new GoogleError('Google Drive is not set up for this copy of PADLAB yet.');
  const verifier = randomString(48);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = randomString(16);
  const redirect = `${location.origin}/oauth/google.html`;
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  Object.entries({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirect,
    response_type: 'code',
    scope: SCOPE,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
  }).forEach(([k, v]) => url.searchParams.set(k, v));

  // The popup can't talk back through window.opener (cross-origin isolation cuts it), so the
  // return page posts on a same-origin BroadcastChannel instead.
  const channel = new BroadcastChannel('padlab-oauth');
  const popup = window.open(url.href, 'padlab-google', 'popup,width=520,height=680');
  if (!popup) {
    channel.close();
    throw new GoogleError('The sign-in window was blocked. Allow pop-ups for PADLAB and try again.');
  }
  const code = await new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(
      () => finish(new GoogleError('Sign-in took too long. Try again.')),
      5 * 60_000,
    );
    const finish = (err?: Error, code?: string) => {
      clearTimeout(timeout);
      channel.close();
      if (err) reject(err);
      else resolve(code!);
    };
    channel.onmessage = (
      e: MessageEvent<{ provider: string; code?: string; state?: string; error?: string }>,
    ) => {
      if (e.data?.provider !== 'google') return;
      if (e.data.state !== state) return finish(new GoogleError('Sign-in did not match. Try again.'));
      if (e.data.error || !e.data.code)
        return finish(
          new GoogleError(
            e.data.error === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in failed.',
          ),
        );
      finish(undefined, e.data.code);
    };
  });
  setToken(await post('token', { code, verifier, redirect_uri: redirect }));
  writeFlag(true);
  await loadAccount();
  emit();
}

async function accessToken(force = false): Promise<string> {
  if (!force && token && token.expires > Date.now()) return token.value;
  try {
    setToken(await post('refresh'));
    return token!.value;
  } catch (e) {
    if (e instanceof GoogleError && (e.status === 401 || e.status === 400)) {
      token = null;
      account = null;
      writeFlag(false);
      emit();
      throw new GoogleError('Google Drive needs you to sign in again.', 401);
    }
    throw e;
  }
}

/** Check the saved sign-in still works (called when VAULT opens). */
export async function resumeGoogle(): Promise<boolean> {
  if (!readFlag() || !GOOGLE_CLIENT_ID) return false;
  try {
    await accessToken();
    if (!account) await loadAccount();
    emit();
    return true;
  } catch {
    return false;
  }
}

/** Disconnect removes the tokens: Google revokes them and the cookie is cleared. */
export async function disconnectGoogle() {
  try {
    await post('disconnect');
  } finally {
    token = null;
    account = null;
    writeFlag(false);
    emit();
  }
}

async function api(url: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const t = await accessToken();
  const r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${t}` } });
  if (r.status === 401 && retry) {
    await accessToken(true);
    return api(url, init, false);
  }
  if (!r.ok && r.status !== 404) {
    const msg = ((await r.json().catch(() => null)) as { error?: { message?: string } } | null)?.error
      ?.message;
    throw new GoogleError(msg ?? `Google Drive answered ${r.status}`, r.status);
  }
  return r;
}

async function loadAccount() {
  const r = await api(`${API}/about?fields=user(displayName,emailAddress)`);
  const u = ((await r.json()) as { user?: { displayName?: string; emailAddress?: string } }).user;
  account = { name: u?.displayName ?? 'Google account', email: u?.emailAddress ?? '' };
}

const FIELDS = 'id,name,modifiedTime,size,version,trashed';
type DriveFile = {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
  version?: string;
  trashed?: boolean;
};
const toCloud = (f: DriveFile): CloudFile => ({
  id: f.id,
  name: f.name,
  modified: f.modifiedTime,
  size: f.size ? Number(f.size) : undefined,
  version: f.version ?? f.modifiedTime,
});
const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** Drive implementation of VAULT's CloudDrive (/PADLAB/<folder> in My Drive). */
export class GoogleDrive implements CloudDrive {
  readonly provider = 'google';
  private folders: Partial<Record<SyncFolder | 'root', string>> = (() => {
    try {
      return JSON.parse(localStorage.getItem(FOLDERS_KEY) ?? '{}') as Record<string, string>;
    } catch {
      return {};
    }
  })();

  private async findOrCreate(name: string, parent: string): Promise<string> {
    const query = `name='${q(name)}' and mimeType='${FOLDER_MIME}' and '${parent}' in parents and trashed=false`;
    const r = await api(`${API}/files?q=${encodeURIComponent(query)}&fields=files(id)&pageSize=1`);
    const found = ((await r.json()) as { files: { id: string }[] }).files[0];
    if (found) return found.id;
    const c = await api(`${API}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent] }),
    });
    return ((await c.json()) as { id: string }).id;
  }

  /** /PADLAB and its folders are made on first use (only the ones PADLAB needs). */
  async folderId(folder: SyncFolder): Promise<string> {
    const cached = this.folders[folder];
    if (cached) {
      const r = await api(`${API}/files/${cached}?fields=id,trashed`);
      if (r.ok && !((await r.json()) as { trashed?: boolean }).trashed) return cached;
      this.folders = {};
    }
    this.folders.root ??= await this.findOrCreate('PADLAB', 'root');
    const id = await this.findOrCreate(folder, this.folders.root);
    this.folders[folder] = id;
    try {
      localStorage.setItem(FOLDERS_KEY, JSON.stringify(this.folders));
    } catch {
      /* fine */
    }
    return id;
  }

  async list(folder: SyncFolder): Promise<CloudFile[]> {
    const id = await this.folderId(folder);
    const query = `'${id}' in parents and trashed=false and mimeType!='${FOLDER_MIME}'`;
    const r = await api(
      `${API}/files?q=${encodeURIComponent(query)}&fields=files(${FIELDS})&orderBy=modifiedTime desc&pageSize=200`,
    );
    return ((await r.json()) as { files: DriveFile[] }).files.map(toCloud);
  }

  async get(id: string): Promise<CloudFile | null> {
    const r = await api(`${API}/files/${id}?fields=${FIELDS}`);
    if (r.status === 404) return null;
    const f = (await r.json()) as DriveFile;
    return f.trashed ? null : toCloud(f);
  }

  async download(id: string): Promise<Uint8Array> {
    const r = await api(`${API}/files/${id}?alt=media`);
    if (r.status === 404) throw new GoogleError('That file is no longer in Google Drive.', 404);
    return new Uint8Array(await r.arrayBuffer());
  }

  async create(folder: SyncFolder, name: string, bytes: Uint8Array, mime: string): Promise<CloudFile> {
    const parent = await this.folderId(folder);
    const boundary = `padlab${randomString(12)}`;
    const meta = JSON.stringify({ name, parents: [parent], mimeType: mime });
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
      `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
      bytes as Uint8Array<ArrayBuffer>,
      `\r\n--${boundary}--`,
    ]);
    const r = await api(`${UPLOAD}/files?uploadType=multipart&fields=${FIELDS}`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    return toCloud((await r.json()) as DriveFile);
  }

  async update(id: string, bytes: Uint8Array, mime: string): Promise<CloudFile> {
    const r = await api(`${UPLOAD}/files/${id}?uploadType=media&fields=${FIELDS}`, {
      method: 'PATCH',
      headers: { 'Content-Type': mime },
      body: bytes as Uint8Array<ArrayBuffer>,
    });
    if (r.status === 404) throw new GoogleError('That file is no longer in Google Drive.', 404);
    return toCloud((await r.json()) as DriveFile);
  }
}

export const googleDrive = new GoogleDrive();
export { SYNC_FOLDERS };
