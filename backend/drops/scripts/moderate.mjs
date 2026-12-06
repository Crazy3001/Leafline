#!/usr/bin/env node
// Moderate community drops from a terminal, against the live D1 through wrangler (which must be
// logged in: `npx wrangler login`). The same actions as the website's moderation page.
//
//   node scripts/moderate.mjs queue [open|approved|rejected]
//   node scripts/moderate.mjs approve <review id> [--note "..."] [--yes]
//   node scripts/moderate.mjs reject  <review id> [--note "..."] [--yes]
//   node scripts/moderate.mjs reporter <install id, its first 8+ characters, i:/a: key, or account number>
//   node scripts/moderate.mjs ban   <reporter> --reason "..." [--yes]
//   node scripts/moderate.mjs unban <reporter> --reason "..." [--yes]
//   node scripts/moderate.mjs rejected [--days 7]
//   node scripts/moderate.mjs rebuild
//   node scripts/moderate.mjs stats
//
// Read-only unless --yes is given: without it, a change prints what it would do and stops.
// --local works on the local D1 that `wrangler dev` uses instead of the live one.
// Changes go in moderation_log with by = 'script' (once migration 0003 is applied).

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const wrangler = join(here, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
if (!existsSync(wrangler)) {
  console.error('wrangler is not installed here: run `npm ci` in backend/drops first.');
  process.exit(1);
}

const argv = process.argv.slice(2);
const flags = {};
const args = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--yes' || a === '--local') flags[a.slice(2)] = true;
  else if (a.startsWith('--')) flags[a.slice(2)] = argv[++i];
  else args.push(a);
}
const [command, target] = args;

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Runs SQL on D1 and returns the rows of each statement. */
function sql(command) {
  const res = spawnSync(
    process.execPath,
    [wrangler, 'd1', 'execute', 'leafline-drops', flags.local ? '--local' : '--remote', '--json', '--command', command],
    { cwd: here, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (res.status !== 0) fail(`wrangler failed:\n${res.stderr || res.stdout}`);
  const out = JSON.parse(res.stdout.slice(res.stdout.indexOf('[')));
  return out.map((r) => r.results ?? []);
}
const rows = (command) => sql(command)[0];

/** A SQL string literal: quotes doubled, control characters dropped, at most 500 characters. */
const str = (s) => `'${String(s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500).replace(/'/g, "''")}'`;
const int = (s, what) => {
  if (!/^[0-9]{1,12}$/.test(String(s ?? ''))) fail(`${what} must be a number`);
  return Number(s);
};
const day = (t) => (t ? new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ') : '–');

function table(list) {
  if (!list.length) console.log('(none)');
  else console.table(list);
}

/** The reporter key ('i:<install>' or 'a:<account>') for what was typed. */
function reporter(raw) {
  const who = String(raw ?? '').trim().toLowerCase();
  const bare = who.replace(/^[ia]:/, '');
  if (who.startsWith('a:') || (!who.startsWith('i:') && /^[0-9]{1,12}$/.test(bare))) {
    return { key: `a:${int(bare, 'an account ID')}`, kind: 'account', subject: String(Number(bare)) };
  }
  if (/^[0-9a-f]{64}$/.test(bare)) return { key: `i:${bare}`, kind: 'install', subject: bare };
  if (!/^[0-9a-f]{8,63}$/.test(bare)) fail('give an install ID (or its first 8+ characters), an i:/a: key, or an account number');
  const found = rows(
    `SELECT reporter FROM map_reports WHERE reporter LIKE 'i:${bare}%' GROUP BY reporter
     UNION SELECT 'i:' || subject FROM bans WHERE kind = 'install' AND subject LIKE '${bare}%' LIMIT 2`,
  );
  if (found.length === 0) fail('no install starts with that');
  if (found.length > 1) fail('more than one install starts with that; give more of it');
  return { key: found[0].reporter, kind: 'install', subject: found[0].reporter.slice(2) };
}

const hasLog = () => rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'moderation_log'").length > 0;
const logSql = (action, target, reason) =>
  hasLog()
    ? `; INSERT INTO moderation_log (at, by, action, target, reason) VALUES (unixepoch(), 'script', '${action}', ${str(target)}, ${reason ? str(reason) : 'NULL'})`
    : '';

function needYes(what) {
  console.log(`\nWould ${what}.`);
  if (!flags.yes) {
    console.log('Nothing changed. Run again with --yes to do it.');
    process.exit(0);
  }
}

function showQueue(status = 'open') {
  if (!['open', 'approved', 'rejected'].includes(status)) fail('status is open, approved or rejected');
  const list = rows(
    `SELECT q.id, q.kind, q.place_id AS place, q.item_id AS item, q.reporters, q.status, q.note,
            (SELECT COUNT(DISTINCT m.day) FROM map_reports m JOIN map_report_items i ON i.report_id = m.id
             WHERE q.kind = 'map_item' AND m.status = 'ok' AND m.map_id = q.place_id AND i.item_id = q.item_id) AS mapDays,
            (SELECT COUNT(DISTINCT day) FROM monster_reports r
             WHERE q.kind = 'monster_item' AND r.monster_id = q.place_id AND r.item_id = q.item_id) AS monsterDays,
            EXISTS (SELECT 1 FROM ref_monster_items mi WHERE mi.item_id = q.item_id AND (
              (q.kind = 'monster_item' AND mi.monster_id = q.place_id) OR
              (q.kind = 'map_item' AND mi.monster_id IN (SELECT monster_id FROM ref_monster_maps WHERE map_id = q.place_id)))) AS known,
            EXISTS (SELECT 1 FROM ref_monster_items mi WHERE mi.item_id = q.item_id) AS knownAnywhere
     FROM review_queue q WHERE q.status = '${status}' ORDER BY q.reporters DESC, q.first_at LIMIT 200`,
  );
  table(
    list.map((q) => ({
      id: q.id,
      kind: q.kind === 'map_item' ? 'map' : 'monster',
      place: q.place,
      item: q.item,
      reporters: q.reporters,
      days: q.mapDays || q.monsterDays,
      dropTable: q.known ? 'yes' : q.knownAnywhere ? 'elsewhere' : 'no',
      note: q.note ?? '',
    })),
  );
  console.log('Weights per reporter: `reporter <key>`. The website page shows them per entry.');
}

function decide(decision) {
  const id = int(target, 'the review id');
  const [row] = rows(`SELECT id, kind, place_id AS place, item_id AS item, reporters, status, note FROM review_queue WHERE id = ${id}`);
  if (!row) fail(`no review entry ${id}`);
  console.log(row);
  if (row.status === decision) fail(`already ${decision}`);
  const verb = decision === 'approved' ? 'approve' : 'reject';
  needYes(`${verb} review ${id} (${row.kind} ${row.place}/${row.item}), now ${row.status}`);
  const note = flags.note ? str(flags.note) : 'NULL';
  sql(
    `UPDATE review_queue SET status = '${decision}', decided_by = NULL, decided_at = unixepoch(), note = ${note} WHERE id = ${id}` +
      logSql(verb, `review:${id} ${row.kind} ${row.place}/${row.item}`, flags.note),
  );
  console.log(`Done. Shows on the site after the next hourly rebuild (or Rebuild on the website's moderation page).`);
}

function showReporter() {
  const who = reporter(target);
  const [rec] = rows(
    `SELECT SUM(status = 'ok') AS ok, SUM(status = 'rejected') AS rejected, MIN(received_at) AS first, MAX(received_at) AS last
     FROM map_reports WHERE reporter = ${str(who.key)}`,
  );
  const [ban] = rows(`SELECT reason, created_at AS at, created_by AS by FROM bans WHERE kind = '${who.kind}' AND subject = ${str(who.subject)}`);
  const all = (rec?.ok ?? 0) + (rec?.rejected ?? 0);
  console.log({
    key: who.key,
    banned: ban ? `${ban.reason ?? ''} (${day(ban.at)})` : 'no',
    kept: rec?.ok ?? 0,
    thrownOut: rec?.rejected ?? 0,
    thrownOutPercent: all ? Math.round((1000 * rec.rejected) / all) / 10 : 0,
    first: day(rec?.first),
    last: day(rec?.last),
  });
  console.log('Weight: accounts 1, installs 0.4 until long and clean; x0.25 past 25% thrown out, x0.1 past 50%; banned 0.');
  table(
    rows(
      `SELECT m.id, m.day, m.map_id AS map, m.kills, m.status, COALESCE(m.reject_reason, '') AS why,
              (SELECT GROUP_CONCAT(count || 'x' || item_id, ' ') FROM map_report_items WHERE report_id = m.id) AS items
       FROM map_reports m WHERE m.reporter = ${str(who.key)} ORDER BY m.received_at DESC LIMIT 30`,
    ),
  );
  if (who.kind === 'account') {
    console.log('Monster reports:');
    table(rows(`SELECT monster_id AS monster, item_id AS item, map_id AS map, day FROM monster_reports WHERE account_id = ${who.subject} ORDER BY created_at DESC LIMIT 30`));
  }
}

function ban(on) {
  const who = reporter(target);
  if (!flags.reason || !String(flags.reason).trim()) fail('give --reason "..."');
  const [existing] = rows(`SELECT reason FROM bans WHERE kind = '${who.kind}' AND subject = ${str(who.subject)}`);
  if (on && existing) fail(`already banned: ${existing.reason ?? ''}`);
  if (!on && !existing) fail('not banned');
  needYes(`${on ? 'ban' : 'unban'} ${who.key} (reason: ${flags.reason})`);
  const target_ = `${who.kind}:${who.subject}`;
  sql(
    on
      ? `INSERT INTO bans (kind, subject, reason, created_at, created_by) VALUES ('${who.kind}', ${str(who.subject)}, ${str(flags.reason)}, unixepoch(), NULL)` +
          (who.kind === 'account' ? `; DELETE FROM auth_sessions WHERE account_id = ${who.subject}` : '') +
          logSql('ban', target_, flags.reason)
      : `DELETE FROM bans WHERE kind = '${who.kind}' AND subject = ${str(who.subject)}` + logSql('unban', target_, flags.reason),
  );
  console.log('Done. Takes effect in the totals at the next hourly rebuild.');
}

function showRejected() {
  const days = Math.min(90, Math.max(1, Number(flags.days) || 7));
  const since = `unixepoch() - ${days * 86400}`;
  console.log(`Thrown out in the last ${days} days:`);
  table(
    rows(
      `SELECT reject_reason AS reason, COUNT(*) AS sessions, COUNT(DISTINCT reporter) AS reporters
       FROM map_reports WHERE status = 'rejected' AND received_at >= ${since} GROUP BY reject_reason ORDER BY sessions DESC`,
    ),
  );
  table(
    rows(
      `SELECT id, day, substr(reporter, 1, 14) AS reporter, map_id AS map, kills, reject_reason AS reason
       FROM map_reports WHERE status = 'rejected' AND received_at >= ${since} ORDER BY received_at DESC LIMIT 50`,
    ),
  );
}

function showStats() {
  const [perDay, reporters, topMaps, counts] = sql(
    `SELECT day, SUM(status = 'ok') AS ok, SUM(status = 'rejected') AS rejected, COUNT(DISTINCT reporter) AS reporters
       FROM map_reports WHERE received_at >= unixepoch() - 14 * 86400 GROUP BY day ORDER BY day DESC;
     SELECT COUNT(DISTINCT reporter) AS total, COUNT(DISTINCT CASE WHEN reporter LIKE 'a:%' THEN reporter END) AS accounts,
            COUNT(DISTINCT CASE WHEN received_at >= unixepoch() - 7 * 86400 THEN reporter END) AS lastWeek FROM map_reports;
     SELECT map_id AS map, COUNT(*) AS sessions, COUNT(DISTINCT reporter) AS reporters, SUM(kills) AS kills
       FROM map_reports WHERE status = 'ok' AND received_at >= unixepoch() - 30 * 86400 GROUP BY map_id ORDER BY sessions DESC LIMIT 15;
     SELECT (SELECT COUNT(*) FROM review_queue WHERE status = 'open') AS openReview, (SELECT COUNT(*) FROM bans) AS bans,
            (SELECT COUNT(*) FROM monster_reports) AS monsterReports, (SELECT MAX(updated_at) FROM published) AS publishedAt`,
  );
  console.log('Sessions per day (14 days):');
  table(perDay);
  console.log('Reporters:', reporters[0]);
  console.log('Top maps (30 days):');
  table(topMaps);
  console.log({ ...counts[0], publishedAt: day(counts[0].publishedAt) });
}

function rebuild() {
  // The totals are built by Worker code, which a SQL command cannot run, and this script holds no
  // admin token. So it says when they were last built and when they will be next.
  const [row] = rows('SELECT MAX(updated_at) AS at FROM published');
  const next = new Date();
  next.setUTCMinutes(17, 0, 0);
  if (next <= new Date()) next.setUTCHours(next.getUTCHours() + 1);
  console.log(`Totals last built: ${day(row?.at)} UTC. The Worker rebuilds them every hour at :17 (next ${next.toISOString().slice(11, 16)} UTC).`);
  console.log('To rebuild now, use Rebuild totals on the website (Settings, #moderate, signed in as an admin).');
}

switch (command) {
  case 'queue':
    showQueue(target);
    break;
  case 'approve':
    decide('approved');
    break;
  case 'reject':
    decide('rejected');
    break;
  case 'reporter':
    showReporter();
    break;
  case 'ban':
    ban(true);
    break;
  case 'unban':
    ban(false);
    break;
  case 'rejected':
    showRejected();
    break;
  case 'rebuild':
    rebuild();
    break;
  case 'stats':
    showStats();
    break;
  default:
    console.log(readFileHead());
}

function readFileHead() {
  return 'Commands: queue, approve, reject, reporter, ban, unban, rejected, rebuild, stats. See the top of scripts/moderate.mjs.';
}
