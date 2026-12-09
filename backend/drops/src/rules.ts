// The abuse rules, as pure functions so they can be tested on hand-made data.
//
// Everything here runs on the server: the app sends what it picked up and how many kills it
// counted, and the server alone decides what counts.

/** Limits a session must stay inside to count. Tuned on purpose to be generous to real play. */
export const LIMITS = {
  /** Item pickups (all items together) one kill can plausibly explain: one kill can drop an etc, a use and an equip. */
  itemsPerKill: 3,
  /** Pickups of one item one kill can plausibly explain. */
  sameItemPerKill: 1,
  /** Pickups allowed on top, for drops left by others, a kill missed by the reader and the like. */
  slack: 3,
  /** Kills a second, for the whole session; generous for mob-clearing skills. */
  killsPerSecond: 2,
  killsSlack: 10,
  /** A session longer than this is not one session. */
  maxSeconds: 24 * 3600,
  /** Sessions under 10 minutes of active play are never sent; the app holds them back too. */
  minSeconds: 10 * 60,
} as const;

/** Limits on training rates. Far above real play, so only impossible numbers are thrown out. */
export const RATE_LIMITS = {
  /** A stretch shorter than this is too thin to count (the app's short-play rule). */
  minMinutes: 10,
  /** Kills an hour, solo: beyond what mob-clearing skills manage. */
  killsPerHour: 6000,
  /** EXP per kill against the map's best-paying monster: room for EXP events and buffs. */
  expPerKillOverBest: 4,
  /** A party stretch has no kills; its EXP is checked against this many kills an hour. */
  partyKillsPerHour: 6000,
  /** Mesos a minute, for any map. */
  mesosPerMinute: 2_000_000,
} as const;

/** How many different reporters a level band needs before its rates are shown. */
export const RATES_SHOW_REPORTERS = 3;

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

/** Job branches a training stretch may name; never the exact job. */
export const JOB_BRANCHES = ['beginner', 'warrior', 'magician', 'bowman', 'thief', 'pirate'] as const;
export type JobBranch = (typeof JOB_BRANCHES)[number];

/** Level bands are 5 levels wide: 1–4, 5–9, 10–14, … A band is sent as its lowest level. */
export const LEVEL_BAND_WIDTH = 5;
export const isLevelBand = (x: unknown): x is number =>
  typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 250 && (x === 1 || x % LEVEL_BAND_WIDTH === 0);

/**
 * One stretch of training on a map: one level band, solo or party, one job branch. Only
 * stretches of 10 or more active minutes are sent. EXP is from kills only (quest EXP is left out
 * by the app); kills are null in a party, where the app can't tell whose kill it was.
 */
export interface RateStretch {
  levelBand: number;
  party: boolean;
  job: JobBranch | null;
  activeMinutes: number;
  exp: number;
  mesos: number;
  kills: number | null;
}

export interface MapPart {
  mapId: number;
  kills: number;
  items: { itemId: number; count: number }[];
  /** Training rates on this map; older clients send none. */
  rates?: RateStretch[];
  /** Where on the map the time went; older clients send none. */
  heat?: HeatSquare[];
}

/**
 * Where on a map a session's time went: the seconds the player's minimap dot spent in one square,
 * HEAT_SQUARE game pixels a side, counted from the map's origin (so below 0 too). Totals only: no
 * path and no times of day.
 */
export interface HeatSquare {
  x: number;
  y: number;
  seconds: number;
}

/** A heat square's side in game pixels, the same on every map. */
export const HEAT_SQUARE = 32;
/** The farthest square from the map's origin taken, either way; maps are far smaller. */
export const HEAT_REACH = 1024;

/** Whether one map's heat fits the session: no more time in the squares than was played. */
export function checkHeat(part: MapPart, seconds: number): Verdict {
  const total = (part.heat ?? []).reduce((sum, s) => sum + s.seconds, 0);
  if (total > seconds + 60) return { ok: false, reason: 'more time on the map than the session' };
  return { ok: true };
}

/** One reporter's heat on one map, over their counted sessions there, by square ("x,y"). */
export interface ReporterHeat {
  reporter: string;
  squares: Map<string, number>;
}

export interface CommunityHeat {
  reporters: number;
  /** [x, y, heat]: heat from 0 to 1 of the busiest square, to two places. */
  squares: [number, number, number][];
}

/**
 * Where players train on a map. Each reporter's time is turned into shares of their own time
 * there first, so one player's long sessions can't paint the map alone; shares are then added up
 * by trust weight. Shown only once RATES_SHOW_REPORTERS different reporters have heat here, and
 * squares fewer than two reporters stood in are left out.
 */
export function communityHeat(list: ReporterHeat[], weights: Map<string, number>): CommunityHeat | null {
  const counted = list.filter((r) => (weights.get(r.reporter) ?? 0) > 0 && r.squares.size > 0);
  if (new Set(counted.map((r) => r.reporter)).size < RATES_SHOW_REPORTERS) return null;
  const sum = new Map<string, number>();
  const who = new Map<string, number>();
  for (const r of counted) {
    const total = [...r.squares.values()].reduce((a, b) => a + b, 0);
    if (total <= 0) continue;
    const weight = weights.get(r.reporter) ?? 0;
    for (const [key, seconds] of r.squares) {
      sum.set(key, (sum.get(key) ?? 0) + (weight * seconds) / total);
      who.set(key, (who.get(key) ?? 0) + 1);
    }
  }
  const kept = [...sum].filter(([key]) => (who.get(key) ?? 0) >= 2);
  const busiest = kept.reduce((max, [, v]) => Math.max(max, v), 0);
  if (busiest <= 0) return null;
  const squares = kept
    .map(([key, v]) => {
      const [x, y] = key.split(',').map(Number);
      return [x, y, Math.round((v / busiest) * 100) / 100] as [number, number, number];
    })
    .filter(([, , h]) => h >= 0.01)
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return { reporters: new Set(counted.map((r) => r.reporter)).size, squares };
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
 * Whether one map's training rates are possible. `bestExp` is the most EXP one of the map's
 * monsters gives, when the reference data knows the map.
 */
export function checkRates(part: MapPart, seconds: number, bestExp: number | null): Verdict {
  const rates = part.rates ?? [];
  const minutes = rates.reduce((sum, r) => sum + r.activeMinutes, 0);
  if (minutes > Math.ceil(seconds / 60) + 1) return { ok: false, reason: 'more training time than the session' };
  const kills = rates.reduce((sum, r) => sum + (r.kills ?? 0), 0);
  if (kills > part.kills) return { ok: false, reason: 'more kills in the rates than on the map' };
  for (const r of rates) {
    const hours = r.activeMinutes / 60;
    if (r.activeMinutes < RATE_LIMITS.minMinutes) return { ok: false, reason: 'a training stretch under 10 minutes' };
    if (r.kills != null && r.kills > RATE_LIMITS.killsPerHour * hours) return { ok: false, reason: 'more kills an hour than possible' };
    if (r.mesos > RATE_LIMITS.mesosPerMinute * r.activeMinutes) return { ok: false, reason: 'more mesos than possible' };
    if (bestExp != null && bestExp > 0) {
      const killsAllowed = r.kills ?? RATE_LIMITS.partyKillsPerHour * hours;
      if (r.exp > killsAllowed * bestExp * RATE_LIMITS.expPerKillOverBest) {
        return { ok: false, reason: "more EXP than the map's monsters could give" };
      }
    }
  }
  return { ok: true };
}

/**
 * Whether a whole session is plausible. One implausible map throws out the whole session:
 * a tampered session is not trusted anywhere. `bestExp` maps a map to its best-paying
 * monster's EXP, where known.
 */
export function checkSession(seconds: number, parts: MapPart[], bestExp: Map<number, number> = new Map()): Verdict {
  if (seconds <= 0 || seconds > LIMITS.maxSeconds) return { ok: false, reason: 'session length out of range' };
  const kills = parts.reduce((sum, p) => sum + p.kills, 0);
  if (kills > seconds * LIMITS.killsPerSecond + LIMITS.killsSlack) {
    return { ok: false, reason: 'more kills than the time allows' };
  }
  if (seconds < LIMITS.minSeconds) return { ok: false, reason: 'under 10 minutes of play' };
  for (const part of parts) {
    const verdict = checkMapPart(part);
    if (!verdict.ok) return verdict;
    const rates = checkRates(part, seconds, bestExp.get(part.mapId) ?? null);
    if (!rates.ok) return rates;
    const heat = checkHeat(part, seconds);
    if (!heat.ok) return heat;
  }
  return { ok: true };
}

/** One shared training stretch, as the totals read it. */
export interface RateSample {
  reporter: string;
  levelBand: number;
  party: boolean;
  activeMinutes: number;
  exp: number;
  mesos: number;
  kills: number | null;
}

/** A typical value and the range most players fall in (the middle half). */
export interface Spread {
  mid: number;
  low: number;
  high: number;
}

export interface BandRates {
  /** The band's lowest level: 1, 5, 10, … */
  levelBand: number;
  party: boolean;
  reporters: number;
  sessions: number;
  expPerHour: Spread;
  mesosPerHour: Spread;
  /** Solo only: in a party the app can't count kills. */
  killsPerHour: Spread | null;
  /**
   * Solo only, as party kills muddy whose mesos were whose: the band's total mesos over its
   * total kills, and the spread of each session's own average.
   */
  mesosPerKill: { overall: number; sessions: Spread } | null;
}

/** The value at fraction `q` of a sorted list, linearly between neighbours. */
export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/** Rounded to about three significant figures, so no figure looks more exact than it is. */
export function roughly(x: number): number {
  if (!Number.isFinite(x) || x <= 0) return 0;
  return Number(x.toPrecision(3));
}

export function spread(values: number[]): Spread {
  const sorted = [...values].sort((a, b) => a - b);
  return { mid: roughly(quantile(sorted, 0.5)), low: roughly(quantile(sorted, 0.25)), high: roughly(quantile(sorted, 0.75)) };
}

/**
 * A map's training rates per level band, solo and party apart. A band shows only once
 * RATES_SHOW_REPORTERS different reporters are in it; reporters at weight 0 are left out.
 */
export function bandRates(samples: RateSample[], weights: Map<string, number>): BandRates[] {
  const groups = new Map<string, RateSample[]>();
  for (const s of samples) {
    if ((weights.get(s.reporter) ?? 0) <= 0 || s.activeMinutes < RATE_LIMITS.minMinutes) continue;
    const key = `${s.levelBand}:${s.party ? 1 : 0}`;
    const list = groups.get(key) ?? [];
    list.push(s);
    groups.set(key, list);
  }
  const out: BandRates[] = [];
  for (const list of groups.values()) {
    const reporters = new Set(list.map((s) => s.reporter)).size;
    if (reporters < RATES_SHOW_REPORTERS) continue;
    const { levelBand, party } = list[0];
    const hours = (s: RateSample) => s.activeMinutes / 60;
    const solo = party ? [] : list.filter((s) => s.kills != null && s.kills > 0);
    const kills = solo.reduce((sum, s) => sum + (s.kills ?? 0), 0);
    const mesos = solo.reduce((sum, s) => sum + s.mesos, 0);
    out.push({
      levelBand,
      party,
      reporters,
      sessions: list.length,
      expPerHour: spread(list.map((s) => s.exp / hours(s))),
      mesosPerHour: spread(list.map((s) => s.mesos / hours(s))),
      killsPerHour: solo.length ? spread(solo.map((s) => (s.kills ?? 0) / hours(s))) : null,
      mesosPerKill:
        solo.length && kills > 0
          ? { overall: Math.round((mesos / kills) * 10) / 10, sessions: spread(solo.map((s) => s.mesos / (s.kills ?? 1))) }
          : null,
    });
  }
  out.sort((a, b) => a.levelBand - b.levelBand || Number(a.party) - Number(b.party));
  return out;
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
