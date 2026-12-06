// Who is asking, and whether they may: rate limits, Turnstile, bearer tokens, bans, admins.

import { Env, HttpError, dayOf, now, sha256Hex } from './util';

/** Requests allowed per window, by action. */
export const RATES = {
  mapSessionPerIp: { limit: 30, window: 3600 },
  mapSessionPerInstall: { limit: 60, window: 86400 },
  mapSessionPerAccount: { limit: 60, window: 86400 },
  monsterReportPerAccount: { limit: 120, window: 3600 },
  authPerIp: { limit: 30, window: 3600 },
  backupPerAccount: { limit: 200, window: 86400 },
  adminPerAccount: { limit: 600, window: 3600 },
} as const;

/** Rate-limit rows (and so the hashed IPs in their keys) are deleted after this. */
export const RATE_ROW_TTL = 3 * 86400;

/**
 * A salted hash of the caller's IP. The salt includes the day, so the same IP hashes
 * differently each day and nothing links one day's rows to the next.
 */
export async function ipKey(request: Request, env: Env): Promise<string> {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  const hash = await sha256Hex(`${env.SESSION_SECRET}|${dayOf(now())}|${ip}`);
  return `ip:${hash.slice(0, 32)}`;
}

/** Counts one request against `key`; throws 429 once over the limit. */
export async function rateLimit(env: Env, key: string, rule: { limit: number; window: number }): Promise<void> {
  const t = now();
  const windowStart = t - (t % rule.window);
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count, expires_at) VALUES (?1, ?2, 1, ?3)
     ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1
     RETURNING count`,
  )
    .bind(key, windowStart, windowStart + Math.max(rule.window, RATE_ROW_TTL))
    .first<{ count: number }>();
  if (row && row.count > rule.limit) throw new HttpError(429, 'too many requests, try again later');
}

/** Checks a Turnstile token with Cloudflare. */
export async function verifyTurnstile(env: Env, token: unknown, request: Request): Promise<boolean> {
  if (typeof token !== 'string' || token.length === 0 || token.length > 4096) return false;
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', token);
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) form.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  if (!res.ok) return false;
  const out = (await res.json()) as { success?: boolean };
  return out.success === true;
}

export interface Account {
  id: number;
  provider: string;
  subject: string;
}

/** The signed-in account behind a bearer token, or null if there is none or it has expired. */
export async function accountFrom(request: Request, env: Env): Promise<Account | null> {
  const header = request.headers.get('Authorization') ?? '';
  const match = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(header);
  if (!match) return null;
  const tokenHash = await sha256Hex(match[1]);
  return env.DB.prepare(
    `SELECT a.id, a.provider, a.subject FROM auth_sessions s JOIN accounts a ON a.id = s.account_id
     WHERE s.token_hash = ?1 AND s.expires_at > ?2`,
  )
    .bind(tokenHash, now())
    .first<Account>();
}

export async function requireAccount(request: Request, env: Env): Promise<Account> {
  const account = await accountFrom(request, env);
  if (!account) throw new HttpError(401, 'sign in first');
  if (await isBanned(env, 'account', String(account.id))) throw new HttpError(403, 'this account may not report');
  return account;
}

export function isAdmin(env: Env, account: Account): boolean {
  const admins = (env.ADMIN_ACCOUNTS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return admins.includes(String(account.id));
}

export async function requireAdmin(request: Request, env: Env): Promise<Account> {
  const account = await accountFrom(request, env);
  if (!account || !isAdmin(env, account)) throw new HttpError(403, 'moderators only');
  await rateLimit(env, `admin:${account.id}`, RATES.adminPerAccount);
  return account;
}

export async function isBanned(env: Env, kind: 'install' | 'account', subject: string): Promise<boolean> {
  const row = await env.DB.prepare('SELECT 1 AS x FROM bans WHERE kind = ?1 AND subject = ?2')
    .bind(kind, subject)
    .first();
  return row !== null;
}
