// Typed client for the community drop lists backend (backend/drops). A stub for now: nothing in the
// app or website calls it yet. The UI and the opt-in come in later sessions.
//
// Sharing must stay off until the player turns it on, and the Privacy page (Settings #privacy) must say
// what it sends before it does. Reading the public totals sends nothing about the player.
//
// Privacy (CLAUDE.md hard rule): a shared session carries only item, map, count, kills, session
// length and client version, anonymous or signed in. Never the character name, chat or pictures.
//
// Map names: the loot tally keys maps by "street : name" (MapLoot.map). Resolve each to its numeric
// map ID with the map data before sending; leave out a map that cannot be resolved.

/** Where the Worker answers. For local `wrangler dev`, use http://127.0.0.1:8787. */
export const DROPS_API = 'https://leafline-drops.leaflinemsc.workers.dev';

/** Show this wherever the community totals are shown. */
export const DROPS_ATTRIBUTION = 'Leafline community drop reports, CC BY-SA 4.0';

/** Sharing reports is opt-in: the setting that turns it on must default to this. */
export const DROPS_SHARING_DEFAULT = false;

/** Every submission is shared under this licence; the server refuses one without it. */
export const DROPS_LICENCE = 'CC-BY-SA-4.0';

export interface MapSessionItem {
  itemId: number;
  count: number;
}

export interface MapSessionMap {
  mapId: number;
  kills: number;
  items: MapSessionItem[];
}

/** One play session, sent once when it ends. Repeats of the same sessionId count once. */
export interface MapSessionBatch {
  /** 8–64 of A-Z a-z 0-9 _ -, random per session. */
  sessionId: string;
  clientVersion: string;
  seconds: number;
  maps: MapSessionMap[];
}

/** Anonymous sending: a random secret kept by the install (its ID is the secret's SHA-256), plus a Turnstile token. */
export interface AnonymousSender {
  installSecret: string;
  turnstileToken: string;
}

export type Sender = AnonymousSender | { token: string };

export type DropStatus = 'confirmed' | 'reported';

export interface MapItemTotal {
  itemId: number;
  status: DropStatus;
  seenSessions: number;
  totalSessions: number;
  /** Weighted share of sessions that saw the item, 0–100. */
  seenPercent: number;
  /** About one per this many kills, or null when unknown. */
  perKills: number | null;
  quantity: number;
  reporters: number;
  days: number;
  inDropTable: boolean;
}

export interface MonsterItemTotal {
  itemId: number;
  status: DropStatus;
  reporters: number;
  days: number;
  inDropTable: boolean;
}

interface PublishedHeader {
  schema: 1;
  id: number;
  /** Unix seconds, or null when nothing has been published yet. */
  updatedAt: number | null;
  licence?: string;
  attribution?: string;
}

export interface MapTotals extends PublishedHeader {
  kind: 'map';
  sessions?: number;
  reporters?: number;
  kills?: number;
  items: MapItemTotal[];
}

export interface MonsterTotals extends PublishedHeader {
  kind: 'monster';
  items: MonsterItemTotal[];
}

export interface MonsterReport {
  monsterId: number;
  itemId: number;
  mapId: number | null;
  day: string;
}

export class DropsApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}, token?: string, base = DROPS_API): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(`${base}${path}`, { ...init, headers });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new DropsApiError(res.status, body.error ?? `HTTP ${res.status}`);
  return body as T;
}

/** Send one finished session. The answer is the same whether or not the server counted it. */
export function postMapSession(batch: MapSessionBatch, sender: Sender): Promise<{ received: true; duplicate: boolean }> {
  const token = 'token' in sender ? sender.token : undefined;
  const who = 'token' in sender ? {} : sender;
  return call('/v1/map-sessions', { method: 'POST', body: JSON.stringify({ licence: DROPS_LICENCE, ...batch, ...who }) }, token);
}

/** Mark "this monster dropped this item" (signed in). Setting it again changes nothing. */
export function setMonsterReport(token: string, monsterId: number, itemId: number, mapId?: number): Promise<{ ok: true }> {
  return call('/v1/monster-reports', { method: 'PUT', body: JSON.stringify({ licence: DROPS_LICENCE, monsterId, itemId, mapId }) }, token);
}

export function takeBackMonsterReport(token: string, monsterId: number, itemId: number): Promise<{ ok: true; removed: boolean }> {
  return call(`/v1/monster-reports?monsterId=${monsterId}&itemId=${itemId}`, { method: 'DELETE' }, token);
}

export async function myMonsterReports(token: string): Promise<MonsterReport[]> {
  return (await call<{ reports: MonsterReport[] }>('/v1/monster-reports/mine', {}, token)).reports;
}

/** Public settings from the Worker: the Turnstile site key to render the widget with. */
export function fetchConfig(): Promise<{ turnstileSiteKey: string }> {
  return call('/v1/config');
}

export function fetchMapTotals(mapId: number): Promise<MapTotals> {
  return call(`/v1/totals/maps/${mapId}`);
}

export function fetchMonsterTotals(monsterId: number): Promise<MonsterTotals> {
  return call(`/v1/totals/monsters/${monsterId}`);
}

// --- Sign-in (desktop) ---
// 1. newSignIn() makes a verifier, its challenge and a state.
// 2. Open signInUrl(...) in the browser; the app listens on returnTo (a 127.0.0.1 port).
// 3. The browser comes back to returnTo?code=…&state=… (or ?error=cancelled). Check state.
// 4. exchangeCode(code, verifier) gives the bearer token. Keep it like a password.

function randomUrlSafe(bytes: number): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return base64url(b);
}

function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface SignInStart {
  verifier: string;
  challenge: string;
  state: string;
}

export async function newSignIn(): Promise<SignInStart> {
  const verifier = randomUrlSafe(32);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return { verifier, challenge: base64url(digest), state: randomUrlSafe(16) };
}

export function signInUrl(provider: 'discord' | 'google', returnTo: string, start: SignInStart, base = DROPS_API): string {
  const q = new URLSearchParams({ return_to: returnTo, state: start.state, challenge: start.challenge });
  return `${base}/auth/${provider}/start?${q}`;
}

export async function exchangeCode(code: string, verifier: string): Promise<string> {
  return (await call<{ token: string }>('/auth/exchange', { method: 'POST', body: JSON.stringify({ code, verifier }) })).token;
}

export function signOut(token: string): Promise<{ ok: true }> {
  return call('/auth/logout', { method: 'POST' }, token);
}
