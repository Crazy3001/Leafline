// The two kinds of report: automatic map sessions and manual monster marks.

import { RATES, accountFrom, ipKey, isBanned, rateLimit, requireAccount, verifyTurnstile } from './guard';
import { HEAT_REACH, HeatSquare, JOB_BRANCHES, JobBranch, MapPart, RateStretch, checkSession, isLevelBand } from './rules';
import { Env, HttpError, SUBMISSION_LICENCE, dayOf, isCount, isId, json, now, readJson, sha256Hex } from './util';

const MAX_MAPS = 40;
const MAX_ITEMS_PER_MAP = 200;
const MAX_KILLS = 1_000_000;
const MAX_COUNT = 100_000;
const MAX_STRETCHES_PER_MAP = 12;
const MAX_EXP = 10_000_000_000;
const MAX_MESOS = 10_000_000_000;
const MAX_HEAT_SQUARES = 1024;

/**
 * Every field a map session upload may carry, as paths into its JSON. Anything else is refused, so
 * the app can't send more than this; test/wording.test.ts checks that the app's privacy wording
 * (src/lib/communityWording.ts) names each one.
 */
export const BATCH_FIELDS = {
  top: ['licence', 'sessionId', 'clientVersion', 'seconds', 'maps', 'installSecret', 'turnstileToken'],
  map: ['mapId', 'kills', 'items', 'rates', 'heat'],
  item: ['itemId', 'count'],
  rates: ['levelBand', 'party', 'job', 'activeMinutes', 'exp', 'mesos', 'kills'],
  heat: ['x', 'y', 'seconds'],
} as const;

function onlyKnown(o: Record<string, unknown>, known: readonly string[], where: string) {
  const extra = Object.keys(o).find((k) => !known.includes(k));
  if (extra !== undefined) throw new HttpError(400, `unknown ${where} field: ${extra}`);
}

/** Validates one training stretch; throws 400 with what is wrong. */
function parseStretch(r: unknown): RateStretch {
  if (!r || typeof r !== 'object') throw new HttpError(400, 'bad rates entry');
  onlyKnown(r as Record<string, unknown>, BATCH_FIELDS.rates, 'rates');
  const { levelBand, party, job, activeMinutes, exp, mesos, kills } = r as Record<string, unknown>;
  if (!isLevelBand(levelBand)) throw new HttpError(400, 'bad levelBand');
  if (typeof party !== 'boolean') throw new HttpError(400, 'bad party');
  if (job !== null && !JOB_BRANCHES.includes(job as JobBranch)) throw new HttpError(400, 'bad job');
  if (!isCount(activeMinutes, 1440) || activeMinutes === 0) throw new HttpError(400, 'bad activeMinutes');
  if (!isCount(exp, MAX_EXP)) throw new HttpError(400, 'bad exp');
  if (!isCount(mesos, MAX_MESOS)) throw new HttpError(400, 'bad mesos');
  if (kills !== null && !isCount(kills, MAX_KILLS)) throw new HttpError(400, 'bad kills in rates');
  if (party && kills !== null) throw new HttpError(400, 'a party stretch has no kills');
  return { levelBand, party, job: job as JobBranch | null, activeMinutes, exp, mesos, kills };
}

/** Validates one map's heat squares; throws 400 with what is wrong. */
function parseHeat(heat: unknown): HeatSquare[] {
  if (!Array.isArray(heat) || heat.length > MAX_HEAT_SQUARES) throw new HttpError(400, 'bad heat');
  const seen = new Set<string>();
  return heat.map((s) => {
    if (!s || typeof s !== 'object') throw new HttpError(400, 'bad heat entry');
    onlyKnown(s as Record<string, unknown>, BATCH_FIELDS.heat, 'heat');
    const { x, y, seconds } = s as Record<string, unknown>;
    const inReach = (v: unknown): v is number => Number.isInteger(v) && Math.abs(v as number) <= HEAT_REACH;
    if (!inReach(x) || !inReach(y)) throw new HttpError(400, 'bad heat square');
    const key = `${x},${y}`;
    if (seen.has(key)) throw new HttpError(400, 'repeated heat square');
    seen.add(key);
    if (!isCount(seconds, 86400) || seconds === 0) throw new HttpError(400, 'bad heat seconds');
    return { x, y, seconds };
  });
}

/** A map's heat as stored: "x,y,seconds" squares joined by ";". */
export const heatText = (heat: HeatSquare[]) => heat.map((s) => `${s.x},${s.y},${s.seconds}`).join(';');

function requireLicence(body: Record<string, unknown>) {
  if (body.licence !== SUBMISSION_LICENCE) {
    throw new HttpError(400, `reports are published under ${SUBMISSION_LICENCE}; send licence: "${SUBMISSION_LICENCE}" to agree`);
  }
}

export interface MapSessionBatch {
  sessionId: string;
  clientVersion: string;
  seconds: number;
  maps: MapPart[];
}

/** Validates the shape of a map session batch; throws 400 with what is wrong. */
export function parseBatch(body: Record<string, unknown>): MapSessionBatch {
  onlyKnown(body, BATCH_FIELDS.top, 'session');
  const { sessionId, clientVersion, seconds, maps } = body;
  if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(sessionId)) throw new HttpError(400, 'bad sessionId');
  if (typeof clientVersion !== 'string' || !/^[0-9A-Za-z.+-]{1,32}$/.test(clientVersion)) {
    throw new HttpError(400, 'bad clientVersion');
  }
  if (!isCount(seconds, 10 * 86400)) throw new HttpError(400, 'bad seconds');
  if (!Array.isArray(maps) || maps.length === 0 || maps.length > MAX_MAPS) throw new HttpError(400, 'bad maps');
  const seenMaps = new Set<number>();
  const parts: MapPart[] = maps.map((m) => {
    if (!m || typeof m !== 'object') throw new HttpError(400, 'bad map entry');
    onlyKnown(m as Record<string, unknown>, BATCH_FIELDS.map, 'map');
    const { mapId, kills, items, rates, heat } = m as Record<string, unknown>;
    if (!isId(mapId) || seenMaps.has(mapId)) throw new HttpError(400, 'bad or repeated mapId');
    seenMaps.add(mapId);
    if (!isCount(kills, MAX_KILLS)) throw new HttpError(400, 'bad kills');
    if (!Array.isArray(items) || items.length > MAX_ITEMS_PER_MAP) throw new HttpError(400, 'bad items');
    const seenItems = new Set<number>();
    const list = items.map((i) => {
      if (!i || typeof i !== 'object') throw new HttpError(400, 'bad item entry');
      onlyKnown(i as Record<string, unknown>, BATCH_FIELDS.item, 'item');
      const { itemId, count } = i as Record<string, unknown>;
      if (!isId(itemId) || seenItems.has(itemId)) throw new HttpError(400, 'bad or repeated itemId');
      seenItems.add(itemId);
      if (!isCount(count, MAX_COUNT) || count === 0) throw new HttpError(400, 'bad count');
      return { itemId, count };
    });
    if (rates !== undefined && (!Array.isArray(rates) || rates.length > MAX_STRETCHES_PER_MAP)) throw new HttpError(400, 'bad rates');
    return { mapId, kills, items: list, rates: (rates ?? []).map(parseStretch), ...(heat === undefined ? {} : { heat: parseHeat(heat) }) };
  });
  return { sessionId, clientVersion, seconds, maps: parts };
}

/** The best-paying monster's EXP on each map of the batch, where the reference data knows it. */
async function bestExpFor(env: Env, maps: MapPart[]): Promise<Map<number, number>> {
  const ids = maps.filter((m) => m.rates?.length).map((m) => m.mapId);
  const out = new Map<number, number>();
  if (!ids.length) return out;
  const rows = await env.DB.prepare(`SELECT map_id, best_exp FROM ref_map_exp WHERE map_id IN (${ids.map(() => '?').join(', ')})`)
    .bind(...ids)
    .all<{ map_id: number; best_exp: number }>();
  for (const r of rows.results) out.set(r.map_id, r.best_exp);
  return out;
}

/**
 * POST /v1/map-sessions: one shared session, sent once when it ends.
 * Signed in: a bearer token. Anonymous: `installSecret` (random, kept by the app) and a
 * Turnstile token. The answer is the same whether the session counted or was thrown out,
 * so the rules can't be probed.
 */
export async function postMapSession(request: Request, env: Env): Promise<Response> {
  await rateLimit(env, await ipKey(request, env), RATES.mapSessionPerIp);
  const body = await readJson(request);
  requireLicence(body);
  const batch = parseBatch(body);
  const t = now();

  let reporter: string;
  const account = await accountFrom(request, env);
  if (account) {
    if (await isBanned(env, 'account', String(account.id))) throw new HttpError(403, 'this account may not report');
    await rateLimit(env, `acct-map:${account.id}`, RATES.mapSessionPerAccount);
    reporter = `a:${account.id}`;
  } else {
    const secret = body.installSecret;
    if (typeof secret !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(secret)) {
      throw new HttpError(401, 'sign in, or send installSecret with a Turnstile token');
    }
    if (!(await verifyTurnstile(env, body.turnstileToken, request))) throw new HttpError(403, 'Turnstile check failed');
    const installId = await sha256Hex(secret);
    if (await isBanned(env, 'install', installId)) throw new HttpError(403, 'this install may not report');
    await rateLimit(env, `inst-map:${installId}`, RATES.mapSessionPerInstall);
    await env.DB.prepare(
      `INSERT INTO installs (id, created_at, last_seen_at) VALUES (?1, ?2, ?2)
       ON CONFLICT (id) DO UPDATE SET last_seen_at = ?2`,
    )
      .bind(installId, t)
      .run();
    reporter = `i:${installId}`;
  }

  const verdict = checkSession(batch.seconds, batch.maps, await bestExpFor(env, batch.maps));
  const status = verdict.ok ? 'ok' : 'rejected';
  const reason = verdict.ok ? null : verdict.reason;
  const day = dayOf(t);
  let stored = 0;
  for (const part of batch.maps) {
    const row = await env.DB.prepare(
      `INSERT INTO map_reports (reporter, session_key, map_id, kills, seconds, client_version, received_at, day, status, reject_reason)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
       ON CONFLICT (reporter, session_key, map_id) DO NOTHING
       RETURNING id`,
    )
      .bind(reporter, batch.sessionId, part.mapId, part.kills, batch.seconds, batch.clientVersion, t, day, status, reason)
      .first<{ id: number }>();
    if (!row) continue; // already sent: once per session
    stored++;
    if (status === 'ok' && part.rates?.length) {
      await env.DB.batch(
        part.rates.map((r) =>
          env.DB.prepare(
            `INSERT INTO map_report_rates (report_id, level_band, party, job, active_minutes, exp, mesos, kills)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
          ).bind(row.id, r.levelBand, r.party ? 1 : 0, r.job, r.activeMinutes, r.exp, r.mesos, r.kills),
        ),
      );
    }
    if (status === 'ok' && part.heat?.length) {
      await env.DB.prepare('INSERT INTO map_report_heat (report_id, squares) VALUES (?1, ?2)').bind(row.id, heatText(part.heat)).run();
    }
    if (status === 'ok' && part.items.length > 0) {
      await env.DB.batch(
        part.items.map((i) =>
          env.DB.prepare('INSERT INTO map_report_items (report_id, item_id, count) VALUES (?1, ?2, ?3)').bind(
            row.id,
            i.itemId,
            i.count,
          ),
        ),
      );
    }
  }
  return json({ received: true, duplicate: stored === 0 });
}

/** PUT /v1/monster-reports: set (or update) the account's mark on a monster+item pair. */
export async function putMonsterReport(request: Request, env: Env): Promise<Response> {
  const account = await requireAccount(request, env);
  await rateLimit(env, `acct-mon:${account.id}`, RATES.monsterReportPerAccount);
  const body = await readJson(request, 4096);
  requireLicence(body);
  const { monsterId, itemId } = body;
  const mapId = body.mapId ?? null;
  if (!isId(monsterId) || !isId(itemId)) throw new HttpError(400, 'bad monsterId or itemId');
  if (mapId !== null && !isId(mapId)) throw new HttpError(400, 'bad mapId');
  const t = now();
  await env.DB.prepare(
    `INSERT INTO monster_reports (account_id, monster_id, item_id, map_id, created_at, day)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT (account_id, monster_id, item_id) DO UPDATE SET map_id = excluded.map_id`,
  )
    .bind(account.id, monsterId, itemId, mapId, t, dayOf(t))
    .run();
  return json({ ok: true, monsterId, itemId, mapId });
}

/** DELETE /v1/monster-reports?monsterId=&itemId=: take the mark back. */
export async function deleteMonsterReport(request: Request, env: Env, url: URL): Promise<Response> {
  const account = await requireAccount(request, env);
  await rateLimit(env, `acct-mon:${account.id}`, RATES.monsterReportPerAccount);
  const monsterId = Number(url.searchParams.get('monsterId'));
  const itemId = Number(url.searchParams.get('itemId'));
  if (!isId(monsterId) || !isId(itemId)) throw new HttpError(400, 'bad monsterId or itemId');
  const res = await env.DB.prepare('DELETE FROM monster_reports WHERE account_id = ?1 AND monster_id = ?2 AND item_id = ?3')
    .bind(account.id, monsterId, itemId)
    .run();
  return json({ ok: true, removed: (res.meta?.changes ?? 0) > 0 });
}

/** GET /v1/monster-reports/mine: the account's own marks, so the app can show them as set. */
export async function myMonsterReports(request: Request, env: Env): Promise<Response> {
  const account = await requireAccount(request, env);
  const { results } = await env.DB.prepare(
    `SELECT monster_id AS monsterId, item_id AS itemId, map_id AS mapId, day
     FROM monster_reports WHERE account_id = ?1 ORDER BY created_at DESC LIMIT 2000`,
  )
    .bind(account.id)
    .all();
  return json({ reports: results });
}
