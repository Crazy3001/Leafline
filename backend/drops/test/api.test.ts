// The Worker end to end on the real migrations, with hand-made fake data only: made-up map,
// monster and item IDs, fake installs and accounts, and stubbed Turnstile/Discord/reference fetches.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { syncRef } from '../src/refdata';
import { buildTotals, cleanup } from '../src/totals';
import { Env, randomToken, sha256Base64url, sha256Hex } from '../src/util';
import { FakeD1 } from './d1';

const MAP_A = 800001;
const MAP_B = 800002;
const MOB_A = 900001; // lives on MAP_A, drops SHELL
const MOB_B = 900002; // lives on MAP_B, drops CAP
const SHELL = 700001;
const CAP = 700002;
const ODD = 700099; // on no drop table

let d1: FakeD1;
let env: Env;

function setDay(day: string, hour = 12) {
  vi.setSystemTime(new Date(`${day}T${String(hour).padStart(2, '0')}:00:00Z`));
}

const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes('turnstile/v0/siteverify')) {
    const token = (init?.body as FormData).get('response');
    return Response.json({ success: token === 'pass' });
  }
  if (url === 'https://discord.com/api/oauth2/token') return Response.json({ access_token: 'discord-access' });
  if (url === 'https://discord.com/api/users/@me') return Response.json({ id: '555000555' });
  if (url === 'https://ref.test/monsters.json') {
    return Response.json([
      { id: MOB_A, exp: 20, spawns: [{ map_id: MAP_A, count: 5 }] },
      { id: MOB_B, spawns: [{ map_id: MAP_B, count: 5 }] },
    ]);
  }
  if (url === 'https://ref.test/drops.json') {
    return Response.json({ monsters: [{ id: MOB_A, drops: [{ item: SHELL }] }, { id: MOB_B, drops: [{ item: CAP }] }] });
  }
  return new Response('not stubbed', { status: 599 });
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setDay('2026-12-01');
  vi.stubGlobal('fetch', fetchStub);
  d1 = new FakeD1();
  env = {
    DB: d1 as unknown as D1Database,
    PUBLIC_URL: 'https://drops.test',
    WEB_RETURN_PREFIXES: 'https://site.test/Leafline/',
    ADMIN_ACCOUNTS: '1', // the first account each test makes
    TURNSTILE_SITE_KEY: 'test-site-key',
    REF_MONSTERS_URL: 'https://ref.test/monsters.json',
    REF_DROPS_URL: 'https://ref.test/drops.json',
    TURNSTILE_SECRET: 'test-secret',
    SESSION_SECRET: 'test-secret-value',
    DISCORD_CLIENT_ID: 'test-client',
    DISCORD_CLIENT_SECRET: 'test-client-secret',
  };
  await syncRef(env, true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface CallOptions {
  body?: unknown;
  token?: string;
  ip?: string;
}

async function call(method: string, path: string, { body, token, ip = '198.51.100.1' }: CallOptions = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': ip };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(
    new Request(`https://drops.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
    env,
  );
  return { status: res.status, headers: res.headers, body: res.status === 302 ? null : await res.json() };
}

/** A signed-in account made directly in the database; returns its bearer token. */
async function account(provider: string, subject: string): Promise<{ id: number; token: string }> {
  const t = Math.floor(Date.now() / 1000);
  const row = await d1
    .prepare('INSERT INTO accounts (provider, subject, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?3) RETURNING id')
    .bind(provider, subject, t)
    .first<{ id: number }>();
  const token = randomToken(32);
  await d1
    .prepare('INSERT INTO auth_sessions (token_hash, account_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(await sha256Hex(token), row!.id, t, t + 86400 * 365)
    .run();
  return { id: row!.id, token };
}

const secret = (n: number) => `install-secret-${String(n).padStart(4, '0')}-abcdefghijklmnop`;

function session(n: number, items: { itemId: number; count: number }[], extra: Record<string, unknown> = {}) {
  return {
    licence: 'CC-BY-SA-4.0',
    installSecret: secret(n),
    turnstileToken: 'pass',
    sessionId: `session-${n}-${Math.random().toString(36).slice(2, 10)}`,
    clientVersion: '0.6.0',
    seconds: 1800,
    maps: [{ mapId: MAP_A, kills: 200, items }],
    ...extra,
  };
}

const post = (body: unknown, ip?: string, token?: string) => call('POST', '/v1/map-sessions', { body, ip, token });
const mapTotals = async (id: number) => (await call('GET', `/v1/totals/maps/${id}`)).body as { items: { itemId: number; status: string; seenSessions: number; totalSessions: number; perKills: number }[] };

describe('map sessions', () => {
  it('publishes an item only after 3 reporters on more than one day', async () => {
    await post(session(1, [{ itemId: SHELL, count: 40 }]), '198.51.100.1');
    await post(session(2, [{ itemId: SHELL, count: 30 }]), '198.51.100.2');
    await post(session(3, [{ itemId: SHELL, count: 50 }]), '198.51.100.3');
    await buildTotals(env);
    expect((await mapTotals(MAP_A)).items).toEqual([]); // 3 reporters, but one day

    setDay('2026-12-02');
    await post(session(4, []), '198.51.100.4'); // a session that saw nothing still counts
    await post(session(1, [{ itemId: SHELL, count: 20 }]), '198.51.100.1');
    await buildTotals(env);
    const totals = await mapTotals(MAP_A);
    expect(totals.items).toHaveLength(1);
    expect(totals.items[0]).toMatchObject({ itemId: SHELL, status: 'confirmed', seenSessions: 4, totalSessions: 5 });
    expect(totals.items[0].perKills).toBe(Math.round(1000 / 140));
  });

  it('counts a session once, however often it is sent', async () => {
    const body = session(1, [{ itemId: SHELL, count: 10 }]);
    expect((await post(body)).body).toEqual({ received: true, duplicate: false });
    expect((await post(body)).body).toEqual({ received: true, duplicate: true });
    const rows = await d1.prepare('SELECT COUNT(*) AS n FROM map_reports').first<{ n: number }>();
    expect(rows!.n).toBe(1);
  });

  it('stores an implausible session as rejected, with no items, and answers the same', async () => {
    const res = await post(session(1, [{ itemId: SHELL, count: 300 }]));
    expect(res.body).toEqual({ received: true, duplicate: false });
    const row = await d1.prepare('SELECT status, reject_reason FROM map_reports').first<{ status: string; reject_reason: string }>();
    expect(row!.status).toBe('rejected');
    const items = await d1.prepare('SELECT COUNT(*) AS n FROM map_report_items').first<{ n: number }>();
    expect(items!.n).toBe(0);
  });

  it('needs the licence, a Turnstile pass or a sign-in, and a sane shape', async () => {
    expect((await post({ ...session(1, []), licence: undefined })).status).toBe(400);
    expect((await post({ ...session(1, []), turnstileToken: 'fail' })).status).toBe(403);
    expect((await post({ ...session(1, []), installSecret: undefined })).status).toBe(401);
    expect((await post({ ...session(1, []), maps: [{ mapId: MAP_A, kills: 5, items: [{ itemId: SHELL, count: 1 }, { itemId: SHELL, count: 1 }] }] })).status).toBe(400);
    expect((await post({ ...session(1, []), characterName: 'ignored', clientVersion: 'x y' })).status).toBe(400);
  });

  it('takes signed-in sessions without Turnstile', async () => {
    const { token, id } = await account('google', 'g-1');
    const res = await post({ ...session(1, [{ itemId: SHELL, count: 5 }]), installSecret: undefined, turnstileToken: undefined }, undefined, token);
    expect(res.status).toBe(200);
    const row = await d1.prepare('SELECT reporter FROM map_reports').first<{ reporter: string }>();
    expect(row!.reporter).toBe(`a:${id}`);
  });

  it('rate-limits by hashed IP and stores no raw IP', async () => {
    for (let i = 0; i < 30; i++) expect((await call('POST', '/v1/map-sessions', { body: {}, ip: '203.0.113.9' })).status).toBe(400);
    expect((await call('POST', '/v1/map-sessions', { body: {}, ip: '203.0.113.9' })).status).toBe(429);
    const keys = await d1.prepare('SELECT key FROM rate_limits').all<{ key: string }>();
    expect(keys.results.some((k) => k.key.includes('203.0.113.9'))).toBe(false);
    // The rows (and so the hashes) are gone after three days.
    setDay('2026-12-05');
    await cleanup(env);
    expect((await d1.prepare('SELECT COUNT(*) AS n FROM rate_limits').first<{ n: number }>())!.n).toBe(0);
  });
});

describe('review and moderation', () => {
  async function oddReports() {
    await post(session(1, [{ itemId: ODD, count: 2 }]), '198.51.100.1');
    await post(session(2, [{ itemId: ODD, count: 2 }]), '198.51.100.2');
    setDay('2026-12-02');
    await post(session(3, [{ itemId: ODD, count: 2 }]), '198.51.100.3');
    await buildTotals(env);
  }

  it('holds an item on no drop table in the review queue until approved', async () => {
    await oddReports();
    expect((await mapTotals(MAP_A)).items).toEqual([]);
    const admin = await account('discord', '42');
    const user = await account('discord', '43');
    expect((await call('GET', '/v1/admin/review', { token: user.token })).status).toBe(403);
    const queue = (await call('GET', '/v1/admin/review', { token: admin.token })).body as { review: { id: number; kind: string; placeId: number; itemId: number; reporters: number }[] };
    expect(queue.review).toEqual([expect.objectContaining({ kind: 'map_item', placeId: MAP_A, itemId: ODD, reporters: 3 })]);

    expect((await call('POST', `/v1/admin/review/${queue.review[0].id}`, { token: admin.token, body: { decision: 'approved' } })).status).toBe(200);
    await call('POST', '/v1/admin/rebuild', { token: admin.token });
    const totals = await mapTotals(MAP_A);
    expect(totals.items).toEqual([expect.objectContaining({ itemId: ODD, status: 'reported' })]);
  });

  it('leaves banned installs out of totals and refuses their new reports', async () => {
    await post(session(1, [{ itemId: SHELL, count: 10 }]), '198.51.100.1');
    await post(session(2, [{ itemId: SHELL, count: 10 }]), '198.51.100.2');
    setDay('2026-12-02');
    await post(session(3, [{ itemId: SHELL, count: 10 }]), '198.51.100.3');
    await buildTotals(env);
    expect((await mapTotals(MAP_A)).items).toHaveLength(1);

    const admin = await account('discord', '42');
    const installId = await sha256Hex(secret(3));
    const ban = await call('POST', '/v1/admin/bans', { token: admin.token, body: { kind: 'install', subject: installId, reason: 'fake reports' } });
    expect(ban.status).toBe(200);
    await buildTotals(env);
    expect((await mapTotals(MAP_A)).items).toEqual([]);
    expect((await post(session(3, []), '198.51.100.3')).status).toBe(403);
  });

  it('lets moderators look at reports by item', async () => {
    await post(session(1, [{ itemId: ODD, count: 1 }]));
    const admin = await account('discord', '42');
    const res = await call('GET', `/v1/admin/reports?item=${ODD}`, { token: admin.token });
    const reports = (res.body as { reports: { mapId: number; items: string }[] }).reports;
    expect(reports).toHaveLength(1);
    expect(JSON.parse(reports[0].items)).toEqual([{ itemId: ODD, count: 1 }]);
  });
});

describe('moderation tools', () => {
  async function oddReports() {
    await post(session(1, [{ itemId: ODD, count: 2 }]), '198.51.100.1');
    await post(session(2, [{ itemId: ODD, count: 2 }]), '198.51.100.2');
    setDay('2026-12-02');
    await post(session(3, [{ itemId: ODD, count: 2 }]), '198.51.100.3');
    await buildTotals(env);
  }

  it('tells the website who is a moderator', async () => {
    const admin = await account('discord', '42');
    const user = await account('discord', '43');
    expect((await call('GET', '/auth/me', { token: admin.token })).body).toMatchObject({ id: admin.id, admin: true });
    expect((await call('GET', '/auth/me', { token: user.token })).body).toMatchObject({ id: user.id, admin: false });
  });

  it('shows each queued pair with its reporters, weights, days and drop-table status', async () => {
    await oddReports();
    const admin = await account('discord', '42');
    const { review } = (await call('GET', '/v1/admin/review', { token: admin.token })).body as {
      review: { reporterList: { reporter: string; weight: number }[]; weightedReporters: number; days: number; firstDay: string; lastDay: string; known: boolean; knownAnywhere: boolean }[];
    };
    expect(review).toHaveLength(1);
    expect(review[0]).toMatchObject({ weightedReporters: 1.2, days: 2, firstDay: '2026-12-01', lastDay: '2026-12-02', known: false, knownAnywhere: false });
    expect(review[0].reporterList).toHaveLength(3);
    expect(review[0].reporterList.every((r) => r.reporter.startsWith('i:') && r.weight === 0.4)).toBe(true);
  });

  it('keeps a rejected pair out, and logs every decision', async () => {
    await oddReports();
    const admin = await account('discord', '42');
    const queue = (await call('GET', '/v1/admin/review', { token: admin.token })).body as { review: { id: number }[] };
    const id = queue.review[0].id;
    expect((await call('POST', `/v1/admin/review/${id}`, { token: admin.token, body: { decision: 'rejected', note: 'not a drop here' } })).status).toBe(200);
    await call('POST', '/v1/admin/rebuild', { token: admin.token });
    expect((await mapTotals(MAP_A)).items).toEqual([]);
    // Still rejected after the job runs again with more reports.
    await post(session(4, [{ itemId: ODD, count: 1 }]), '198.51.100.4');
    await buildTotals(env);
    const row = await d1.prepare('SELECT status, reporters FROM review_queue WHERE id = ?1').bind(id).first<{ status: string; reporters: number }>();
    expect(row).toEqual({ status: 'rejected', reporters: 4 });
    expect((await mapTotals(MAP_A)).items).toEqual([]);
    const { log } = (await call('GET', '/v1/admin/log', { token: admin.token })).body as { log: { by: string; action: string; target: string; reason: string | null }[] };
    expect(log.map((l) => l.action)).toEqual(['rebuild', 'reject']);
    expect(log[1]).toMatchObject({ by: `account:${admin.id}`, target: `review:${id} map_item ${MAP_A}/${ODD}`, reason: 'not a drop here' });
  });

  it('looks up a reporter by the start of its install ID, with its record and weight', async () => {
    await post(session(1, [{ itemId: SHELL, count: 10 }]));
    await post(session(1, [{ itemId: SHELL, count: 300 }])); // thrown out
    const admin = await account('discord', '42');
    const installId = await sha256Hex(secret(1));
    const res = await call('GET', `/v1/admin/reporter/${installId.slice(0, 10)}`, { token: admin.token });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      key: `i:${installId}`,
      kind: 'install',
      banned: null,
      record: { ok: 1, rejected: 1, rejectedPercent: 50, weight: 0.4 * 0.25 },
    });
    const sessions = (res.body as { sessions: { status: string; rejectReason: string | null; items: unknown[] }[] }).sessions;
    expect(sessions).toHaveLength(2);
    expect(sessions.find((s) => s.status === 'rejected')).toMatchObject({ rejectReason: 'more of one item than the kills could drop', items: [] });
    expect((await call('GET', '/v1/admin/reporter/ffffffffff', { token: admin.token })).status).toBe(404);
  });

  it('bans and unbans with a reason, and logs both', async () => {
    await post(session(1, [{ itemId: SHELL, count: 10 }]));
    const admin = await account('discord', '42');
    const installId = await sha256Hex(secret(1));
    expect((await call('POST', '/v1/admin/bans', { token: admin.token, body: { kind: 'install', subject: installId } })).status).toBe(400);
    expect((await call('POST', '/v1/admin/bans', { token: admin.token, body: { kind: 'install', subject: installId, reason: 'flooding' } })).status).toBe(200);
    const banned = (await call('GET', `/v1/admin/reporter/i:${installId}`, { token: admin.token })).body as { banned: { reason: string }; weight: number };
    expect(banned).toMatchObject({ banned: { reason: 'flooding' }, weight: 0 });
    expect((await call('POST', '/v1/admin/unban', { token: admin.token, body: { kind: 'install', subject: installId } })).status).toBe(400);
    const un = await call('POST', '/v1/admin/unban', { token: admin.token, body: { kind: 'install', subject: installId, reason: 'mistake' } });
    expect(un.body).toEqual({ ok: true, removed: true });
    expect((await call('GET', `/v1/admin/reporter/i:${installId}`, { token: admin.token })).body).toMatchObject({ banned: null });
    const { log } = (await call('GET', '/v1/admin/log', { token: admin.token })).body as { log: { action: string; reason: string }[] };
    expect(log).toEqual([
      expect.objectContaining({ action: 'unban', reason: 'mistake' }),
      expect.objectContaining({ action: 'ban', reason: 'flooding' }),
    ]);
  });

  it('lists recently thrown-out sessions with why, and counts per day', async () => {
    await post(session(1, [{ itemId: SHELL, count: 300 }]));
    await post(session(2, [{ itemId: SHELL, count: 5 }]), '198.51.100.2');
    const admin = await account('discord', '42');
    const rejected = (await call('GET', '/v1/admin/rejected', { token: admin.token })).body as {
      reasons: { reason: string; sessions: number }[];
      sessions: { mapId: number; rejectReason: string }[];
    };
    expect(rejected.reasons).toEqual([{ reason: 'more of one item than the kills could drop', sessions: 1, reporters: 1 }]);
    expect(rejected.sessions).toEqual([expect.objectContaining({ mapId: MAP_A, rejectReason: 'more of one item than the kills could drop' })]);
    const stats = (await call('GET', '/v1/admin/stats', { token: admin.token })).body as Record<string, unknown>;
    expect(stats.perDay).toEqual([{ day: '2026-12-01', ok: 1, rejected: 1, reporters: 2 }]);
    expect(stats.reporters).toEqual({ total: 2, accounts: 0, lastWeek: 2 });
    expect(stats.topMaps).toEqual([{ mapId: MAP_A, sessions: 1, reporters: 1, kills: 200 }]);
  });

  it('keeps every moderation endpoint to moderators', async () => {
    const user = await account('discord', '43');
    await account('discord', '44');
    for (const [method, path] of [
      ['GET', '/v1/admin/reporter/a:1'],
      ['GET', '/v1/admin/rejected'],
      ['GET', '/v1/admin/stats'],
      ['GET', '/v1/admin/log'],
      ['POST', '/v1/admin/unban'],
      ['POST', '/v1/admin/rebuild'],
    ]) {
      expect((await call(method, path)).status).toBe(403);
    }
    expect(user.id).toBe(1); // ADMIN_ACCOUNTS is '1': the first account made is a moderator
  });

  it('takes a session where every kill dropped three items', async () => {
    await post({
      ...session(1, []),
      maps: [{ mapId: MAP_A, kills: 100, items: [{ itemId: SHELL, count: 100 }, { itemId: CAP, count: 100 }, { itemId: ODD, count: 100 }] }],
    });
    const row = await d1.prepare('SELECT status FROM map_reports').first<{ status: string }>();
    expect(row!.status).toBe('ok');
  });
});

describe('manual monster reports', () => {
  const mark = (token: string, body: Record<string, unknown>) =>
    call('PUT', '/v1/monster-reports', { token, body: { licence: 'CC-BY-SA-4.0', ...body } });
  const monster = async (id: number) => (await call('GET', `/v1/totals/monsters/${id}`)).body as { items: { itemId: number; status: string; reporters: number }[] };

  it('needs a sign-in', async () => {
    expect((await call('PUT', '/v1/monster-reports', { body: { licence: 'CC-BY-SA-4.0', monsterId: MOB_A, itemId: SHELL } })).status).toBe(401);
  });

  it('counts once per account per pair, shows after 3 accounts on 2 days, and can be taken back', async () => {
    const a = await account('discord', '1');
    const b = await account('discord', '2');
    const c = await account('google', '3');
    await mark(a.token, { monsterId: MOB_A, itemId: SHELL });
    await mark(a.token, { monsterId: MOB_A, itemId: SHELL, mapId: MAP_A }); // set again: still one
    await mark(b.token, { monsterId: MOB_A, itemId: SHELL });
    setDay('2026-12-02');
    await mark(c.token, { monsterId: MOB_A, itemId: SHELL });
    await buildTotals(env);
    expect((await monster(MOB_A)).items).toEqual([expect.objectContaining({ itemId: SHELL, status: 'confirmed', reporters: 3 })]);

    const mine = (await call('GET', '/v1/monster-reports/mine', { token: a.token })).body as { reports: unknown[] };
    expect(mine.reports).toEqual([{ monsterId: MOB_A, itemId: SHELL, mapId: MAP_A, day: '2026-12-01' }]);

    const back = await call('DELETE', `/v1/monster-reports?monsterId=${MOB_A}&itemId=${SHELL}`, { token: c.token });
    expect(back.body).toEqual({ ok: true, removed: true });
    await buildTotals(env);
    expect((await monster(MOB_A)).items).toEqual([]);
  });

  it('does not count a mark naming a map the monster does not live on', async () => {
    const accounts = [await account('discord', '1'), await account('discord', '2'), await account('discord', '3')];
    await mark(accounts[0].token, { monsterId: MOB_A, itemId: SHELL, mapId: MAP_B });
    await mark(accounts[1].token, { monsterId: MOB_A, itemId: SHELL });
    setDay('2026-12-02');
    await mark(accounts[2].token, { monsterId: MOB_A, itemId: SHELL });
    await buildTotals(env);
    expect((await monster(MOB_A)).items).toEqual([]);
  });

  it('sends a monster that lives on none of the item\'s maps to review', async () => {
    const accounts = [await account('discord', '1'), await account('discord', '2'), await account('discord', '3')];
    await mark(accounts[0].token, { monsterId: MOB_B, itemId: SHELL });
    await mark(accounts[1].token, { monsterId: MOB_B, itemId: SHELL });
    setDay('2026-12-02');
    await mark(accounts[2].token, { monsterId: MOB_B, itemId: SHELL });
    await buildTotals(env);
    expect((await monster(MOB_B)).items).toEqual([]);
    const row = await d1.prepare("SELECT kind, place_id, item_id, status FROM review_queue WHERE kind = 'monster_item'").first();
    expect(row).toEqual(expect.objectContaining({ place_id: MOB_B, item_id: SHELL, status: 'open' }));

    // Approved, it shows (as reported: it is on no drop table).
    await d1.prepare("UPDATE review_queue SET status = 'approved'").run();
    await buildTotals(env);
    expect((await monster(MOB_B)).items).toEqual([expect.objectContaining({ itemId: SHELL, status: 'reported' })]);
  });
});

describe('desktop sign-in', () => {
  const verifier = 'v'.repeat(20) + 'erifier-made-up-for-the-test-1234567890';

  it('goes provider -> loopback with a one-time code -> token, and the code needs the verifier', async () => {
    const challenge = await sha256Base64url(verifier);
    const start = await call('GET', `/auth/discord/start?return_to=${encodeURIComponent('http://127.0.0.1:53111/signed-in')}&state=app-state-1&challenge=${challenge}`);
    expect(start.status).toBe(302);
    const toProvider = new URL(start.headers.get('Location')!);
    expect(toProvider.origin).toBe('https://discord.com');
    expect(toProvider.searchParams.get('redirect_uri')).toBe('https://drops.test/auth/discord/callback');

    const cb = await call('GET', `/auth/discord/callback?code=provider-code&state=${toProvider.searchParams.get('state')}`);
    expect(cb.status).toBe(302);
    const back = new URL(cb.headers.get('Location')!);
    expect(back.origin + back.pathname).toBe('http://127.0.0.1:53111/signed-in');
    expect(back.searchParams.get('state')).toBe('app-state-1');
    expect(back.searchParams.has('token')).toBe(false);
    const code = back.searchParams.get('code')!;

    expect((await call('POST', '/auth/exchange', { body: { code, verifier: verifier.replace('1234', '4321') } })).status).toBe(400);
    // The wrong verifier used the code up; start again for the happy path.
    const start2 = await call('GET', `/auth/discord/start?return_to=${encodeURIComponent('http://127.0.0.1:53111/signed-in')}&state=app-state-2&challenge=${challenge}`);
    const cb2 = await call('GET', `/auth/discord/callback?code=provider-code&state=${new URL(start2.headers.get('Location')!).searchParams.get('state')}`);
    const code2 = new URL(cb2.headers.get('Location')!).searchParams.get('code')!;
    const ex = await call('POST', '/auth/exchange', { body: { code: code2, verifier } });
    expect(ex.status).toBe(200);
    const { token } = ex.body as { token: string };
    expect((await call('GET', '/auth/me', { token })).body).toEqual({ id: expect.any(Number), provider: 'discord', admin: true });
    // One account for the same Discord user, however often they sign in.
    expect((await d1.prepare('SELECT COUNT(*) AS n FROM accounts').first<{ n: number }>())!.n).toBe(1);

    await call('POST', '/auth/logout', { token });
    expect((await call('GET', '/auth/me', { token })).status).toBe(401);
  });

  it('only returns to loopback addresses or the website', async () => {
    const challenge = await sha256Base64url(verifier);
    const go = (to: string) => call('GET', `/auth/discord/start?return_to=${encodeURIComponent(to)}&state=app-state-1&challenge=${challenge}`);
    expect((await go('https://evil.test/steal')).status).toBe(400);
    expect((await go('http://192.168.1.5:53111/x')).status).toBe(400);
    expect((await go('http://127.0.0.1:80/x')).status).toBe(400);
    expect((await go('https://site.test/Leafline/signed-in')).status).toBe(302);
    expect((await go('http://[::1]:53111/x')).status).toBe(302);
  });

  it('says plainly when a provider is not set up', async () => {
    const challenge = await sha256Base64url(verifier);
    expect((await call('GET', `/auth/google/start?return_to=${encodeURIComponent('http://127.0.0.1:53111/x')}&state=app-state-1&challenge=${challenge}`)).status).toBe(503);
  });
});

describe('training rates', () => {
  const stretch = (extra: Record<string, unknown> = {}) => ({
    levelBand: 30,
    party: false,
    job: 'thief',
    activeMinutes: 30,
    exp: 200 * 20,
    mesos: 6000,
    kills: 200,
    ...extra,
  });
  const withRates = (n: number, rates: unknown[]) => session(n, [], { maps: [{ mapId: MAP_A, kills: 200, items: [], rates }] });
  const rates = async () => ((await call('GET', `/v1/totals/maps/${MAP_A}`)).body as { rates: Record<string, unknown>[] }).rates;

  it('shows a band only once 3 reporters are in it, as a middle value and range', async () => {
    await post(withRates(1, [stretch({ exp: 3000, mesos: 5000 })]), '198.51.100.1');
    await post(withRates(2, [stretch({ exp: 4000, mesos: 6000 })]), '198.51.100.2');
    await buildTotals(env);
    expect(await rates()).toEqual([]);
    await post(withRates(3, [stretch({ exp: 5000, mesos: 7000 })]), '198.51.100.3');
    await buildTotals(env);
    const [band] = await rates();
    expect(band).toMatchObject({
      levelBand: 30,
      party: false,
      reporters: 3,
      expPerHour: { mid: 8000, low: 7000, high: 9000 },
      killsPerHour: { mid: 400, low: 400, high: 400 },
      mesosPerKill: { overall: 30, sessions: { mid: 30, low: 27.5, high: 32.5 } },
    });
    expect(JSON.stringify(band)).not.toMatch(/thief|job/);
  });

  it('keeps solo and party apart, with no kills or mesos per kill for a party', async () => {
    for (const n of [1, 2, 3]) {
      await post(withRates(n, [stretch({ party: true, kills: null })]), `198.51.100.${n}`);
    }
    await buildTotals(env);
    const [band] = await rates();
    expect(band).toMatchObject({ party: true, killsPerHour: null, mesosPerKill: null });
  });

  it("throws out EXP the map's monsters couldn't give", async () => {
    await post(withRates(1, [stretch({ exp: 200 * 20 * 5 })]), '198.51.100.1');
    const row = await d1.prepare('SELECT status, reject_reason FROM map_reports').first<{ status: string; reject_reason: string }>();
    expect(row).toEqual({ status: 'rejected', reject_reason: "more EXP than the map's monsters could give" });
  });

  it('refuses fields it does not know and exact levels', async () => {
    expect((await post(withRates(1, [stretch({ level: 33 })]))).status).toBe(400);
    expect((await post(withRates(1, [stretch({ levelBand: 33 })]))).status).toBe(400);
    expect((await post(withRates(1, [stretch({ job: 'Night Lord' })]))).status).toBe(400);
  });
});

describe('where players train', () => {
  const withHeat = (n: number, heat: unknown) => session(n, [], { maps: [{ mapId: MAP_A, kills: 200, items: [], heat }] });
  const heatOf = async () => ((await call('GET', `/v1/totals/maps/${MAP_A}`)).body as { heat?: { reporters: number; squares: number[][] } }).heat;

  it('shows squares only once 3 reporters have heat, and only squares 2 of them stood in', async () => {
    await post(withHeat(1, [{ x: -10, y: 20, seconds: 900 }, { x: 11, y: 20, seconds: 900 }]), '198.51.100.1');
    await post(withHeat(2, [{ x: -10, y: 20, seconds: 1200 }, { x: 40, y: 5, seconds: 600 }]), '198.51.100.2');
    await buildTotals(env);
    expect(await heatOf()).toBeUndefined();
    await post(withHeat(3, [{ x: -10, y: 20, seconds: 300 }, { x: 11, y: 20, seconds: 300 }]), '198.51.100.3');
    await buildTotals(env);
    const heat = await heatOf();
    expect(heat?.reporters).toBe(3);
    expect(heat?.squares.map(([x, y]) => `${x},${y}`)).toEqual(['-10,20', '11,20']);
    expect(heat?.squares[0][2]).toBe(1);
  });

  it('refuses squares out of reach or between squares, repeats, extra fields and more time than the session', async () => {
    expect((await post(withHeat(1, [{ x: 1025, y: 0, seconds: 10 }]))).status).toBe(400);
    expect((await post(withHeat(1, [{ x: 0, y: -1025, seconds: 10 }]))).status).toBe(400);
    expect((await post(withHeat(1, [{ x: 0.5, y: 0, seconds: 10 }]))).status).toBe(400);
    expect((await post(withHeat(1, [{ x: 1, y: 1, seconds: 10 }, { x: 1, y: 1, seconds: 5 }]))).status).toBe(400);
    expect((await post(withHeat(1, [{ x: 1, y: 1, seconds: 10, at: 5 }]))).status).toBe(400);
    await post(withHeat(1, [{ x: 1, y: 1, seconds: 5000 }]));
    const row = await d1.prepare('SELECT status, reject_reason FROM map_reports').first<{ status: string; reject_reason: string }>();
    expect(row).toEqual({ status: 'rejected', reject_reason: 'more time on the map than the session' });
    expect(await d1.prepare('SELECT COUNT(*) AS n FROM map_report_heat').first<{ n: number }>()).toEqual({ n: 0 });
  });
});

describe('config', () => {
  it('hands out the public Turnstile site key', async () => {
    expect((await call('GET', '/v1/config')).body).toEqual({ turnstileSiteKey: 'test-site-key' });
  });
});

describe('published documents', () => {
  it('carry the licence and no reporter identities', async () => {
    await post(session(1, [{ itemId: SHELL, count: 10 }]), '198.51.100.1');
    await post(session(2, [{ itemId: SHELL, count: 10 }]), '198.51.100.2');
    setDay('2026-12-02');
    await post(session(3, [{ itemId: SHELL, count: 10 }]), '198.51.100.3');
    await buildTotals(env);
    const res = await call('GET', `/v1/totals/maps/${MAP_A}`);
    const text = JSON.stringify(res.body);
    expect(res.body).toMatchObject({ kind: 'map', id: MAP_A, licence: 'CC BY-SA 4.0' });
    expect(text).not.toMatch(/i:[0-9a-f]{64}|install|secret/);
    const index = (await call('GET', '/v1/totals/index')).body as { maps: { id: number }[] };
    expect(index.maps.map((m) => m.id)).toEqual([MAP_A]);
    expect((await call('GET', '/v1/totals/maps/123')).body).toMatchObject({ kind: 'map', id: 123, items: [] });
  });
});

describe('encrypted account backup', () => {
  const blob = (n: number, size = 5000) => {
    const b = new Uint8Array(size);
    b.set([0x4c, 0x4c, 0x42, 0x31]);
    for (let i = 4; i < size; i++) b[i] = (i * 7 + n) & 255;
    return b;
  };
  const put = async (token: string | undefined, base: number, body: Uint8Array) => {
    const headers: Record<string, string> = { 'CF-Connecting-IP': '198.51.100.9' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await worker.fetch(new Request(`https://drops.test/v1/backup?base=${base}`, { method: 'PUT', headers, body }), env);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const get = async (token: string) => {
    const res = await worker.fetch(new Request('https://drops.test/v1/backup', { headers: { Authorization: `Bearer ${token}` } }), env);
    return { status: res.status, version: res.headers.get('X-Backup-Version'), bytes: new Uint8Array(await res.arrayBuffer()) };
  };

  it('needs sign-in, and stores and returns the same bytes (across chunks)', async () => {
    expect((await put(undefined, 0, blob(1))).status).toBe(401);
    const a = await account('discord', '10');
    expect((await call('GET', '/v1/backup/meta', { token: a.token })).body).toMatchObject({ exists: false, version: 0 });
    const big = blob(2, 2_000_000);
    expect((await put(a.token, 0, big)).body).toMatchObject({ ok: true, version: 1 });
    const back = await get(a.token);
    expect(back.version).toBe('1');
    expect(back.bytes.length).toBe(big.length);
    expect(Buffer.from(back.bytes).equals(Buffer.from(big))).toBe(true);
    expect((await call('GET', '/v1/backup/meta', { token: a.token })).body).toMatchObject({ exists: true, version: 1, bytes: big.length });
  });

  it('refuses to overwrite a newer backup, and keeps each account apart', async () => {
    const a = await account('discord', '11');
    const b = await account('discord', '12');
    expect((await put(a.token, 0, blob(1))).body).toMatchObject({ version: 1 });
    expect((await put(a.token, 0, blob(2))).status).toBe(409);
    expect((await put(a.token, 1, blob(3))).body).toMatchObject({ version: 2 });
    expect((await put(a.token, 1, blob(4))).status).toBe(409);
    expect((await get(b.token)).status).toBe(404);
    expect((await put(b.token, 0, blob(5))).body).toMatchObject({ version: 1 });
    expect(Buffer.from((await get(a.token)).bytes).equals(Buffer.from(blob(3)))).toBe(true);
  });

  it('rejects other files and oversize ones, and can be deleted', async () => {
    const a = await account('discord', '13');
    expect((await put(a.token, 0, new Uint8Array(100))).status).toBe(400);
    expect((await put(a.token, 0, blob(1, 6 * 1024 * 1024 + 1))).status).toBe(413);
    await put(a.token, 0, blob(1));
    expect((await call('DELETE', '/v1/backup', { token: a.token })).status).toBe(200);
    expect((await get(a.token)).status).toBe(404);
    expect((await put(a.token, 0, blob(2))).body).toMatchObject({ version: 1 });
  });
});
