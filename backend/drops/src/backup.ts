// Encrypted account backup: one opaque blob per signed-in account.
//
//   GET    /v1/backup/meta          {exists, version, bytes, updatedAt}
//   GET    /v1/backup               the blob (octet-stream), with X-Backup-Version / X-Backup-Updated
//   PUT    /v1/backup?base=<n>      replace it; <n> is the version being replaced (0 = none yet)
//   DELETE /v1/backup               remove it
//
// The blob is encrypted in the browser (AES-GCM, key from a passphrase only the player knows), so
// nothing here can read it. The Worker checks only its size and its 4-byte "LLB1" label.

import { Account, RATES, accountFrom, rateLimit } from './guard';
import { CORS, Env, HttpError, json, now } from './util';

export const BACKUP_MAX_BYTES = 6 * 1024 * 1024;
const CHUNK = 900 * 1024;
const MAGIC = [0x4c, 0x4c, 0x42, 0x31]; // "LLB1"

async function signedIn(request: Request, env: Env): Promise<Account> {
  const account = await accountFrom(request, env);
  if (!account) throw new HttpError(401, 'sign in first');
  return account;
}

interface Meta {
  version: number;
  bytes: number;
  chunks: number;
  updated_at: number;
}

const metaOf = (env: Env, id: number) =>
  env.DB.prepare('SELECT version, bytes, chunks, updated_at FROM account_backups WHERE account_id = ?1').bind(id).first<Meta>();

export async function backupMeta(request: Request, env: Env): Promise<Response> {
  const account = await signedIn(request, env);
  const m = await metaOf(env, account.id);
  return json(m ? { exists: true, version: m.version, bytes: m.bytes, updatedAt: m.updated_at } : { exists: false, version: 0, bytes: 0, updatedAt: null });
}

export async function getBackup(request: Request, env: Env): Promise<Response> {
  const account = await signedIn(request, env);
  const m = await metaOf(env, account.id);
  if (!m) throw new HttpError(404, 'no backup yet');
  const rows = await env.DB.prepare('SELECT data FROM account_backup_chunks WHERE account_id = ?1 ORDER BY idx').bind(account.id).all<{ data: ArrayBuffer | number[] }>();
  const parts = rows.results.map((r) => (r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : new Uint8Array(r.data)));
  const total = parts.reduce((n, p) => n + p.length, 0);
  // A write in progress (or a failed one) can leave the pieces short: ask the client to retry.
  if (rows.results.length !== m.chunks || total !== m.bytes) throw new HttpError(503, 'the backup is being written, try again in a moment');
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return new Response(out, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Backup-Version': String(m.version),
      'X-Backup-Updated': String(m.updated_at),
      'Access-Control-Expose-Headers': 'X-Backup-Version, X-Backup-Updated',
      ...CORS,
    },
  });
}

export async function putBackup(request: Request, env: Env, url: URL): Promise<Response> {
  const account = await signedIn(request, env);
  await rateLimit(env, `backup:${account.id}`, RATES.backupPerAccount);
  const base = Number(url.searchParams.get('base'));
  if (!Number.isInteger(base) || base < 0) throw new HttpError(400, 'base must be the version being replaced (0 for none)');
  const declared = Number(request.headers.get('Content-Length') ?? 0);
  if (declared > BACKUP_MAX_BYTES) throw new HttpError(413, 'the backup is too large');
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.length > BACKUP_MAX_BYTES) throw new HttpError(413, 'the backup is too large');
  if (body.length < 32 || MAGIC.some((b, i) => body[i] !== b)) throw new HttpError(400, 'not a Leafline backup');

  const pieces = Math.ceil(body.length / CHUNK);
  const t = now();
  // Claim the new version first. It succeeds only if `base` is still the stored version.
  const claimed = await env.DB.prepare(
    `INSERT INTO account_backups (account_id, version, bytes, chunks, updated_at) VALUES (?1, 1, ?2, ?3, ?4)
     ON CONFLICT (account_id) DO UPDATE SET version = version + 1, bytes = ?2, chunks = ?3, updated_at = ?4
       WHERE account_backups.version = ?5
     RETURNING version`,
  )
    .bind(account.id, body.length, pieces, t, base)
    .first<{ version: number }>();
  if (!claimed || (base === 0 && claimed.version !== 1)) {
    const m = await metaOf(env, account.id);
    return json({ error: 'another device saved a newer backup', version: m?.version ?? 0, updatedAt: m?.updated_at ?? null }, 409);
  }
  const writes = [env.DB.prepare('DELETE FROM account_backup_chunks WHERE account_id = ?1').bind(account.id)];
  for (let i = 0; i < pieces; i++) {
    writes.push(
      env.DB.prepare('INSERT INTO account_backup_chunks (account_id, idx, data) VALUES (?1, ?2, ?3)').bind(account.id, i, body.slice(i * CHUNK, (i + 1) * CHUNK)),
    );
  }
  await env.DB.batch(writes);
  return json({ ok: true, version: claimed.version, updatedAt: t });
}

export async function deleteBackup(request: Request, env: Env): Promise<Response> {
  const account = await signedIn(request, env);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM account_backup_chunks WHERE account_id = ?1').bind(account.id),
    env.DB.prepare('DELETE FROM account_backups WHERE account_id = ?1').bind(account.id),
  ]);
  return json({ ok: true });
}
