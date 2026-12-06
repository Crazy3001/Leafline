// The abuse rules, as pure functions so they can be tested on hand-made data.
//
// Everything here runs on the server: the app sends what it picked up and how many kills it
// counted, and the server alone decides what counts.

/** Limits a session must stay inside to count. Tuned on purpose to be generous to real play. */
export const LIMITS = {
  /** Item pickups (all items together) one kill can plausibly explain. */
  itemsPerKill: 2,
  /** Pickups of one item one kill can plausibly explain. */
  sameItemPerKill: 1,
  /** Pickups allowed on top, for drops left by others, a kill missed by the reader and the like. */
  slack: 3,
  /** Kills a second, for the whole session; generous for mob-clearing skills. */
  killsPerSecond: 2,
  killsSlack: 10,
  /** A session longer than this is not one session. */
  maxSeconds: 24 * 3600,
} as const;

/** How many reporters, over how many days, an item needs before it is shown at all. */
export const SHOW = {
  reporters: 3,
  /** Reports must come from more than this many different days. */
  daysOver: 1,
} as const;

/** When a shown item is called confirmed rather than reported. */
export const CONFIRM = {
  /** Without a known drop table entry: this much weighted reporting over this many days. */
  weightedReporters: 6,
  days: 3,
} as const;

/** Sessions one reporter may add to one map's totals (their latest ones). */
export const SESSIONS_PER_REPORTER_PER_MAP = 30;

export interface MapPart {
  mapId: number;
  kills: number;
  items: { itemId: number; count: number }[];
}

export type Verdict = { ok: true } | { ok: false; reason: string };

/** Whether one map's part of a session is plausible. */
export function checkMapPart(part: MapPart): Verdict {
  const total = part.items.reduce((sum, i) => sum + i.count, 0);
  if (total > 0 && part.kills === 0) return { ok: false, reason: 'pickups with no kills' };
  if (total > part.kills * LIMITS.itemsPerKill + LIMITS.slack) {
    return { ok: false, reason: 'more pickups than the kills could drop' };
  }
  const most = part.items.reduce((max, i) => Math.max(max, i.count), 0);
  if (most > part.kills * LIMITS.sameItemPerKill + LIMITS.slack) {
    return { ok: false, reason: 'more of one item than the kills could drop' };
  }
  return { ok: true };
}

/**
 * Whether a whole session is plausible. One implausible map throws out the whole session:
 * a tampered session is not trusted anywhere.
 */
export function checkSession(seconds: number, parts: MapPart[]): Verdict {
  if (seconds <= 0 || seconds > LIMITS.maxSeconds) return { ok: false, reason: 'session length out of range' };
  const kills = parts.reduce((sum, p) => sum + p.kills, 0);
  if (kills > seconds * LIMITS.killsPerSecond + LIMITS.killsSlack) {
    return { ok: false, reason: 'more kills than the time allows' };
  }
  for (const part of parts) {
    const verdict = checkMapPart(part);
    if (!verdict.ok) return verdict;
  }
  return { ok: true };
}

export interface ReporterRecord {
  kind: 'install' | 'account';
  okSessions: number;
  rejectedSessions: number;
  /** Unix seconds of the reporter's first report, or account creation. */
  firstSeenAt: number;
}

/** Installs count this much until they have a long clean record. */
export const INSTALL_BASE_WEIGHT = 0.4;
export const LONG_CLEAN = { sessions: 10, days: 14, maxRejectRate: 0.1 } as const;

/**
 * How much one reporter's reports weigh: signed-in accounts and installs with a long clean
 * record count fully, new installs less, and reporters with many thrown-out sessions little.
 */
export function reporterWeight(r: ReporterRecord, now: number): number {
  const all = r.okSessions + r.rejectedSessions;
  const rejectRate = all === 0 ? 0 : r.rejectedSessions / all;
  let weight: number;
  if (r.kind === 'account') {
    weight = 1;
  } else {
    const days = (now - r.firstSeenAt) / 86400;
    const longClean =
      r.okSessions >= LONG_CLEAN.sessions && days >= LONG_CLEAN.days && rejectRate <= LONG_CLEAN.maxRejectRate;
    weight = longClean ? 1 : INSTALL_BASE_WEIGHT;
  }
  if (rejectRate > 0.5) weight *= 0.1;
  else if (rejectRate > 0.25) weight *= 0.25;
  return weight;
}

/** One reporter's (capped) sessions on one map. */
export interface ReporterMapSessions {
  reporter: string;
  sessions: number;
  kills: number;
}

/** One reporter's sessions on one map that picked up one item. */
export interface ReporterItemRow {
  reporter: string;
  itemId: number;
  /** Sessions that picked it up at least once: each session counts once. */
  sessionsWith: number;
  /** Raw quantity picked up over those sessions. */
  quantity: number;
  days: string[];
}

export type Status = 'confirmed' | 'reported';

export interface MapItemTotal {
  itemId: number;
  status: Status;
  /** "Seen in X of Y sessions" (raw, unweighted). */
  seenSessions: number;
  totalSessions: number;
  /** Weighted share of sessions that saw it, in percent, one decimal. */
  seenPercent: number;
  /** About one per this many kills (weighted), or null if there were no kills. */
  perKills: number | null;
  quantity: number;
  reporters: number;
  days: number;
  inDropTable: boolean;
}

export interface MapTotals {
  mapId: number;
  sessions: number;
  reporters: number;
  kills: number;
  items: MapItemTotal[];
}

export interface MapInputs {
  mapId: number;
  sessions: ReporterMapSessions[];
  items: ReporterItemRow[];
  /** Weight per reporter; reporters missing here (or at 0) are left out entirely. */
  weights: Map<string, number>;
  /** Items on the map's known drop tables. */
  known: Set<number>;
  /** Items a moderator approved for this map (off the drop tables). */
  approved: Set<number>;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Works out what a map's page shows, applying the show/confirm thresholds. */
export function mapTotals(input: MapInputs): MapTotals {
  const w = (reporter: string) => input.weights.get(reporter) ?? 0;
  const sessions = input.sessions.filter((s) => w(s.reporter) > 0);
  const totalSessions = sessions.reduce((sum, s) => sum + s.sessions, 0);
  const totalKills = sessions.reduce((sum, s) => sum + s.kills, 0);
  const weightedSessions = sessions.reduce((sum, s) => sum + w(s.reporter) * s.sessions, 0);
  const weightedKills = sessions.reduce((sum, s) => sum + w(s.reporter) * s.kills, 0);

  const byItem = new Map<number, ReporterItemRow[]>();
  for (const row of input.items) {
    if (w(row.reporter) <= 0) continue;
    const list = byItem.get(row.itemId) ?? [];
    list.push(row);
    byItem.set(row.itemId, list);
  }

  const items: MapItemTotal[] = [];
  for (const [itemId, rows] of byItem) {
    const inDropTable = input.known.has(itemId);
    if (!inDropTable && !input.approved.has(itemId)) continue;
    const reporters = new Set(rows.map((r) => r.reporter));
    const days = new Set(rows.flatMap((r) => r.days));
    if (reporters.size < SHOW.reporters || days.size <= SHOW.daysOver) continue;
    const weightedReporters = [...reporters].reduce((sum, r) => sum + w(r), 0);
    const seenSessions = rows.reduce((sum, r) => sum + r.sessionsWith, 0);
    const weightedSeen = rows.reduce((sum, r) => sum + w(r.reporter) * r.sessionsWith, 0);
    const quantity = rows.reduce((sum, r) => sum + r.quantity, 0);
    const weightedQuantity = rows.reduce((sum, r) => sum + w(r.reporter) * r.quantity, 0);
    const confirmed = inDropTable || (weightedReporters >= CONFIRM.weightedReporters && days.size >= CONFIRM.days);
    items.push({
      itemId,
      status: confirmed ? 'confirmed' : 'reported',
      seenSessions,
      totalSessions,
      seenPercent: weightedSessions > 0 ? round1((100 * weightedSeen) / weightedSessions) : 0,
      perKills: weightedQuantity > 0 && weightedKills > 0 ? Math.max(1, Math.round(weightedKills / weightedQuantity)) : null,
      quantity,
      reporters: reporters.size,
      days: days.size,
      inDropTable,
    });
  }
  items.sort((a, b) => b.seenPercent - a.seenPercent || a.itemId - b.itemId);
  return {
    mapId: input.mapId,
    sessions: totalSessions,
    reporters: new Set(sessions.map((s) => s.reporter)).size,
    kills: totalKills,
    items,
  };
}

/** One account's mark on a monster+item pair. */
export interface MonsterMark {
  accountId: number;
  itemId: number;
  day: string;
}

export interface MonsterItemTotal {
  itemId: number;
  status: Status;
  reporters: number;
  days: number;
  inDropTable: boolean;
}

export interface MonsterInputs {
  monsterId: number;
  marks: MonsterMark[];
  /** Items on the monster's known drop table. */
  known: Set<number>;
  /** Items held for review (open or rejected) for this monster: not shown. */
  held: Set<number>;
}

/** Works out what a monster's page shows from the manual marks. */
export function monsterTotals(input: MonsterInputs): MonsterItemTotal[] {
  const byItem = new Map<number, MonsterMark[]>();
  for (const m of input.marks) {
    const list = byItem.get(m.itemId) ?? [];
    list.push(m);
    byItem.set(m.itemId, list);
  }
  const out: MonsterItemTotal[] = [];
  for (const [itemId, marks] of byItem) {
    if (input.held.has(itemId)) continue;
    const reporters = new Set(marks.map((m) => m.accountId)).size;
    const days = new Set(marks.map((m) => m.day)).size;
    if (reporters < SHOW.reporters || days <= SHOW.daysOver) continue;
    const inDropTable = input.known.has(itemId);
    const confirmed = inDropTable || (reporters >= CONFIRM.weightedReporters && days >= CONFIRM.days);
    out.push({ itemId, status: confirmed ? 'confirmed' : 'reported', reporters, days, inDropTable });
  }
  out.sort((a, b) => b.reporters - a.reporters || a.itemId - b.itemId);
  return out;
}

/**
 * Why a monster+item pair from manual reports needs a moderator, or null if it doesn't.
 * `monsterMaps` are the maps the monster lives on; `itemMaps` the maps the item is known to
 * drop on (drop tables, approved pairs, or items shown from map reports).
 */
export function monsterPairReview(monsterMaps: Set<number>, itemMaps: Set<number>, knownPair: boolean): string | null {
  if (knownPair) return null;
  for (const map of monsterMaps) if (itemMaps.has(map)) return null;
  return "monster lives on none of the item's maps";
}

/** Whether a mark's map (if it names one) is somewhere the monster lives; marks that don't fit are not counted. */
export function markFitsMap(monsterMaps: Set<number>, mapId: number | null): boolean {
  return mapId === null || monsterMaps.size === 0 || monsterMaps.has(mapId);
}
