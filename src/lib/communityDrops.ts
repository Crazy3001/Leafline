// Typed client for the community drop lists backend (backend/drops). The opt-in, the send queue and
// sign-in live in communityShare.svelte.ts; the pages read totals through it too.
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

/**
 * The address calls go to: the live Worker, or in a dev build a local `wrangler dev` named by
 * localStorage `leafline.drops.api` (http://127.0.0.1:8787).
 */
export function dropsApi(): string {
  if (import.meta.env.DEV && typeof localStorage !== 'undefined') {
    const local = localStorage.getItem('leafline.drops.api');
    if (local?.startsWith('http://127.0.0.1:')) return local;
  }
  return DROPS_API;
}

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

export const JOB_BRANCHES = ['beginner', 'warrior', 'magician', 'bowman', 'thief', 'pirate'] as const;
export type JobBranch = (typeof JOB_BRANCHES)[number];

/**
 * One stretch of training on a map at one level band, solo or in a party, with one job branch: at
 * least 10 active minutes. Quest EXP is never in `exp`. `kills` is null in a party, where the app
 * can't tell whose kill it was.
 */
export interface RateStretch {
  /** The band's lowest level: 1 (levels 1–4), then 5, 10, 15, … (5 levels wide). */
  levelBand: number;
  party: boolean;
  job: JobBranch | null;
  activeMinutes: number;
  exp: number;
  mesos: number;
  kills: number | null;
}

export interface MapSessionMap {
  mapId: number;
  kills: number;
  items: MapSessionItem[];
  rates?: RateStretch[];
  /** Where on the map the time went: seconds per 32-game-pixel square. */
  heat?: HeatSquare[];
}

/** Seconds the player's minimap dot spent in one square, added up over the session: no path, no times. */
export interface HeatSquare {
  /** Counted in 32 game pixels from the map's origin; can be below 0. */
  x: number;
  y: number;
  seconds: number;
}

/** Where players train on a map, from 3 or more reporters: [x, y, heat 0–1 of the busiest]. */
export interface CommunityHeat {
  reporters: number;
  squares: [number, number, number][];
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

/** A middle value and the range most players fall in (the middle half). */
export interface Spread {
  mid: number;
  low: number;
  high: number;
}

/** Training rates for one level band on a map, solo or party: shown only with 3+ reporters. */
export interface BandRates {
  levelBand: number;
  party: boolean;
  reporters: number;
  sessions: number;
  expPerHour: Spread;
  mesosPerHour: Spread;
  /** Solo only. */
  killsPerHour: Spread | null;
  /** Solo only: total mesos over total kills, and the spread of each session's own average. */
  mesosPerKill: { overall: number; sessions: Spread } | null;
}

export interface MapTotals extends PublishedHeader {
  kind: 'map';
  sessions?: number;
  reporters?: number;
  kills?: number;
  items: MapItemTotal[];
  rates?: BandRates[];
  heat?: CommunityHeat;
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

async function call<T>(path: string, init: RequestInit = {}, token?: string, base = dropsApi()): Promise<T> {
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

export function signInUrl(provider: 'discord' | 'google', returnTo: string, start: SignInStart, base = dropsApi()): string {
  const q = new URLSearchParams({ return_to: returnTo, state: start.state, challenge: start.challenge });
  return `${base}/auth/${provider}/start?${q}`;
}

export async function exchangeCode(code: string, verifier: string): Promise<string> {
  return (await call<{ token: string }>('/auth/exchange', { method: 'POST', body: JSON.stringify({ code, verifier }) })).token;
}

/** Who the token belongs to; a 401 when it has run out or was signed out. */
export function whoAmI(token: string): Promise<{ id: string; provider: 'discord' | 'google'; admin?: boolean }> {
  return call('/auth/me', {}, token);
}

export function signOut(token: string): Promise<{ ok: true }> {
  return call('/auth/logout', { method: 'POST' }, token);
}

// Moderation, for accounts the Worker lists as admins. The website shows the page only when
// /auth/me says `admin`; every endpoint checks again on the server.

export interface ReviewReporter {
  reporter: string;
  weight: number;
  sessions: number;
  quantity: number | null;
  days: string[];
}

export interface ReviewEntry {
  id: number;
  kind: 'map_item' | 'monster_item';
  placeId: number;
  itemId: number;
  reason: string;
  reporters: number;
  status: 'open' | 'approved' | 'rejected';
  note: string | null;
  reporterList: ReviewReporter[];
  weightedReporters: number;
  days: number;
  firstDay: string | null;
  lastDay: string | null;
  /** A drop table lists the item for this map's monsters (or this monster). */
  known: boolean;
  /** Some monster's drop table lists the item. */
  knownAnywhere: boolean;
}

export interface ReporterSession {
  id: number;
  mapId: number;
  kills: number;
  seconds: number;
  day: string;
  receivedAt: number;
  status: 'ok' | 'rejected';
  rejectReason: string | null;
  items: { itemId: number; count: number }[];
}

export interface ReporterInfo {
  key: string;
  kind: 'install' | 'account';
  subject: string;
  seen: { provider?: string; createdAt: number; lastSeenAt: number } | null;
  banned: { reason: string | null; createdAt: number } | null;
  record: { ok: number; rejected: number; rejectedPercent: number; firstAt: number; lastAt: number; weight: number } | null;
  weight: number | null;
  sessions: ReporterSession[];
  monsterReports: { monsterId: number; itemId: number; mapId: number | null; day: string }[];
}

export interface RejectedList {
  days: number;
  reasons: { reason: string; sessions: number; reporters: number }[];
  sessions: { id: number; reporter: string; mapId: number; kills: number; day: string; receivedAt: number; rejectReason: string }[];
}

export const moderate = {
  review: (token: string, status: ReviewEntry['status'] = 'open') =>
    call<{ review: ReviewEntry[] }>(`/v1/admin/review?status=${status}`, {}, token).then((r) => r.review),
  decide: (token: string, id: number, decision: 'approved' | 'rejected' | 'open', note: string) =>
    call<{ ok: true }>(`/v1/admin/review/${id}`, { method: 'POST', body: JSON.stringify({ decision, note }) }, token),
  reporter: (token: string, who: string) => call<ReporterInfo>(`/v1/admin/reporter/${encodeURIComponent(who)}`, {}, token),
  ban: (token: string, kind: ReporterInfo['kind'], subject: string, reason: string) =>
    call<{ ok: true }>('/v1/admin/bans', { method: 'POST', body: JSON.stringify({ kind, subject, reason }) }, token),
  unban: (token: string, kind: ReporterInfo['kind'], subject: string, reason: string) =>
    call<{ ok: true; removed: boolean }>('/v1/admin/unban', { method: 'POST', body: JSON.stringify({ kind, subject, reason }) }, token),
  rejected: (token: string, days = 7) => call<RejectedList>(`/v1/admin/rejected?days=${days}`, {}, token),
  rebuild: (token: string) => call<Record<string, unknown>>('/v1/admin/rebuild', { method: 'POST' }, token),
};

// --- Encrypted records backup (website, signed in) ---
// The bytes are sealed in the browser (accountCrypto.ts); the server only keeps them.

export interface BackupMeta {
  exists: boolean;
  version: number;
  bytes: number;
  updatedAt: number | null;
}

export function backupMeta(token: string): Promise<BackupMeta> {
  return call('/v1/backup/meta', {}, token);
}

export async function downloadBackup(token: string): Promise<{ bytes: Uint8Array; version: number }> {
  const res = await fetch(`${dropsApi()}/v1/backup`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new DropsApiError(res.status, body.error ?? `HTTP ${res.status}`);
  }
  return { bytes: new Uint8Array(await res.arrayBuffer()), version: Number(res.headers.get('X-Backup-Version')) };
}

/** Replaces the stored backup. `base` is the version being replaced (0 for none); a 409 means another device saved a newer one. */
export async function uploadBackup(token: string, base: number, bytes: Uint8Array): Promise<{ version: number; updatedAt: number }> {
  const res = await fetch(`${dropsApi()}/v1/backup?base=${base}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
    body: bytes as BodyInit,
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string; version?: number; updatedAt?: number };
  if (!res.ok) throw new DropsApiError(res.status, body.error ?? `HTTP ${res.status}`);
  return { version: body.version!, updatedAt: body.updatedAt! };
}

export function deleteBackup(token: string): Promise<{ ok: true }> {
  return call('/v1/backup', { method: 'DELETE' }, token);
}
