/**
 * The one server piece of PADLAB.Web (decision 5): swaps Google's sign-in code for tokens using the client
 * secret, which must never reach the browser. The refresh token stays in an HttpOnly cookie scoped to
 * /api/google, so page scripts never see it. Runs as a Cloudflare Pages Function (functions/api/google)
 * and, in `pnpm dev` / `pnpm preview`, as Vite middleware.
 *
 * Routes (POST only, same origin only):
 *   /api/google/token       { code, verifier, redirect_uri } → { access_token, expires_in } + cookie
 *   /api/google/refresh     (cookie)                        → { access_token, expires_in }
 *   /api/google/disconnect  (cookie)                        → revokes at Google, clears the cookie
 */
export interface GoogleEnv {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

const COOKIE = 'padlab_gr';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });

const setCookie = (value: string, maxAge: number) =>
  `${COOKIE}=${encodeURIComponent(value)}; Path=/api/google; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

function readCookie(req: Request): string | null {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.get('Cookie') ?? '');
  return m ? decodeURIComponent(m[1]!) : null;
}

export async function handleGoogle(
  action: string,
  req: Request,
  env: GoogleEnv,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const self = new URL(req.url).origin;
  const origin = req.headers.get('Origin');
  if (origin && origin !== self) return json(403, { error: 'Wrong origin' });
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET)
    return json(503, {
      error: 'Google Drive is not set up on the server yet (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).',
    });

  const google = async (params: Record<string, string>) => {
    const r = await fetcher(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID!,
        client_secret: env.GOOGLE_CLIENT_SECRET!,
        ...params,
      }),
    });
    return { ok: r.ok, data: (await r.json().catch(() => ({}))) as Record<string, string | number> };
  };

  if (action === 'token') {
    const body = (await req.json().catch(() => ({}))) as {
      code?: string;
      verifier?: string;
      redirect_uri?: string;
    };
    if (!body.code || !body.verifier) return json(400, { error: 'Missing sign-in code' });
    if (body.redirect_uri !== `${self}/oauth/google.html`)
      return json(400, { error: 'Wrong return address' });
    const { ok, data } = await google({
      grant_type: 'authorization_code',
      code: body.code,
      code_verifier: body.verifier,
      redirect_uri: body.redirect_uri,
    });
    if (!ok) return json(400, { error: 'Google did not accept the sign-in. Try again.' });
    const headers: Record<string, string> = {};
    if (data.refresh_token) headers['Set-Cookie'] = setCookie(String(data.refresh_token), 180 * 24 * 3600);
    return json(200, { access_token: data.access_token, expires_in: data.expires_in }, headers);
  }

  if (action === 'refresh') {
    const rt = readCookie(req);
    if (!rt) return json(401, { error: 'Not signed in' });
    const { ok, data } = await google({ grant_type: 'refresh_token', refresh_token: rt });
    if (!ok)
      return json(
        401,
        { error: 'Google Drive needs you to sign in again.' },
        { 'Set-Cookie': setCookie('', 0) },
      );
    return json(200, { access_token: data.access_token, expires_in: data.expires_in });
  }

  if (action === 'disconnect') {
    const rt = readCookie(req);
    if (rt)
      await fetcher(`${REVOKE_URL}?token=${encodeURIComponent(rt)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      }).catch(() => undefined);
    return json(200, { ok: true }, { 'Set-Cookie': setCookie('', 0) });
  }

  return json(404, { error: 'Unknown action' });
}
