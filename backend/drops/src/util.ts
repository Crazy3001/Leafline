// Small shared helpers: the Worker's environment, JSON responses, hashing, time.

export interface Env {
  DB: D1Database;
  /** This Worker's own public origin, e.g. https://leafline-drops.example.workers.dev */
  PUBLIC_URL: string;
  /** Comma-separated URL prefixes the website may be sent back to after sign-in. */
  WEB_RETURN_PREFIXES: string;
  /** Comma-separated Leafline account IDs of moderators (the id /auth/me shows), e.g. "1,7". */
  ADMIN_ACCOUNTS: string;
  /** Turnstile site key: public, handed to clients by GET /v1/config. */
  TURNSTILE_SITE_KEY: string;
  /** Where the reference data comes from (Leafline-data). */
  REF_MONSTERS_URL: string;
  REF_DROPS_URL: string;
  // Secrets (wrangler secret put / .dev.vars):
  TURNSTILE_SECRET: string;
  /** Server secret; keys the daily IP hashes used for rate limits. */
  SESSION_SECRET: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

/** The licence every submission is published under; the client must send it to agree. */
export const SUBMISSION_LICENCE = 'CC-BY-SA-4.0';
export const LICENCE_TEXT = 'CC BY-SA 4.0';
export const ATTRIBUTION = 'Leafline community drop reports (https://crazy3001.github.io/Leafline/)';

export const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...headers },
  });
}

export async function readJson(request: Request, maxBytes = 64 * 1024): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, 'body too large');
  try {
    const body = JSON.parse(text);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new HttpError(400, 'body must be a JSON object');
}

export const now = () => Math.floor(Date.now() / 1000);
export const dayOf = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

export function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of arr) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Base64url(text: string): Promise<string> {
  return base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

export function randomToken(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function isId(x: unknown): x is number {
  return typeof x === 'number' && Number.isInteger(x) && x > 0 && x < 2 ** 31;
}

export function isCount(x: unknown, max: number): x is number {
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max;
}

/** Splits an array into chunks, for D1 batches. */
export function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
