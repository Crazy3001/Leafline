// Community drop lists, the player's side: the opt-in, sign-in, the session upload and its queue,
// monster reports, and the public totals the pages show. Shared by the program and the website.
//
// Privacy (CLAUDE.md hard rule): sharing is off until the player turns it on. What a shared session
// carries is listed, field by field, in communityWording.ts, which the toggle, the offer and the
// Privacy page all show: map, items and counts from pickups made soon after a kill on that map
// (LootSummary.afterKill), kills, and per map the training rates (active minutes, EXP from kills,
// mesos, solo or party, a 5-level band, the job branch) and where on the map the time went (seconds
// per minimap square, added up: no path, no times), plus session length and client version.
// Never the character name, exact level, chat, pictures or the time of day. A session under 10
// active minutes is never sent (training.ts longEnough).
//
// Everything is kept in localStorage, which every window of the program shares (the `storage` event
// keeps them in step) and which the website has too. Only one window watches the session and sends:
// the program's main window, or the website's page.

import { invoke, isTauri } from "@tauri-apps/api/core";

import { backend } from "$lib/api";
import {
  DropsApiError,
  DROPS_API,
  DROPS_SHARING_DEFAULT,
  dropsApi,
  exchangeCode,
  fetchConfig,
  fetchMapTotals,
  fetchMonsterTotals,
  myMonsterReports,
  newSignIn,
  postMapSession,
  setMonsterReport,
  signInUrl,
  signOut as endSession,
  takeBackMonsterReport,
  whoAmI,
  type MapSessionBatch,
  type MapSessionMap,
  type JobBranch,
  type MapTotals,
  type MonsterReport,
  type RateStretch,
  type HeatSquare,
  type MonsterTotals,
  type Sender,
} from "$lib/communityDrops";
import { mapName } from "$lib/pickupSource.svelte";
import { isSolo, longEnough, MIN_SHOWN_SECONDS } from "$lib/training";
import { getTurnstileToken } from "$lib/turnstile";
import type { SessionSummary } from "$lib/types";

export type Provider = "discord" | "google";

const KEY = "leafline.drops.";
/** A session no reading has added to for this long is over (the game closed, or a long break). */
const STALE_MS = 30 * 60_000;
/** Waits before sending the queue again after it failed: 1, 5, 15 and then every 60 minutes. */
const RETRY_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
/** Sessions kept waiting to be sent; the oldest go first when there are more. */
const QUEUE_MAX = 20;

/** One map's shareable pickups, by the map's label until it is sent. */
interface PendingMap {
  label: string;
  kills: number;
  items: { itemId: number; count: number }[];
  rates: RateStretch[];
  heat?: HeatSquare[];
}

/** The session in progress, as it would be sent if it ended now. */
interface Pending {
  startedAt: number;
  sessionId: string;
  seconds: number;
  /** When a reading last changed it, in ms. */
  at: number;
  maps: PendingMap[];
}

/** What the pages show and change. */
export const community = $state({
  sharing: DROPS_SHARING_DEFAULT,
  /** The one offer to share has been answered or put away. */
  offerShown: false,
  /** A session with pickups has ended, so the offer may show. */
  offerReady: false,
  token: null as string | null,
  provider: null as Provider | null,
  signingIn: false,
  signInError: null as string | null,
  /** Sessions waiting to be sent. */
  queued: 0,
  /** When a session was last sent, in ms. */
  lastSent: null as number | null,
  /** The player's last session as it was (or would have been) sent, to show what sharing sends. */
  example: null as MapSessionBatch | null,
  /** Why the last send failed, while sessions wait. */
  sendError: null as string | null,
  /** The player's own monster reports, by `${monsterId}:${itemId}`, while signed in. */
  mine: {} as Record<string, MonsterReport>,
});

const read = <T>(name: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(KEY + name);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
};
const write = (name: string, value: unknown) => {
  try {
    if (value == null) localStorage.removeItem(KEY + name);
    else localStorage.setItem(KEY + name, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the setting lasts this visit only.
  }
};

function load() {
  community.sharing = read("sharing", DROPS_SHARING_DEFAULT);
  community.offerShown = read("offerShown", false);
  community.offerReady = read("offerReady", false);
  community.token = read<string | null>("token", null);
  community.provider = read<Provider | null>("provider", null);
  community.queued = read<MapSessionBatch[]>("queue", []).length;
  community.lastSent = read<number | null>("lastSent", null);
  community.example = read<MapSessionBatch | null>("example", null);
}

if (typeof localStorage !== "undefined") {
  load();
  window.addEventListener("storage", (event) => {
    if (event.key?.startsWith(KEY)) load();
  });
}

export function setSharing(on: boolean) {
  community.sharing = on;
  write("sharing", on);
  closeOffer();
  if (on && watching) void flush();
}

/** The offer is answered either way: it doesn't come back. */
export function closeOffer() {
  community.offerShown = true;
  write("offerShown", true);
}

// --- Sign-in ---

/** Starts signing in. The program waits for the browser to come back to it; the website goes to the
 *  provider's page and comes back to this page (see finishWebSignIn). */
export async function signIn(provider: Provider): Promise<void> {
  community.signInError = null;
  const start = await newSignIn();
  if (!isTauri()) {
    sessionStorage.setItem(KEY + "signIn", JSON.stringify({ ...start, hash: location.hash }));
    location.href = signInUrl(provider, location.origin + location.pathname, start);
    return;
  }
  community.signingIn = true;
  try {
    const api = dropsApi();
    const answer = await invoke<{ code: string | null; state: string | null; error: string | null }>("drops_sign_in", {
      provider,
      state: start.state,
      challenge: start.challenge,
      api: api === DROPS_API ? null : api,
    });
    if (answer.error === "replaced") return;
    if (!answer.code || answer.state !== start.state) {
      community.signInError = answer.error === "timeout" ? "Sign-in took too long. Try again." : answer.error ? "Sign-in was cancelled." : "Sign-in didn't finish.";
      return;
    }
    await signedIn(await exchangeCode(answer.code, start.verifier), provider);
  } catch (err) {
    community.signInError = message(err);
  } finally {
    community.signingIn = false;
  }
}

/** The website came back from the provider with `?code&state`: trade the code for a token and put
 *  the address back as it was. */
export async function finishWebSignIn(): Promise<void> {
  if (typeof location === "undefined") return;
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  const state = params.get("state");
  const error = params.get("error");
  const saved = sessionStorage.getItem(KEY + "signIn");
  if (!saved || !state || (!code && !error)) return;
  sessionStorage.removeItem(KEY + "signIn");
  const start = JSON.parse(saved) as { verifier: string; state: string; hash: string };
  history.replaceState(history.state, "", location.pathname + (start.hash || ""));
  if (start.hash) window.dispatchEvent(new HashChangeEvent("hashchange"));
  if (state !== start.state) return;
  if (!code) {
    community.signInError = "Sign-in was cancelled.";
    return;
  }
  community.signingIn = true;
  try {
    const token = await exchangeCode(code, start.verifier);
    await signedIn(token, null);
  } catch (err) {
    community.signInError = message(err);
  } finally {
    community.signingIn = false;
  }
}

async function signedIn(token: string, provider: Provider | null) {
  community.token = token;
  write("token", token);
  const me = await whoAmI(token).catch(() => null);
  community.provider = me?.provider ?? provider;
  write("provider", community.provider);
  void loadMine();
  if (watching) void flush();
}

/** Things to do when the player signs out (the account backup lets go of its key). */
export const signOutHooks: (() => void)[] = [];

export async function signOut(): Promise<void> {
  const token = community.token;
  forget();
  for (const hook of signOutHooks) hook();
  if (token) await endSession(token).catch(() => {});
}

function forget() {
  community.token = null;
  community.provider = null;
  community.mine = {};
  write("token", null);
  write("provider", null);
}

// --- Monster reports ---

const reportKey = (monsterId: number, itemId: number) => `${monsterId}:${itemId}`;

export function reported(monsterId: number, itemId: number): boolean {
  return reportKey(monsterId, itemId) in community.mine;
}

let mineLoaded: string | null = null;
/** The player's own reports, once per sign-in. */
export async function loadMine(): Promise<void> {
  const token = community.token;
  if (!token || mineLoaded === token) return;
  mineLoaded = token;
  try {
    const list = await myMonsterReports(token);
    community.mine = Object.fromEntries(list.map((r) => [reportKey(r.monsterId, r.itemId), r]));
  } catch (err) {
    mineLoaded = null;
    if (err instanceof DropsApiError && err.status === 401) forget();
  }
}

/** "This monster dropped this item", or takes it back. Throws with a message to show. */
export async function setReport(monsterId: number, itemId: number, on: boolean, mapId?: number | null): Promise<void> {
  const token = community.token;
  if (!token) throw new Error("Sign in to report a drop.");
  try {
    if (on) {
      await setMonsterReport(token, monsterId, itemId, mapId ?? undefined);
      community.mine[reportKey(monsterId, itemId)] = { monsterId, itemId, mapId: mapId ?? null, day: new Date().toISOString().slice(0, 10) };
    } else {
      await takeBackMonsterReport(token, monsterId, itemId);
      delete community.mine[reportKey(monsterId, itemId)];
    }
    dropCached(`monster:${monsterId}`);
  } catch (err) {
    if (err instanceof DropsApiError && err.status === 401) forget();
    throw new Error(message(err));
  }
}

// --- Public totals ---

const TOTALS_MS = 10 * 60_000;
const totals = new Map<string, { at: number; value: Promise<MapTotals | MonsterTotals | null> }>();

function cached<T extends MapTotals | MonsterTotals>(key: string, get: () => Promise<T>): Promise<T | null> {
  const hit = totals.get(key);
  if (hit && Date.now() - hit.at < TOTALS_MS) return hit.value as Promise<T | null>;
  const value = get().catch(() => {
    totals.delete(key);
    return null;
  });
  totals.set(key, { at: Date.now(), value });
  return value;
}
const dropCached = (key: string) => totals.delete(key);

/** What everyone has shared for a map; null when the lists can't be reached. */
export const mapTotals = (mapId: number) => cached(`map:${mapId}`, () => fetchMapTotals(mapId));
/** What everyone has reported for a monster; null when the lists can't be reached. */
export const monsterTotals = (monsterId: number) => cached(`monster:${monsterId}`, () => fetchMonsterTotals(monsterId));

// --- The session upload ---

let watching = false;
let retryAt = 0;
let failures = 0;
let sending: Promise<void> | null = null;

/** The pickups this session would share, by map: pickups soon after a kill, on maps with kills. */
export function shareable(session: SessionSummary): PendingMap[] {
  // Under 10 active minutes, nothing at all is sent (the rule every rate in Leafline follows).
  if (!longEnough(session)) return [];
  const kills = new Map<string, number>();
  for (const line of session.lines) {
    if (line.map && line.kills) kills.set(line.map, (kills.get(line.map) ?? 0) + line.kills);
  }
  const maps = new Map<string, PendingMap>();
  const mapFor = (label: string) => {
    let map = maps.get(label);
    if (!map) maps.set(label, (map = { label, kills: kills.get(label) ?? 0, items: [], rates: [] }));
    return map;
  };
  for (const loot of session.loot?.afterKill ?? []) {
    if (!kills.get(loot.map) || loot.count <= 0) continue;
    mapFor(loot.map).items.push({ itemId: loot.id, count: loot.count });
  }
  // The server throws a whole session out when a map looks impossible (more than two items a kill,
  // or more of one item than kills): drop such a map's items so the rest still counts.
  for (const map of maps.values()) {
    const fine =
      map.items.length <= 200 &&
      map.items.reduce((sum, i) => sum + i.count, 0) <= map.kills * 2 + 3 &&
      map.items.every((i) => i.count <= map.kills + 3);
    if (!fine) map.items = [];
  }
  for (const [label, rates] of rateStretches(session)) mapFor(label).rates = rates;
  const kept = [...maps.values()].filter((m) => m.items.length || m.rates.length).slice(0, 40);
  for (const map of kept) {
    const heat = heatSquares(session, map.label);
    if (heat.length) map.heat = heat;
  }
  return kept;
}

/** The farthest square from the map's origin the server takes, either way: 32 768 game pixels. */
const HEAT_SQUARE_REACH = 1024;

/** Most squares sent for one map; the busiest are kept. */
const HEAT_SQUARES_MAX = 1024;

/**
 * Where on one map the session's time went, in whole seconds per square. Rounded down, and
 * scaled to fit the session's active time, so the server never sees more time than was played.
 */
function heatSquares(session: SessionSummary, label: string): HeatSquare[] {
  const cells = (session.heat ?? []).filter(
    (c) => c.map === label && c.seconds >= 1 && Math.abs(c.x) <= HEAT_SQUARE_REACH && Math.abs(c.y) <= HEAT_SQUARE_REACH,
  );
  const total = cells.reduce((sum, c) => sum + c.seconds, 0);
  const fit = total > session.activeSeconds && total > 0 ? session.activeSeconds / total : 1;
  return cells
    .map((c) => ({ x: c.x, y: c.y, seconds: Math.min(86_400, Math.floor(c.seconds * fit)) }))
    .filter((c) => c.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, HEAT_SQUARES_MAX);
}

/** The first level of the 5-level band a level is in: 1 (levels 1–4), 5, 10, 15, … */
export const levelBand = (level: number) => (level < 5 ? 1 : Math.floor(level / 5) * 5);

const BRANCHES: [JobBranch, RegExp][] = [
  ["warrior", /^(swordman|fighter|page|spearman|crusader|white knight|dragon knight|hero|paladin|dark knight)$/],
  ["magician", /^(magician|wizard|cleric|mage|priest|arch mage|bishop)/],
  ["bowman", /^(archer|hunter|crossbowman|ranger|sniper|bowmaster|marksman)$/],
  ["thief", /^(rogue|assassin|bandit|hermit|chief bandit|night lord|shadower)$/],
  ["pirate", /^(pirate|brawler|gunslinger)$/],
  ["beginner", /^beginner$/],
];

/** The job's branch, as the HUD names jobs; null for anything else (a GM, an unread job). */
export function jobBranch(job: string | null): JobBranch | null {
  const name = job?.trim().toLowerCase() ?? "";
  return BRANCHES.find(([, test]) => test.test(name))?.[0] ?? null;
}

/**
 * Each map's training, by level band, solo or party, and job branch: stretches of 10 active
 * minutes or more. Towns, unread levels and a HUD that shows only a percentage are left out.
 */
function rateStretches(session: SessionSummary): Map<string, RateStretch[]> {
  const out = new Map<string, RateStretch[]>();
  if (session.percentOnly) return out;
  const groups = new Map<string, { label: string; stretch: RateStretch; seconds: number; killsKnown: boolean }>();
  for (const line of session.lines) {
    if (!line.map || line.town || line.level == null || line.activeSeconds <= 0) continue;
    const party = !isSolo(line);
    const band = levelBand(line.level);
    const job = jobBranch(line.job);
    const key = `${line.map}
${band}
${party}
${job}`;
    let group = groups.get(key);
    if (!group) {
      group = { label: line.map, seconds: 0, killsKnown: true, stretch: { levelBand: band, party, job, activeMinutes: 0, exp: 0, mesos: 0, kills: null } };
      groups.set(key, group);
    }
    group.seconds += line.activeSeconds;
    group.stretch.exp += Math.max(0, line.expGained);
    group.stretch.mesos += Math.max(0, line.mesosGained);
    if (line.kills == null) group.killsKnown = false;
    else group.stretch.kills = (group.stretch.kills ?? 0) + line.kills;
  }
  for (const { label, stretch, seconds, killsKnown } of groups.values()) {
    if (seconds < MIN_SHOWN_SECONDS) continue;
    stretch.activeMinutes = Math.floor(seconds / 60);
    stretch.exp = Math.round(stretch.exp);
    stretch.mesos = Math.round(stretch.mesos);
    // In a party nobody can tell whose kill it was; solo, a count is sent only when every part was read.
    stretch.kills = stretch.party || !killsKnown ? null : stretch.kills;
    const list = out.get(label) ?? [];
    if (list.length < 12) list.push(stretch);
    out.set(label, list);
  }
  return out;
}

/** Follows the session and sends each one when it ends. Call from the one window that should. */
export function watchCommunityShare(): () => void {
  if (watching || typeof localStorage === "undefined") return () => {};
  watching = true;
  const stop = backend.onSession(noteSession);
  const timer = setInterval(() => void tick(), 60_000);
  const online = () => {
    retryAt = 0;
    void flush();
  };
  window.addEventListener("online", online);
  void tick();
  return () => {
    watching = false;
    clearInterval(timer);
    window.removeEventListener("online", online);
    void stop.then((unlisten) => unlisten());
  };
}

function noteSession(session: SessionSummary) {
  if (session.startedAt == null) return;
  const pending = read<Pending | null>("pending", null);
  if (pending && pending.startedAt !== session.startedAt) void finish(pending);
  const maps = shareable(session);
  const same = pending?.startedAt === session.startedAt ? pending : null;
  if (!maps.length) {
    if (!same) write("pending", null);
    return;
  }
  write("pending", {
    startedAt: session.startedAt,
    sessionId: same?.sessionId ?? randomId(),
    seconds: Math.round(session.activeSeconds),
    at: Date.now(),
    maps,
  } satisfies Pending);
}

/** Ends a session nothing has added to for a while, and sends what waits. */
async function tick() {
  const pending = read<Pending | null>("pending", null);
  if (pending && Date.now() - pending.at > STALE_MS) await finish(pending);
  if (Date.now() >= retryAt) await flush();
}

/** The session is over: queue it when sharing is on, or let the offer show once when it isn't. */
async function finish(pending: Pending) {
  const now = read<Pending | null>("pending", null);
  if (now?.sessionId === pending.sessionId) write("pending", null);
  const batch = await toBatch(pending);
  if (!batch) return;
  // Kept on this PC only, so the toggle and the offer can show what this session would have sent.
  community.example = batch;
  write("example", batch);
  if (!community.sharing) {
    if (!community.offerShown && !community.offerReady && batch.maps.some((m) => m.items.length)) {
      community.offerReady = true;
      write("offerReady", true);
    }
    return;
  }
  const queue = read<MapSessionBatch[]>("queue", []).filter((b) => b.sessionId !== batch.sessionId);
  queue.push(batch);
  write("queue", queue.slice(-QUEUE_MAX));
  community.queued = Math.min(queue.length, QUEUE_MAX);
  await flush();
}

/** Map labels become map IDs; a map the data can't name for sure is left out. */
async function toBatch(pending: Pending): Promise<MapSessionBatch | null> {
  const maps: MapSessionMap[] = [];
  for (const map of pending.maps) {
    const at = map.label.indexOf(" : ");
    const found = await backend.findMap(mapName(map.label), at >= 0 ? map.label.slice(0, at) : null, null).catch(() => null);
    if (!found || found.score < 0.85) continue;
    const mapId = found.card.map.id;
    if (maps.some((m) => m.mapId === mapId)) continue;
    maps.push({ mapId, kills: map.kills, items: map.items, ...(map.rates?.length ? { rates: map.rates } : {}), ...(map.heat?.length ? { heat: map.heat } : {}) });
  }
  if (!maps.length) return null;
  const version = await backend.version().catch(() => "");
  return {
    sessionId: pending.sessionId,
    clientVersion: /^[0-9A-Za-z.+-]{1,32}$/.test(version) ? version : "unknown",
    seconds: Math.max(1, Math.min(86_400, pending.seconds)),
    maps,
  };
}

/** Sends what waits, oldest first. Stops at the first failure that may pass and tries again later. */
export function flush(): Promise<void> {
  sending ??= send().finally(() => (sending = null));
  return sending;
}

async function send() {
  if (!community.sharing) return;
  let queue = read<MapSessionBatch[]>("queue", []);
  while (queue.length) {
    const batch = queue[0];
    try {
      await postMapSession(batch, await sender());
      community.lastSent = Date.now();
      write("lastSent", community.lastSent);
      failures = 0;
      community.sendError = null;
    } catch (err) {
      if (err instanceof DropsApiError && err.status === 401 && community.token) {
        // The sign-in ran out: send anonymously from now on.
        forget();
        continue;
      }
      if (!(err instanceof DropsApiError) || err.status === 429 || err.status >= 500 || err.status === 403) {
        // Offline, the check didn't pass, or the service is busy: keep it and try later.
        retryAt = Date.now() + RETRY_MS[Math.min(failures, RETRY_MS.length - 1)];
        failures += 1;
        community.sendError = message(err);
        return;
      }
      // Refused as it is: sending it again won't help.
    }
    queue = read<MapSessionBatch[]>("queue", []).filter((b) => b.sessionId !== batch.sessionId);
    write("queue", queue);
    community.queued = queue.length;
  }
}

let siteKey: Promise<string> | null = null;

async function sender(): Promise<Sender> {
  if (community.token) return { token: community.token };
  let installSecret = read<string | null>("install", null);
  if (!installSecret) {
    installSecret = randomId(32);
    write("install", installSecret);
  }
  siteKey ??= fetchConfig()
    .then((c) => c.turnstileSiteKey)
    .catch((err) => {
      siteKey = null;
      throw err;
    });
  return { installSecret, turnstileToken: await getTurnstileToken(await siteKey) };
}

function randomId(bytes = 18): string {
  let s = "";
  for (const b of crypto.getRandomValues(new Uint8Array(bytes))) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function message(err: unknown): string {
  if (err instanceof DropsApiError) return err.status === 429 ? "Too many tries. Try again later." : err.message;
  if (err instanceof Error) return err.message;
  return String(err);
}
