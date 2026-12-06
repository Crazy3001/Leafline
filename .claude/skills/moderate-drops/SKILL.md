---
name: moderate-drops
description: Moderate Leafline's community drop reports (review queue, reporters, bans, thrown-out sessions, stats) on the live D1 through backend/drops/scripts/moderate.mjs. Use when the owner asks to look at, approve, reject, ban or unban anything in community drops, or for drop-report stats.
---

# Moderating community drops

Use `backend/drops/scripts/moderate.mjs`; never write your own SQL against the live D1 for this.
Run it from `backend/drops` (it needs `npm ci` there once, and wrangler logged in: `npx wrangler whoami`).

Read-only commands, run freely:

- `node scripts/moderate.mjs queue [open|approved|rejected]` — queued item/place pairs, reporters, days, drop-table status
- `node scripts/moderate.mjs reporter <install id prefix | i:… | a:… | account number>` — record, thrown-out %, sessions
- `node scripts/moderate.mjs rejected [--days 7]` — recently thrown-out sessions and why
- `node scripts/moderate.mjs stats` — sessions per day, reporters, top maps
- `node scripts/moderate.mjs rebuild` — when totals were last built and next build (the script cannot rebuild; the website's Rebuild button can)

Changes — `approve <id>`, `reject <id>` (optional `--note "…"`), `ban <who> --reason "…"`, `unban <who> --reason "…"`:

1. Run the command **without** `--yes` first. It prints the row and what it would do, and changes nothing.
2. Show the owner exactly that: which entry or reporter, what it is now, what will change.
3. Wait for their clear OK in chat for that change. An OK covers only the rows they named.
4. Only then run the same command with `--yes`, and report what changed.

Never touch rows beyond what they asked for: no batch approvals, no "while I'm here" bans, no edits to
other tables. Add `--local` only when working against `wrangler dev`'s local database.
