/** Cloudflare Pages Function: /api/google/token | refresh | disconnect (see server/google-oauth.ts). */
import { handleGoogle, type GoogleEnv } from '../../../server/google-oauth';

export const onRequest = (ctx: { request: Request; env: GoogleEnv; params: { action: string } }) =>
  handleGoogle(ctx.params.action, ctx.request, ctx.env);
