import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { handleGoogle } from './server/google-oauth';
import { serviceWorker } from './server/sw-plugin';

// Cross-origin isolation (decision 5): needed for SharedArrayBuffer between the UI and the audio
// thread. The same two headers are set for production in public/_headers (Cloudflare Pages).
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/** Serves the locally built sound library (pnpm soundlib → sound-library/) at /sounds/ in dev and preview. */
function soundLibrary(): Plugin {
  const dir = resolve(import.meta.dirname, '../../sound-library');
  const handler: Connect.NextHandleFunction = (req, res, next) => {
    if (!req.url?.startsWith('/sounds/')) return next();
    const name = decodeURIComponent(req.url.slice('/sounds/'.length).split('?')[0] ?? '');
    const file = join(dir, name);
    if (!name || name.includes('..') || !existsSync(file)) {
      res.statusCode = 404;
      res.end('Sound library not built yet. Run: pnpm soundlib');
      return;
    }
    res.setHeader('Content-Type', name.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    res.setHeader('Content-Length', String(statSync(file).size));
    res.setHeader(
      'Cache-Control',
      name.endsWith('.json') ? 'no-cache' : 'public, max-age=31536000, immutable',
    );
    createReadStream(file).pipe(res);
  };
  return {
    name: 'padlab-sound-library',
    configureServer: (s) => void s.middlewares.use(handler),
    configurePreviewServer: (s) => void s.middlewares.use(handler),
  };
}

/**
 * Runs the Google sign-in Pages Function (server/google-oauth.ts) inside `pnpm dev` and `pnpm preview`.
 * Put VITE_GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in apps/web/.env.local (never committed).
 */
function googleApi(env: Record<string, string>): Plugin {
  const handler: Connect.NextHandleFunction = (req, res, next) => {
    const m = /^\/api\/google\/([a-z]+)/.exec(req.url ?? '');
    if (!m) return next();
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const host = req.headers.host ?? 'localhost';
      const request = new Request(`http://${host}${req.url}`, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
      });
      void handleGoogle(m[1]!, request, {
        GOOGLE_CLIENT_ID: env.VITE_GOOGLE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET,
      }).then(async (r) => {
        res.statusCode = r.status;
        r.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(Buffer.from(await r.arrayBuffer()));
      });
    });
  };
  return {
    name: 'padlab-google-api',
    configureServer: (s) => void s.middlewares.use(handler),
    configurePreviewServer: (s) => void s.middlewares.use(handler),
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), soundLibrary(), googleApi(loadEnv(mode, import.meta.dirname, '')), serviceWorker()],
  server: { headers: isolation },
  preview: { headers: isolation },
  worker: { format: 'es' },
  build: { target: 'es2022' },
}));
