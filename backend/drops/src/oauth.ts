// Sign-in with Discord or Google, for the desktop app (loopback) and the website.
//
// 1. The app picks a random verifier, listens on http://127.0.0.1:<port>/..., and opens the
//    browser at /auth/<provider>/start?return_to=<loopback>&state=<its state>&challenge=<S256 of verifier>.
// 2. The player signs in at the provider, which calls back /auth/<provider>/callback.
// 3. The Worker sends the browser to return_to?code=<one-time code>&state=<its state>.
// 4. The app POSTs /auth/exchange {code, verifier} and gets a bearer token.
// The token itself never appears in a URL, and a stolen code is useless without the verifier.

import { RATES, accountFrom, ipKey, isAdmin, rateLimit } from './guard';
import { Env, HttpError, json, now, randomToken, readJson, sha256Base64url, sha256Hex } from './util';

const FLOW_TTL = 15 * 60;
const CODE_TTL = 2 * 60;
export const TOKEN_TTL = 90 * 86400;

type Provider = 'discord' | 'google';

const PROVIDERS: Record<Provider, { authorize: string; token: string; scope: string }> = {
  discord: {
    authorize: 'https://discord.com/oauth2/authorize',
    token: 'https://discord.com/api/oauth2/token',
    scope: 'identify',
  },
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid',
  },
};

function provider(name: string): Provider {
  if (name === 'discord' || name === 'google') return name;
  throw new HttpError(404, 'unknown sign-in provider');
}

function credentials(env: Env, p: Provider): { id: string; secret: string } {
  const id = p === 'discord' ? env.DISCORD_CLIENT_ID : env.GOOGLE_CLIENT_ID;
  const secret = p === 'discord' ? env.DISCORD_CLIENT_SECRET : env.GOOGLE_CLIENT_SECRET;
  if (!id || !secret) throw new HttpError(503, `${p} sign-in is not set up on this server`);
  return { id, secret };
}

const callbackUrl = (env: Env, p: Provider) => `${env.PUBLIC_URL.replace(/\/$/, '')}/auth/${p}/callback`;

/**
 * Where a sign-in may send the browser back: a loopback address the app listens on
 * (RFC 8252: http, 127.0.0.1 / [::1] / localhost, any port) or one of the website's prefixes.
 */
export function allowedReturn(env: Env, returnTo: string): boolean {
  let url: URL;
  try {
    url = new URL(returnTo);
  } catch {
    return false;
  }
  if (url.username || url.password || url.hash) return false;
  if (url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)) {
    const port = Number(url.port);
    return Number.isInteger(port) && port >= 1024 && port <= 65535;
  }
  const prefixes = (env.WEB_RETURN_PREFIXES ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return url.protocol === 'https:' && prefixes.some((p) => returnTo.startsWith(p));
}

/** GET /auth/:provider/start */
export async function startSignIn(request: Request, env: Env, name: string, url: URL): Promise<Response> {
  const p = provider(name);
  await rateLimit(env, await ipKey(request, env), RATES.authPerIp);
  const returnTo = url.searchParams.get('return_to') ?? '';
  const clientState = url.searchParams.get('state') ?? '';
  const challenge = url.searchParams.get('challenge') ?? '';
  if (!allowedReturn(env, returnTo)) throw new HttpError(400, 'return_to must be a loopback address or the Leafline website');
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(clientState)) throw new HttpError(400, 'bad state');
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) throw new HttpError(400, 'challenge must be the S256 of a verifier');
  const { id } = credentials(env, p);
  const state = randomToken(24);
  await env.DB.prepare(
    `INSERT INTO oauth_flows (state, provider, return_to, client_state, client_challenge, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
  )
    .bind(state, p, returnTo, clientState, challenge, now())
    .run();
  const auth = new URL(PROVIDERS[p].authorize);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('client_id', id);
  auth.searchParams.set('redirect_uri', callbackUrl(env, p));
  auth.searchParams.set('scope', PROVIDERS[p].scope);
  auth.searchParams.set('state', state);
  if (p === 'google') auth.searchParams.set('prompt', 'select_account');
  if (p === 'discord') auth.searchParams.set('prompt', 'none');
  return Response.redirect(auth.toString(), 302);
}

/** Reads the provider's stable user ID after the code exchange. */
async function providerSubject(env: Env, p: Provider, code: string): Promise<string> {
  const { id, secret } = credentials(env, p);
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: callbackUrl(env, p),
    client_id: id,
    client_secret: secret,
  });
  const res = await fetch(PROVIDERS[p].token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form,
  });
  if (!res.ok) throw new HttpError(502, `${p} refused the sign-in`);
  const token = (await res.json()) as { access_token?: string; id_token?: string };
  if (p === 'discord') {
    const me = await fetch('https://discord.com/api/users/@me', { headers: { Authorization: `Bearer ${token.access_token}` } });
    if (!me.ok) throw new HttpError(502, 'discord did not say who signed in');
    const user = (await me.json()) as { id?: string };
    if (!user.id) throw new HttpError(502, 'discord did not say who signed in');
    return user.id;
  }
  // Google: the ID token came straight from Google's token endpoint over TLS, so its claims can
  // be read without checking the signature (OpenID Connect Core 3.1.3.7).
  const payload = token.id_token?.split('.')[1];
  if (!payload) throw new HttpError(502, 'google did not say who signed in');
  const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: string; aud?: string };
  if (!claims.sub || claims.aud !== id) throw new HttpError(502, 'google did not say who signed in');
  return claims.sub;
}

/** GET /auth/:provider/callback */
export async function finishSignIn(request: Request, env: Env, name: string, url: URL): Promise<Response> {
  const p = provider(name);
  const state = url.searchParams.get('state') ?? '';
  const flow = await env.DB.prepare(
    `DELETE FROM oauth_flows WHERE state = ?1 AND provider = ?2 AND created_at > ?3
     RETURNING return_to, client_state, client_challenge`,
  )
    .bind(state, p, now() - FLOW_TTL)
    .first<{ return_to: string; client_state: string; client_challenge: string }>();
  if (!flow) throw new HttpError(400, 'this sign-in has expired; start again from Leafline');
  const back = new URL(flow.return_to);
  back.searchParams.set('state', flow.client_state);
  const code = url.searchParams.get('code');
  if (!code) {
    back.searchParams.set('error', 'cancelled');
    return Response.redirect(back.toString(), 302);
  }
  const subject = await providerSubject(env, p, code);
  const t = now();
  const account = await env.DB.prepare(
    `INSERT INTO accounts (provider, subject, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?3)
     ON CONFLICT (provider, subject) DO UPDATE SET last_seen_at = ?3
     RETURNING id`,
  )
    .bind(p, subject, t)
    .first<{ id: number }>();
  const oneTime = randomToken(24);
  await env.DB.prepare('INSERT INTO oauth_codes (code_hash, account_id, client_challenge, expires_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(await sha256Hex(oneTime), account!.id, flow.client_challenge, t + CODE_TTL)
    .run();
  back.searchParams.set('code', oneTime);
  return Response.redirect(back.toString(), 302);
}

/** POST /auth/exchange {code, verifier} -> {token, expiresAt} */
export async function exchange(request: Request, env: Env): Promise<Response> {
  await rateLimit(env, await ipKey(request, env), RATES.authPerIp);
  const body = await readJson(request, 2048);
  const { code, verifier } = body;
  if (typeof code !== 'string' || typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
    throw new HttpError(400, 'bad code or verifier');
  }
  const t = now();
  const row = await env.DB.prepare(
    'DELETE FROM oauth_codes WHERE code_hash = ?1 AND expires_at > ?2 RETURNING account_id, client_challenge',
  )
    .bind(await sha256Hex(code), t)
    .first<{ account_id: number; client_challenge: string }>();
  if (!row || (await sha256Base64url(verifier)) !== row.client_challenge) throw new HttpError(400, 'code expired or not yours');
  const token = randomToken(32);
  await env.DB.prepare('INSERT INTO auth_sessions (token_hash, account_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(await sha256Hex(token), row.account_id, t, t + TOKEN_TTL)
    .run();
  return json({ token, expiresAt: t + TOKEN_TTL });
}

/** POST /auth/logout */
export async function logout(request: Request, env: Env): Promise<Response> {
  const header = request.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (token) await env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash = ?1').bind(await sha256Hex(token)).run();
  return json({ ok: true });
}

/** GET /auth/me */
export async function me(request: Request, env: Env): Promise<Response> {
  const account = await accountFrom(request, env);
  if (!account) throw new HttpError(401, 'not signed in');
  // `admin` lets the website show the moderation page; every admin endpoint still checks for itself.
  return json({ id: account.id, provider: account.provider, admin: isAdmin(env, account) });
}
