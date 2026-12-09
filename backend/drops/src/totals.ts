// The scheduled job: tidy up, refresh reference data, fill the review queue and publish the
// totals as JSON per map and per monster.

import { RATE_ROW_TTL } from './guard';
import { syncRef } from './refdata';
import {
  BandRates,
  CommunityHeat,
  MapTotals,
  ReporterHeat,
  RateSample,
  MonsterItemTotal,
  ReporterItemRow,
  ReporterMapSessions,
  SESSIONS_PER_REPORTER_PER_MAP,
  bandRates,
  communityHeat,
  mapTotals,
  markFitsMap,
  monsterPairReview,
  monsterTotals,
  reporterWeight,
} from './rules';
import { ATTRIBUTION, Env, LICENCE_TEXT, chunks, now } from './util';

const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};
const pairKey = (a: number, b: number) => `${a}:${b}`;

/** Deletes what has expired: rate-limit rows (hashed IPs), sign-in flows, codes and tokens. */
export async function cleanup(env: Env): Promise<void> {
  const t = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM rate_limits WHERE expires_at < ?1').bind(t),
    env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?1').bind(t - RATE_ROW_TTL),
    env.DB.prepare('DELETE FROM oauth_flows WHERE created_at < ?1').bind(t - 3600),
    env.DB.prepare('DELETE FROM oauth_codes WHERE expires_at < ?1').bind(t),
    env.DB.prepare('DELETE FROM auth_sessions WHERE expires_at < ?1').bind(t),
  ]);
}

/** A reporter's key as map_reports stores it: 'i:<install id>' or 'a:<account id>'. */
export const reporterKey = (kind: string, subject: string) => (kind === 'install' ? `i:${subject}` : `a:${subject}`);

async function bannedKeys(env: Env): Promise<Set<string>> {
  const bans = await env.DB.prepare('SELECT kind, subject FROM bans').all<{ kind: string; subject: string }>();
  return new Set(bans.results.map((b) => reporterKey(b.kind, b.subject)));
}

export interface ReporterSummary {
  ok: number;
  rejected: number;
  first: number;
  last: number;
  /** The trust weight the totals use; 0 when banned. */
  weight: number;
  banned: boolean;
}

/**
 * Every map reporter's record and trust weight, from their whole history. `only` limits it to one
 * reporter (for the moderators' look-up).
 */
export async function reporterRecords(env: Env, t: number, only?: string): Promise<Map<string, ReporterSummary>> {
  const banned = await bannedKeys(env);
  const sql = `SELECT reporter, SUM(status = 'ok') AS ok, SUM(status = 'rejected') AS rejected,
                      MIN(received_at) AS first, MAX(received_at) AS last
               FROM map_reports ${only ? 'WHERE reporter = ?1' : ''} GROUP BY reporter`;
  const stmt = env.DB.prepare(sql);
  const rows = await (only ? stmt.bind(only) : stmt).all<{ reporter: string; ok: number; rejected: number; first: number; last: number }>();
  const out = new Map<string, ReporterSummary>();
  for (const r of rows.results) {
    const isBanned = banned.has(r.reporter);
    const weight = isBanned
      ? 0
      : reporterWeight(
          { kind: r.reporter.startsWith('a:') ? 'account' : 'install', okSessions: r.ok, rejectedSessions: r.rejected, firstSeenAt: r.first },
          t,
        );
    out.set(r.reporter, { ok: r.ok, rejected: r.rejected, first: r.first, last: r.last, weight, banned: isBanned });
  }
  return out;
}

export interface BuildResult {
  maps: number;
  monsters: number;
  queued: number;
}

/** Works out every total and writes the published JSON. */
export async function buildTotals(env: Env): Promise<BuildResult> {
  const t = now();
  const db = env.DB;

  // Trust weight per reporter, from their whole record; banned reporters are left out.
  const banned = await bannedKeys(env);
  const records = await reporterRecords(env, t);
  const weights = new Map<string, number>();
  for (const [key, r] of records) if (!r.banned) weights.set(key, r.weight);

  // Each reporter's latest sessions per map, so no one reporter outweighs the rest.
  const capped = `WITH r AS (
      SELECT id, map_id, reporter, kills, day FROM (
        SELECT id, map_id, reporter, kills, day,
               ROW_NUMBER() OVER (PARTITION BY map_id, reporter ORDER BY received_at DESC, id DESC) AS rn
        FROM map_reports WHERE status = 'ok'
      ) WHERE rn <= ${SESSIONS_PER_REPORTER_PER_MAP}
    )`;
  const sessionRows = await db
    .prepare(`${capped} SELECT map_id, reporter, COUNT(*) AS sessions, SUM(kills) AS kills FROM r GROUP BY map_id, reporter`)
    .all<{ map_id: number; reporter: string; sessions: number; kills: number }>();
  const itemRows = await db
    .prepare(
      `${capped} SELECT r.map_id, r.reporter, i.item_id, COUNT(*) AS sessions_with, SUM(i.count) AS quantity,
                        GROUP_CONCAT(DISTINCT r.day) AS days
       FROM r JOIN map_report_items i ON i.report_id = r.id
       GROUP BY r.map_id, r.reporter, i.item_id`,
    )
    .all<{ map_id: number; reporter: string; item_id: number; sessions_with: number; quantity: number; days: string }>();

  const rateRows = await db
    .prepare(
      `${capped} SELECT r.map_id, r.reporter, x.level_band, x.party, x.active_minutes, x.exp, x.mesos, x.kills
       FROM r JOIN map_report_rates x ON x.report_id = r.id`,
    )
    .all<{ map_id: number; reporter: string; level_band: number; party: number; active_minutes: number; exp: number; mesos: number; kills: number | null }>();
  const ratesByMap = new Map<number, RateSample[]>();
  for (const x of rateRows.results) {
    push(ratesByMap, x.map_id, {
      reporter: x.reporter,
      levelBand: x.level_band,
      party: x.party === 1,
      activeMinutes: x.active_minutes,
      exp: x.exp,
      mesos: x.mesos,
      kills: x.kills,
    });
  }

  // Where players stood: each reporter's squares added up per map, over their counted sessions.
  const heatRows = await db
    .prepare(`${capped} SELECT r.map_id, r.reporter, h.squares FROM r JOIN map_report_heat h ON h.report_id = r.id`)
    .all<{ map_id: number; reporter: string; squares: string }>();
  const heatByMap = new Map<number, Map<string, ReporterHeat>>();
  for (const h of heatRows.results) {
    const byReporter = heatByMap.get(h.map_id) ?? new Map<string, ReporterHeat>();
    heatByMap.set(h.map_id, byReporter);
    const mine = byReporter.get(h.reporter) ?? { reporter: h.reporter, squares: new Map<string, number>() };
    byReporter.set(h.reporter, mine);
    for (const square of h.squares.split(';')) {
      const [x, y, seconds] = square.split(',').map(Number);
      if (!Number.isFinite(seconds)) continue;
      const key = `${x},${y}`;
      mine.squares.set(key, (mine.squares.get(key) ?? 0) + seconds);
    }
  }

  const sessionsByMap = new Map<number, ReporterMapSessions[]>();
  for (const s of sessionRows.results) push(sessionsByMap, s.map_id, { reporter: s.reporter, sessions: s.sessions, kills: s.kills });
  const itemsByMap = new Map<number, ReporterItemRow[]>();
  for (const i of itemRows.results) {
    push(itemsByMap, i.map_id, {
      reporter: i.reporter,
      itemId: i.item_id,
      sessionsWith: i.sessions_with,
      quantity: i.quantity,
      days: i.days ? i.days.split(',') : [],
    });
  }

  // Reference data: monsters per map, items per monster, and so items known per map.
  const mm = await db.prepare('SELECT monster_id, map_id FROM ref_monster_maps').all<{ monster_id: number; map_id: number }>();
  const mi = await db.prepare('SELECT monster_id, item_id FROM ref_monster_items').all<{ monster_id: number; item_id: number }>();
  const monsterMaps = new Map<number, Set<number>>();
  for (const r of mm.results) {
    const set = monsterMaps.get(r.monster_id) ?? new Set();
    set.add(r.map_id);
    monsterMaps.set(r.monster_id, set);
  }
  const monsterItems = new Set(mi.results.map((r) => pairKey(r.monster_id, r.item_id)));
  const knownByMap = new Map<number, Set<number>>();
  const itemMaps = new Map<number, Set<number>>();
  const addItemMap = (item: number, map: number) => {
    const set = itemMaps.get(item) ?? new Set();
    set.add(map);
    itemMaps.set(item, set);
  };
  for (const r of mi.results) {
    for (const map of monsterMaps.get(r.monster_id) ?? []) {
      const set = knownByMap.get(map) ?? new Set();
      set.add(r.item_id);
      knownByMap.set(map, set);
      addItemMap(r.item_id, map);
    }
  }

  const reviews = await db.prepare('SELECT kind, place_id, item_id, status FROM review_queue').all<{
    kind: string;
    place_id: number;
    item_id: number;
    status: string;
  }>();
  const approvedMap = new Set<string>();
  const heldMonster = new Set<string>();
  const queuedMonster = new Set<string>();
  for (const r of reviews.results) {
    if (r.kind === 'monster_item') queuedMonster.add(pairKey(r.place_id, r.item_id));
    if (r.kind === 'map_item' && r.status === 'approved') approvedMap.add(pairKey(r.place_id, r.item_id));
    if (r.kind === 'monster_item' && r.status !== 'approved') heldMonster.add(pairKey(r.place_id, r.item_id));
  }

  const queue: { kind: string; place: number; item: number; reason: string; reporters: number }[] = [];

  // Maps.
  const maps: (MapTotals & { rates: BandRates[]; heat: CommunityHeat | null })[] = [];
  for (const [mapId, sessions] of sessionsByMap) {
    const rows = itemsByMap.get(mapId) ?? [];
    const known = knownByMap.get(mapId) ?? new Set<number>();
    const approved = new Set<number>();
    const unknownReporters = new Map<number, Set<string>>();
    for (const row of rows) {
      if (known.has(row.itemId) || !weights.get(row.reporter)) continue;
      if (approvedMap.has(pairKey(mapId, row.itemId))) approved.add(row.itemId);
      else {
        const set = unknownReporters.get(row.itemId) ?? new Set();
        set.add(row.reporter);
        unknownReporters.set(row.itemId, set);
      }
    }
    for (const [item, reporters] of unknownReporters) {
      queue.push({ kind: 'map_item', place: mapId, item, reason: 'not on any known drop table for this map', reporters: reporters.size });
    }
    const totals = mapTotals({ mapId, sessions, items: rows, weights, known, approved });
    for (const item of totals.items) addItemMap(item.itemId, mapId);
    for (const item of approved) addItemMap(item, mapId);
    maps.push({
      ...totals,
      rates: bandRates(ratesByMap.get(mapId) ?? [], weights),
      heat: communityHeat([...(heatByMap.get(mapId)?.values() ?? [])], weights),
    });
  }

  // Monsters, from the manual marks.
  const marks = await db
    .prepare('SELECT account_id, monster_id, item_id, map_id, day FROM monster_reports')
    .all<{ account_id: number; monster_id: number; item_id: number; map_id: number | null; day: string }>();
  const marksByMonster = new Map<number, { accountId: number; itemId: number; day: string }[]>();
  for (const m of marks.results) {
    if (banned.has(`a:${m.account_id}`)) continue;
    const lives = monsterMaps.get(m.monster_id) ?? new Set<number>();
    if (!markFitsMap(lives, m.map_id)) continue;
    push(marksByMonster, m.monster_id, { accountId: m.account_id, itemId: m.item_id, day: m.day });
  }
  const monsters: { monsterId: number; items: MonsterItemTotal[] }[] = [];
  for (const [monsterId, list] of marksByMonster) {
    const lives = monsterMaps.get(monsterId) ?? new Set<number>();
    const known = new Set<number>();
    const held = new Set<number>();
    const byItem = new Map<number, Set<number>>();
    for (const m of list) {
      const set = byItem.get(m.itemId) ?? new Set();
      set.add(m.accountId);
      byItem.set(m.itemId, set);
    }
    for (const [itemId, accounts] of byItem) {
      const key = pairKey(monsterId, itemId);
      const knownPair = monsterItems.has(key);
      if (knownPair) known.add(itemId);
      const reason = monsterPairReview(lives, itemMaps.get(itemId) ?? new Set(), knownPair);
      const queued = queuedMonster.has(key);
      if (reason && !queued) held.add(itemId);
      // New pairs needing a look go in; pairs already queued get their reporter count updated.
      if (reason || queued) {
        queue.push({ kind: 'monster_item', place: monsterId, item: itemId, reason: reason ?? '', reporters: accounts.size });
      }
      if (heldMonster.has(key)) held.add(itemId);
    }
    monsters.push({ monsterId, items: monsterTotals({ monsterId, marks: list, known, held }) });
  }

  // Review queue: new pairs go in as open; pairs already there get their reporter count updated.
  const queueStatements = queue.map((q) =>
    db
      .prepare(
        `INSERT INTO review_queue (kind, place_id, item_id, reason, reporters, first_at, last_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
         ON CONFLICT (kind, place_id, item_id) DO UPDATE SET reporters = excluded.reporters, last_at = excluded.last_at`,
      )
      .bind(q.kind, q.place, q.item, q.reason || 'held for review', q.reporters, t),
  );
  for (const part of chunks(queueStatements, 50)) await db.batch(part);

  // Published JSON.
  const header = (kind: string, id: number) => ({ schema: 1, kind, id, updatedAt: t, licence: LICENCE_TEXT, attribution: ATTRIBUTION });
  const docs: [string, unknown][] = [];
  for (const m of maps) {
    docs.push([
      `map/${m.mapId}`,
      { ...header('map', m.mapId), sessions: m.sessions, reporters: m.reporters, kills: m.kills, items: m.items, rates: m.rates, ...(m.heat ? { heat: m.heat } : {}) },
    ]);
  }
  for (const m of monsters) docs.push([`monster/${m.monsterId}`, { ...header('monster', m.monsterId), items: m.items }]);
  docs.push([
    'index',
    {
      schema: 1,
      kind: 'index',
      updatedAt: t,
      licence: LICENCE_TEXT,
      attribution: ATTRIBUTION,
      maps: maps.map((m) => ({ id: m.mapId, sessions: m.sessions, items: m.items.length })),
      monsters: monsters.map((m) => ({ id: m.monsterId, items: m.items.length })),
    },
  ]);
  const writes = docs.map(([key, doc]) =>
    db
      .prepare(
        `INSERT INTO published (key, json, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT (key) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
      )
      .bind(key, JSON.stringify(doc), t),
  );
  for (const part of chunks(writes, 50)) await db.batch(part);
  await db.prepare('DELETE FROM published WHERE updated_at < ?1').bind(t).run();

  return { maps: maps.length, monsters: monsters.length, queued: queue.length };
}

/** The cron entry point. */
export async function scheduledJob(env: Env): Promise<BuildResult & { ref: string }> {
  await cleanup(env);
  let ref = 'fresh';
  try {
    const r = await syncRef(env);
    ref = r.synced ? 'synced' : 'fresh';
  } catch (e) {
    ref = `failed: ${(e as Error).message}`;
  }
  return { ...(await buildTotals(env)), ref };
}
