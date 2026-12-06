// Leafline community drop lists: the Worker's routes.
//
//   GET    /v1/health
//   GET    /v1/config                       public client config (Turnstile site key)
//   GET    /v1/totals/index                 published totals: which maps and monsters have any
//   GET    /v1/totals/maps/:id              published totals for one map
//   GET    /v1/totals/monsters/:id          published totals for one monster
//   POST   /v1/map-sessions                 one shared session (Turnstile + install, or signed in)
//   PUT    /v1/monster-reports              set a manual monster+item mark (signed in)
//   DELETE /v1/monster-reports?monsterId=&itemId=   take it back (signed in)
//   GET    /v1/monster-reports/mine         the account's own marks (signed in)
//   GET    /v1/backup/meta          the account's encrypted records backup: its version and size (signed in)
//   GET    /v1/backup               the encrypted blob
//   PUT    /v1/backup?base=<n>      replace it (n = the version being replaced)
//   DELETE /v1/backup               remove it
//   GET    /auth/:provider/start            sign in (discord | google), back to a loopback address
//   GET    /auth/:provider/callback
//   POST   /auth/exchange                   one-time code + verifier -> bearer token
//   POST   /auth/logout
//   GET    /auth/me
//   *      /v1/admin/...                    moderation (moderators only)

import { backupMeta, deleteBackup, getBackup, putBackup } from './backup';
import { moderation } from './moderation';
import { exchange, finishSignIn, logout, me, startSignIn } from './oauth';
import { deleteMonsterReport, myMonsterReports, postMapSession, putMonsterReport } from './reports';
import { scheduledJob } from './totals';
import { CORS, Env, HttpError, json } from './util';

async function published(env: Env, key: string, emptyKind: string, id: number | null): Promise<Response> {
  const row = await env.DB.prepare('SELECT json FROM published WHERE key = ?1').bind(key).first<{ json: string }>();
  const headers = { 'Cache-Control': 'public, max-age=600' };
  if (row) return new Response(row.json, { headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...headers } });
  // Nothing reported yet: an empty document, so clients need no special case.
  return json({ schema: 1, kind: emptyKind, id, updatedAt: null, items: [] }, 200, headers);
}

export async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const method = request.method;
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  const [top, second, third, fourth] = parts;
  if (top === 'v1') {
    if (second === 'health' && method === 'GET') return json({ ok: true });
    if (second === 'config' && method === 'GET') return json({ turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? '' });
    if (second === 'totals' && method === 'GET') {
      if (third === 'index' && !fourth) return published(env, 'index', 'index', null);
      const id = Number(fourth);
      if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'not found');
      if (third === 'maps') return published(env, `map/${id}`, 'map', id);
      if (third === 'monsters') return published(env, `monster/${id}`, 'monster', id);
    }
    if (second === 'map-sessions' && !third && method === 'POST') return postMapSession(request, env);
    if (second === 'monster-reports') {
      if (!third && method === 'PUT') return putMonsterReport(request, env);
      if (!third && method === 'DELETE') return deleteMonsterReport(request, env, url);
      if (third === 'mine' && method === 'GET') return myMonsterReports(request, env);
    }
    if (second === 'backup') {
      if (third === 'meta' && method === 'GET') return backupMeta(request, env);
      if (!third && method === 'GET') return getBackup(request, env);
      if (!third && method === 'PUT') return putBackup(request, env, url);
      if (!third && method === 'DELETE') return deleteBackup(request, env);
    }
    if (second === 'admin') return moderation(request, env, url, parts.slice(2));
  }
  if (top === 'auth') {
    if (third === 'start' && method === 'GET') return startSignIn(request, env, second, url);
    if (third === 'callback' && method === 'GET') return finishSignIn(request, env, second, url);
    if (second === 'exchange' && method === 'POST') return exchange(request, env);
    if (second === 'logout' && method === 'POST') return logout(request, env);
    if (second === 'me' && method === 'GET') return me(request, env);
  }
  throw new HttpError(404, 'not found');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'server error' }, 500);
    }
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(scheduledJob(env).then((r) => console.log('totals', JSON.stringify(r))));
  },
} satisfies ExportedHandler<Env>;
