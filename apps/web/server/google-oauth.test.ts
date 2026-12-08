import { describe, expect, it } from 'vitest';
import { handleGoogle } from './google-oauth';

const env = { GOOGLE_CLIENT_ID: 'id.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'shh' };
const ORIGIN = 'https://padlab.example';

function fakeGoogle(answer: Record<string, unknown>, ok = true) {
  const calls: { url: string; body: string }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: String(init?.body ?? '') });
    return new Response(JSON.stringify(answer), { status: ok ? 200 : 400 });
  }) as typeof fetch;
  return { f, calls };
}
const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/google/${path}`, {
    method: 'POST',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

describe('Google sign-in function', () => {
  it('swaps the code for tokens and keeps the refresh token in an HttpOnly cookie', async () => {
    const g = fakeGoogle({ access_token: 'at', expires_in: 3599, refresh_token: 'rt' });
    const r = await handleGoogle(
      'token',
      post('token', { code: 'c', verifier: 'v', redirect_uri: `${ORIGIN}/oauth/google.html` }),
      env,
      g.f,
    );
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ access_token: 'at', expires_in: 3599 });
    const cookie = r.headers.get('Set-Cookie')!;
    expect(cookie).toMatch(/^padlab_gr=rt;/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(g.calls[0]!.body).toContain('client_secret=shh');
    expect(g.calls[0]!.body).toContain('code_verifier=v');
  });
  it('refuses another site and a wrong return address', async () => {
    const g = fakeGoogle({});
    expect(
      (await handleGoogle('token', post('token', {}, { Origin: 'https://evil.example' }), env, g.f)).status,
    ).toBe(403);
    const bad = post('token', { code: 'c', verifier: 'v', redirect_uri: 'https://evil.example/cb' });
    expect((await handleGoogle('token', bad, env, g.f)).status).toBe(400);
    expect(g.calls).toHaveLength(0);
  });
  it('refreshes from the cookie, and asks to sign in again when Google says no', async () => {
    const ok = fakeGoogle({ access_token: 'at2', expires_in: 3600 });
    const r = await handleGoogle('refresh', post('refresh', {}, { Cookie: 'x=1; padlab_gr=rt' }), env, ok.f);
    expect(await r.json()).toEqual({ access_token: 'at2', expires_in: 3600 });
    expect(ok.calls[0]!.body).toContain('refresh_token=rt');
    const no = fakeGoogle({ error: 'invalid_grant' }, false);
    const r2 = await handleGoogle('refresh', post('refresh', {}, { Cookie: 'padlab_gr=rt' }), env, no.f);
    expect(r2.status).toBe(401);
    expect(r2.headers.get('Set-Cookie')).toMatch(/Max-Age=0/);
    expect((await handleGoogle('refresh', post('refresh'), env, ok.f)).status).toBe(401);
  });
  it('disconnect revokes the token at Google and clears the cookie', async () => {
    const g = fakeGoogle({});
    const r = await handleGoogle('disconnect', post('disconnect', {}, { Cookie: 'padlab_gr=rt' }), env, g.f);
    expect(r.status).toBe(200);
    expect(g.calls[0]!.url).toMatch(/oauth2\.googleapis\.com\/revoke\?token=rt/);
    expect(r.headers.get('Set-Cookie')).toMatch(/Max-Age=0/);
  });
  it('says plainly when the server is not set up', async () => {
    const r = await handleGoogle('refresh', post('refresh'), {});
    expect(r.status).toBe(503);
  });
});
