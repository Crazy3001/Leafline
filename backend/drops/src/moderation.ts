// Moderator endpoints. Moderators are the account IDs listed in ADMIN_ACCOUNTS.
//
//   GET    /v1/admin/review?status=open|approved|rejected   the queue, with reporters, weights, days, drop-table status
//   POST   /v1/admin/review/:id        {decision: approved|rejected|open, note?}
//   GET    /v1/admin/reporter/:who     an install or account: record, weight, ban, recent sessions
//   GET    /v1/admin/bans
//   POST   /v1/admin/bans              {kind, subject, reason}
//   POST   /v1/admin/unban             {kind, subject, reason}
//   DELETE /v1/admin/bans/:kind/:subject?reason=
//   GET    /v1/admin/rejected?days=7   recent thrown-out sessions and why
//   GET    /v1/admin/reports?map=&reporter=&item=&status=
//   GET    /v1/admin/stats             sessions per day, reporters, top maps
//   GET    /v1/admin/log               what moderators did
//   POST   /v1/admin/rebuild
//   POST   /v1/admin/sync-ref
//
// scripts/moderate.mjs does the same against the live D1 through wrangler; keep the two in step.

import { Account, requireAdmin } from './guard';
import { syncRef } from './refdata';
import { ReporterSummary, buildTotals, reporterKey, reporterRecords } from './totals';
import { Env, HttpError, isId, json, now, readJson } from './util';

const INSTALL_ID = /^[0-9a-f]{64}$/;
const ACCOUNT_ID = /^[0-9]{1,12}$/;

type Action = 'approve' | 'reject' | 'reopen' | 'ban' | 'unban' | 'rebuild';

async function log(env: Env, admin: Account, action: Action, target: string | null, reason: string | null): Promise<void> {
  await env.DB.prepare('INSERT INTO moderation_log (at, by, action, target, reason) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(now(), `account:${admin.id}`, action, target, reason)
    .run();
}

const text = (x: unknown, max = 500): string | null => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : null);

/**
 * Finds a reporter from what a moderator typed: 'i:<install id>', 'a:<account id>', a bare install
 * ID or account ID, or the first 8+ characters of an install ID.
 */
export async function findReporter(env: Env, raw: string): Promise<{ key: string; kind: 'install' | 'account'; subject: string }> {
  const who = raw.trim().toLowerCase();
  const bare = who.replace(/^[ia]:/, '');
  if (who.startsWith('a:') || (!who.startsWith('i:') && ACCOUNT_ID.test(bare))) {
    if (!ACCOUNT_ID.test(bare)) throw new HttpError(400, 'an account ID is a number');
    return { key: `a:${bare}`, kind: 'account', subject: bare };
  }
  if (INSTALL_ID.test(bare)) return { key: `i:${bare}`, kind: 'install', subject: bare };
  if (!/^[0-9a-f]{8,63}$/.test(bare)) throw new HttpError(400, 'give an install ID (or its first 8+ characters) or an account ID');
  const { results } = await env.DB.prepare(
    `SELECT reporter FROM map_reports WHERE reporter LIKE ?1 GROUP BY reporter
     UNION SELECT 'i:' || subject FROM bans WHERE kind = 'install' AND subject LIKE ?2 LIMIT 2`,
  )
    .bind(`i:${bare}%`, `${bare}%`)
    .all<{ reporter: string }>();
  if (results.length === 0) throw new HttpError(404, 'no install starts with that');
  if (results.length > 1) throw new HttpError(400, 'more than one install starts with that; give more of it');
  const subject = results[0].reporter.slice(2);
  return { key: results[0].reporter, kind: 'install', subject };
}

interface ReviewRow {
  id: number;
  kind: 'map_item' | 'monster_item';
  placeId: number;
  itemId: number;
  reason: string;
  reporters: number;
  firstAt: number;
  lastAt: number;
  status: string;
  decidedBy: number | null;
  decidedAt: number | null;
  note: string | null;
}

/** Who reported a queued pair, how much each weighs, on which days, and whether a drop table knows it. */
async function reviewDetails(env: Env, row: ReviewRow, records: Map<string, ReporterSummary>, banned: Set<string>) {
  const weightOf = (key: string, fallback: number) => (banned.has(key) ? 0 : (records.get(key)?.weight ?? fallback));
  let reporters: { reporter: string; weight: number; sessions: number; quantity: number | null; days: string[] }[];
  let known: boolean;
  if (row.kind === 'map_item') {
    const { results } = await env.DB.prepare(
      `SELECT m.reporter, COUNT(*) AS sessions, SUM(i.count) AS quantity, GROUP_CONCAT(DISTINCT m.day) AS days
       FROM map_reports m JOIN map_report_items i ON i.report_id = m.id
       WHERE m.status = 'ok' AND m.map_id = ?1 AND i.item_id = ?2 GROUP BY m.reporter`,
    )
      .bind(row.placeId, row.itemId)
      .all<{ reporter: string; sessions: number; quantity: number; days: string | null }>();
    reporters = results.map((r) => ({
      reporter: r.reporter,
      weight: weightOf(r.reporter, 0),
      sessions: r.sessions,
      quantity: r.quantity,
      days: r.days ? r.days.split(',') : [],
    }));
    known =
      (await env.DB.prepare(
        `SELECT 1 AS x FROM ref_monster_items mi JOIN ref_monster_maps mm ON mm.monster_id = mi.monster_id
         WHERE mm.map_id = ?1 AND mi.item_id = ?2 LIMIT 1`,
      )
        .bind(row.placeId, row.itemId)
        .first()) !== null;
  } else {
    const { results } = await env.DB.prepare('SELECT account_id, day FROM monster_reports WHERE monster_id = ?1 AND item_id = ?2')
      .bind(row.placeId, row.itemId)
      .all<{ account_id: number; day: string }>();
    reporters = results.map((r) => {
      const key = `a:${r.account_id}`;
      return { reporter: key, weight: weightOf(key, 1), sessions: 1, quantity: null, days: [r.day] };
    });
    known =
      (await env.DB.prepare('SELECT 1 AS x FROM ref_monster_items WHERE monster_id = ?1 AND item_id = ?2')
        .bind(row.placeId, row.itemId)
        .first()) !== null;
  }
  const knownAnywhere =
    known || (await env.DB.prepare('SELECT 1 AS x FROM ref_monster_items WHERE item_id = ?1 LIMIT 1').bind(row.itemId).first()) !== null;
  const days = [...new Set(reporters.flatMap((r) => r.days))].sort();
  reporters.sort((a, b) => b.weight - a.weight || b.sessions - a.sessions);
  return {
    ...row,
    reporterList: reporters,
    weightedReporters: Math.round(reporters.reduce((sum, r) => sum + r.weight, 0) * 100) / 100,
    days: days.length,
    firstDay: days[0] ?? null,
    lastDay: days[days.length - 1] ?? null,
    known,
    knownAnywhere,
  };
}

async function bannedSet(env: Env): Promise<Set<string>> {
  const { results } = await env.DB.prepare('SELECT kind, subject FROM bans').all<{ kind: string; subject: string }>();
  return new Set(results.map((b) => reporterKey(b.kind, b.subject)));
}

function banTarget(body: Record<string, unknown>): { kind: 'install' | 'account'; subject: string } {
  const { kind, subject } = body;
  if (kind !== 'install' && kind !== 'account') throw new HttpError(400, 'kind must be install or account');
  if (typeof subject !== 'string' || !(kind === 'install' ? INSTALL_ID : ACCOUNT_ID).test(subject)) {
    throw new HttpError(400, 'subject must be an install ID (64 hex) or an account ID');
  }
  return { kind, subject };
}

async function unban(env: Env, admin: Account, kind: 'install' | 'account', subject: string, reason: string | null): Promise<Response> {
  const res = await env.DB.prepare('DELETE FROM bans WHERE kind = ?1 AND subject = ?2').bind(kind, subject).run();
  const removed = Boolean(res.meta?.changes);
  if (removed) await log(env, admin, 'unban', `${kind}:${subject}`, reason);
  return json({ ok: true, removed });
}

export async function moderation(request: Request, env: Env, url: URL, path: string[]): Promise<Response> {
  const admin = await requireAdmin(request, env);
  const [section, a, b] = path;
  const method = request.method;

  if (section === 'review' && method === 'GET' && !a) {
    const status = url.searchParams.get('status') ?? 'open';
    if (!['open', 'approved', 'rejected'].includes(status)) throw new HttpError(400, 'bad status');
    const { results } = await env.DB.prepare(
      `SELECT id, kind, place_id AS placeId, item_id AS itemId, reason, reporters, first_at AS firstAt, last_at AS lastAt,
              status, decided_by AS decidedBy, decided_at AS decidedAt, note
       FROM review_queue WHERE status = ?1 ORDER BY reporters DESC, first_at LIMIT 200`,
    )
      .bind(status)
      .all<ReviewRow>();
    const records = await reporterRecords(env, now());
    const banned = await bannedSet(env);
    const review = await Promise.all(results.map((row) => reviewDetails(env, row, records, banned)));
    return json({ review });
  }

  if (section === 'review' && method === 'POST' && a) {
    const id = Number(a);
    const body = await readJson(request, 4096);
    const decision = body.decision;
    if (!isId(id) || (decision !== 'approved' && decision !== 'rejected' && decision !== 'open')) {
      throw new HttpError(400, 'decision must be approved, rejected or open');
    }
    const note = text(body.note);
    const row = await env.DB.prepare(
      'UPDATE review_queue SET status = ?1, decided_by = ?2, decided_at = ?3, note = ?4 WHERE id = ?5 RETURNING kind, place_id, item_id',
    )
      .bind(decision, decision === 'open' ? null : admin.id, decision === 'open' ? null : now(), note, id)
      .first<{ kind: string; place_id: number; item_id: number }>();
    if (!row) throw new HttpError(404, 'no such review entry');
    const action = decision === 'approved' ? 'approve' : decision === 'rejected' ? 'reject' : 'reopen';
    await log(env, admin, action, `review:${id} ${row.kind} ${row.place_id}/${row.item_id}`, note);
    return json({ ok: true });
  }

  if (section === 'reporter' && method === 'GET' && a) {
    const who = await findReporter(env, decodeURIComponent(a));
    const record = (await reporterRecords(env, now(), who.key)).get(who.key) ?? null;
    const ban = await env.DB.prepare('SELECT reason, created_at AS createdAt, created_by AS createdBy FROM bans WHERE kind = ?1 AND subject = ?2')
      .bind(who.kind, who.subject)
      .first();
    const { results: sessions } = await env.DB.prepare(
      `SELECT m.id, m.session_key AS sessionKey, m.map_id AS mapId, m.kills, m.seconds, m.client_version AS clientVersion,
              m.day, m.received_at AS receivedAt, m.status, m.reject_reason AS rejectReason,
              (SELECT json_group_array(json_object('itemId', item_id, 'count', count)) FROM map_report_items WHERE report_id = m.id) AS items
       FROM map_reports m WHERE m.reporter = ?1 ORDER BY m.received_at DESC, m.id DESC LIMIT 50`,
    )
      .bind(who.key)
      .all<Record<string, unknown> & { items: string }>();
    let account = null;
    let monsterReports: unknown[] = [];
    if (who.kind === 'account') {
      account = await env.DB.prepare('SELECT provider, created_at AS createdAt, last_seen_at AS lastSeenAt FROM accounts WHERE id = ?1')
        .bind(Number(who.subject))
        .first();
      monsterReports = (
        await env.DB.prepare(
          `SELECT monster_id AS monsterId, item_id AS itemId, map_id AS mapId, day FROM monster_reports
           WHERE account_id = ?1 ORDER BY created_at DESC LIMIT 50`,
        )
          .bind(Number(who.subject))
          .all()
      ).results;
    } else {
      account = await env.DB.prepare('SELECT created_at AS createdAt, last_seen_at AS lastSeenAt FROM installs WHERE id = ?1')
        .bind(who.subject)
        .first();
    }
    const all = record ? record.ok + record.rejected : 0;
    return json({
      ...who,
      seen: account,
      banned: ban,
      record: record && {
        ok: record.ok,
        rejected: record.rejected,
        rejectedPercent: all ? Math.round((1000 * record.rejected) / all) / 10 : 0,
        firstAt: record.first,
        lastAt: record.last,
        weight: record.weight,
      },
      weight: ban ? 0 : (record?.weight ?? (who.kind === 'account' ? 1 : null)),
      sessions: sessions.map((s) => ({ ...s, items: JSON.parse(s.items ?? '[]') })),
      monsterReports,
    });
  }

  if (section === 'bans' && method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT kind, subject, reason, created_at AS createdAt, created_by AS createdBy FROM bans ORDER BY created_at DESC',
    ).all();
    return json({ bans: results });
  }

  if (section === 'bans' && method === 'POST') {
    const body = await readJson(request, 4096);
    const { kind, subject } = banTarget(body);
    const reason = text(body.reason);
    if (!reason) throw new HttpError(400, 'give a reason');
    await env.DB.prepare(
      `INSERT INTO bans (kind, subject, reason, created_at, created_by) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (kind, subject) DO UPDATE SET reason = excluded.reason`,
    )
      .bind(kind, subject, reason, now(), admin.id)
      .run();
    if (kind === 'account') await env.DB.prepare('DELETE FROM auth_sessions WHERE account_id = ?1').bind(Number(subject)).run();
    await log(env, admin, 'ban', `${kind}:${subject}`, reason);
    return json({ ok: true });
  }

  if (section === 'unban' && method === 'POST') {
    const body = await readJson(request, 4096);
    const { kind, subject } = banTarget(body);
    const reason = text(body.reason);
    if (!reason) throw new HttpError(400, 'give a reason');
    return unban(env, admin, kind, subject, reason);
  }

  if (section === 'bans' && method === 'DELETE' && a && b) {
    const { kind, subject } = banTarget({ kind: a, subject: b });
    return unban(env, admin, kind, subject, text(url.searchParams.get('reason')));
  }

  if (section === 'rejected' && method === 'GET') {
    const days = Math.min(90, Math.max(1, Number(url.searchParams.get('days')) || 7));
    const since = now() - days * 86400;
    const { results: sessions } = await env.DB.prepare(
      `SELECT id, reporter, map_id AS mapId, kills, seconds, client_version AS clientVersion, day, received_at AS receivedAt,
              reject_reason AS rejectReason
       FROM map_reports WHERE status = 'rejected' AND received_at >= ?1 ORDER BY received_at DESC, id DESC LIMIT 200`,
    )
      .bind(since)
      .all();
    const { results: reasons } = await env.DB.prepare(
      `SELECT reject_reason AS reason, COUNT(*) AS sessions, COUNT(DISTINCT reporter) AS reporters
       FROM map_reports WHERE status = 'rejected' AND received_at >= ?1 GROUP BY reject_reason ORDER BY sessions DESC`,
    )
      .bind(since)
      .all();
    return json({ days, reasons, sessions });
  }

  if (section === 'reports' && method === 'GET') {
    // Recent map reports, to find who sent a strange pair. Filter by map, reporter, item or status.
    const mapId = url.searchParams.get('map');
    const reporter = url.searchParams.get('reporter');
    const itemId = url.searchParams.get('item');
    const status = url.searchParams.get('status');
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (mapId) {
      where.push(`m.map_id = ?${args.length + 1}`);
      args.push(Number(mapId));
    }
    if (reporter) {
      where.push(`m.reporter = ?${args.length + 1}`);
      args.push(reporter);
    }
    if (itemId) {
      where.push(`EXISTS (SELECT 1 FROM map_report_items x WHERE x.report_id = m.id AND x.item_id = ?${args.length + 1})`);
      args.push(Number(itemId));
    }
    if (status === 'ok' || status === 'rejected') {
      where.push(`m.status = ?${args.length + 1}`);
      args.push(status);
    }
    const { results } = await env.DB.prepare(
      `SELECT m.id, m.reporter, m.map_id AS mapId, m.kills, m.seconds, m.client_version AS clientVersion, m.day, m.status,
              m.reject_reason AS rejectReason,
              (SELECT json_group_array(json_object('itemId', item_id, 'count', count)) FROM map_report_items WHERE report_id = m.id) AS items
       FROM map_reports m ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY m.received_at DESC LIMIT 200`,
    )
      .bind(...args)
      .all();
    return json({ reports: results });
  }

  if (section === 'stats' && method === 'GET') {
    const since = (days: number) => now() - days * 86400;
    const perDay = await env.DB.prepare(
      `SELECT day, SUM(status = 'ok') AS ok, SUM(status = 'rejected') AS rejected, COUNT(DISTINCT reporter) AS reporters
       FROM map_reports WHERE received_at >= ?1 GROUP BY day ORDER BY day DESC`,
    )
      .bind(since(14))
      .all();
    const reporters = await env.DB.prepare(
      `SELECT COUNT(DISTINCT reporter) AS total,
              COUNT(DISTINCT CASE WHEN reporter LIKE 'a:%' THEN reporter END) AS accounts,
              COUNT(DISTINCT CASE WHEN received_at >= ?1 THEN reporter END) AS lastWeek
       FROM map_reports`,
    )
      .bind(since(7))
      .first();
    const topMaps = await env.DB.prepare(
      `SELECT map_id AS mapId, COUNT(*) AS sessions, COUNT(DISTINCT reporter) AS reporters, SUM(kills) AS kills
       FROM map_reports WHERE status = 'ok' AND received_at >= ?1 GROUP BY map_id ORDER BY sessions DESC LIMIT 15`,
    )
      .bind(since(30))
      .all();
    const counts = await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM review_queue WHERE status = 'open') AS openReview,
              (SELECT COUNT(*) FROM bans) AS bans,
              (SELECT COUNT(*) FROM monster_reports) AS monsterReports,
              (SELECT MAX(updated_at) FROM published) AS publishedAt`,
    ).first();
    return json({ perDay: perDay.results, reporters, topMaps: topMaps.results, ...counts });
  }

  if (section === 'log' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT at, by, action, target, reason FROM moderation_log ORDER BY at DESC, id DESC LIMIT 100').all();
    return json({ log: results });
  }

  if (section === 'rebuild' && method === 'POST') {
    const result = await buildTotals(env);
    await log(env, admin, 'rebuild', null, null);
    return json(result);
  }
  if (section === 'sync-ref' && method === 'POST') return json(await syncRef(env, true));

  throw new HttpError(404, 'no such moderation endpoint');
}
