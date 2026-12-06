// Moderator endpoints. Moderators are the account IDs listed in ADMIN_ACCOUNTS.

import { requireAdmin } from './guard';
import { syncRef } from './refdata';
import { buildTotals } from './totals';
import { Env, HttpError, isId, json, now, readJson } from './util';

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
       FROM review_queue WHERE status = ?1 ORDER BY reporters DESC, first_at LIMIT 500`,
    )
      .bind(status)
      .all();
    return json({ review: results });
  }

  if (section === 'review' && method === 'POST' && a) {
    const id = Number(a);
    const body = await readJson(request, 4096);
    const decision = body.decision;
    if (!isId(id) || (decision !== 'approved' && decision !== 'rejected' && decision !== 'open')) {
      throw new HttpError(400, 'decision must be approved, rejected or open');
    }
    const note = typeof body.note === 'string' ? body.note.slice(0, 500) : null;
    const res = await env.DB.prepare('UPDATE review_queue SET status = ?1, decided_by = ?2, decided_at = ?3, note = ?4 WHERE id = ?5')
      .bind(decision, admin.id, now(), note, id)
      .run();
    if (!res.meta?.changes) throw new HttpError(404, 'no such review entry');
    return json({ ok: true });
  }

  if (section === 'bans' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT kind, subject, reason, created_at AS createdAt FROM bans ORDER BY created_at DESC').all();
    return json({ bans: results });
  }

  if (section === 'bans' && method === 'POST') {
    const body = await readJson(request, 4096);
    const { kind, subject, reason } = body;
    if (kind !== 'install' && kind !== 'account') throw new HttpError(400, 'kind must be install or account');
    if (typeof subject !== 'string' || !/^[0-9a-f]{64}$|^[0-9]{1,12}$/.test(subject)) {
      throw new HttpError(400, 'subject must be an install ID (64 hex) or an account ID');
    }
    if (typeof reason !== 'string' || !reason.trim()) throw new HttpError(400, 'give a reason');
    await env.DB.prepare(
      `INSERT INTO bans (kind, subject, reason, created_at, created_by) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (kind, subject) DO UPDATE SET reason = excluded.reason`,
    )
      .bind(kind, subject, reason.slice(0, 500), now(), admin.id)
      .run();
    if (kind === 'account') await env.DB.prepare('DELETE FROM auth_sessions WHERE account_id = ?1').bind(Number(subject)).run();
    return json({ ok: true });
  }

  if (section === 'bans' && method === 'DELETE' && a && b) {
    await env.DB.prepare('DELETE FROM bans WHERE kind = ?1 AND subject = ?2').bind(a, b).run();
    return json({ ok: true });
  }

  if (section === 'reports' && method === 'GET') {
    // Recent map reports, to find who sent a strange pair. Filter by map, reporter or item.
    const mapId = url.searchParams.get('map');
    const reporter = url.searchParams.get('reporter');
    const itemId = url.searchParams.get('item');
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

  if (section === 'rebuild' && method === 'POST') return json(await buildTotals(env));
  if (section === 'sync-ref' && method === 'POST') return json(await syncRef(env, true));

  throw new HttpError(404, 'no such moderation endpoint');
}
