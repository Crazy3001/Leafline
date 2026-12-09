# Leafline community drop lists: backend

A Cloudflare Worker with a D1 (SQLite) database and Turnstile. It takes opt-in drop reports from
Leafline, applies the abuse rules on the server, and publishes per-map and per-monster totals as
public JSON under CC BY-SA 4.0.

The Worker is deployed. The setup steps below marked **you** need the project owner's own
accounts.

## What is stored, and what is not

This says the same as the app's lists (`src/lib/communityWording.ts`), which the Share switch, the
one-time offer and Settings → Privacy show. The Worker refuses any upload field it doesn't know
(`BATCH_FIELDS` in `src/reports.ts`), and `test/wording.test.ts` fails if the app's lists don't name
every one of them.

**Shared** (opt-in, off by default, sent once when a play session of 10 active minutes or more ends):

- The map.
- Items picked up right after a kill there, and how many.
- Kills.
- Mesos picked up.
- EXP from kills. Never quest EXP.
- Active minutes.
- Solo or party.
- The level band, 5 levels wide (1–4, 5–9, 10–14, …).
- The job branch: Beginner, Warrior, Magician, Bowman, Thief or Pirate.
- Where on the map the player stood: seconds per square of a 64 × 64 grid over the minimap, added
  up over the session. No path through the map and no times of day.
- The Leafline version.
- A random ID for the session, so it counts once.
- A random install ID (the SHA-256 of a secret the app keeps) and a Cloudflare Turnstile check, or
  the sign-in ID only if the player signs in.
- That it is shared under CC BY-SA 4.0 (the `licence` field).

**Never shared:** the character's name, the exact level, chat, screenshots or pictures, other
players, the IP address, or the time the player played.

**What the server keeps:**

- Each shared session as above, with the day it arrived. A session that doesn't add up is kept as
  thrown out, without its items or rates.
- Monster reports (signed in only): monster ID, item ID and optionally a map ID. One per account,
  monster and item; a report can be taken back.
- Accounts: the provider (Discord or Google) and that provider's user ID. No name, email or avatar.
- Rate limits: a salted hash of the IP address that changes every day, deleted after 3 days. The
  address itself is never stored. (Cloudflare's Turnstile check is given the IP to do its job.)

**Who can see it:** everyone, signed in or not. The published files hold totals only, with no
reporter IDs. Turning sharing off in the app stops all future uploads.

## Encrypted account backup (website)

A signed-in player on the website can keep their whole records file on their account. The browser
gzips it and seals it with AES-GCM under a key made from a passphrase only the player knows (PBKDF2,
600,000 rounds); the Worker stores the sealed bytes as one blob per account (`account_backups`,
split into 900 KB chunks in `account_backup_chunks`, 6 MB at most) and cannot read them. It is never
published. A write names the version it replaces (`PUT /v1/backup?base=<n>`), so two devices can't
overwrite each other: the second gets a 409 and the player chooses. Routes: `GET /v1/backup/meta`,
`GET /v1/backup`, `PUT /v1/backup`, `DELETE /v1/backup`, all signed in. The client is
`src/lib/accountCrypto.ts` and `src/lib/accountBackup.svelte.ts`; the Privacy page says the same.

## Run it locally

```sh
cd backend/drops
npm install
cp .dev.vars.example .dev.vars      # Turnstile test secret: every token passes
npm run db:migrate:local
npm run dev                         # http://127.0.0.1:8787
npm test                            # rules + end-to-end tests on fake data
npm run check                       # TypeScript
```

To trigger the scheduled job locally, run `npx wrangler dev --test-scheduled`, then open
`http://127.0.0.1:8787/__scheduled?cron=17+*+*+*+*`.

## Endpoints

| Method | Path | Who |
|---|---|---|
| GET | `/v1/health`, `/v1/config` | anyone |
| GET | `/v1/totals/index`, `/v1/totals/maps/:id`, `/v1/totals/monsters/:id` | anyone (cached 10 min) |
| POST | `/v1/map-sessions` | install + Turnstile, or signed in |
| PUT / DELETE | `/v1/monster-reports` | signed in |
| GET | `/v1/monster-reports/mine` | signed in |
| GET | `/auth/:provider/start`, `/auth/:provider/callback` | browser sign-in (discord, google) |
| POST | `/auth/exchange`, `/auth/logout`; GET `/auth/me` (`{id, provider, admin}`) | app |
| * | `/v1/admin/review`, `/review/:id`, `/reporter/:who`, `/bans`, `/unban`, `/rejected`, `/reports`, `/stats`, `/log`, `/rebuild`, `/sync-ref` (see `src/moderation.ts`) | moderators |

Every submission must include `"licence": "CC-BY-SA-4.0"`.

**Desktop sign-in:**
1. The app makes a random verifier and listens on a `127.0.0.1` port.
2. It opens `/auth/<provider>/start?return_to=http://127.0.0.1:<port>/…&state=…&challenge=<base64url SHA-256 of the verifier>` in the browser.
3. After the provider, the browser returns to the loopback address with a one-time code (valid 2 minutes).
4. The app POSTs `{code, verifier}` to `/auth/exchange` and gets a bearer token valid for 90 days.

Return addresses must be loopback addresses (127.0.0.1, [::1] or localhost, port 1024 or above) or
start with one of `WEB_RETURN_PREFIXES`. Only hashes of tokens and codes are stored.

The typed client stub is `src/lib/communityDrops.ts` at the repo root.

## Moderation

Moderators are the account IDs in `ADMIN_ACCOUNTS`. Two ways in, doing the same things:

- **Website:** Settings, address ending `#moderate`, signed in as a moderator. Not linked anywhere;
  anyone else gets the first Settings page. Review queue with Approve/Reject, reporter look-up with
  Ban/Unban, recent thrown-out sessions, Rebuild totals. Every action asks first.
- **Terminal:** `node scripts/moderate.mjs <queue|approve|reject|reporter|ban|unban|rejected|rebuild|stats>`
  against the live D1 through wrangler (logged in). Read-only unless `--yes`; `--local` for
  `wrangler dev`'s database. It cannot rebuild totals (that is Worker code); the hourly job or the
  website's button does.

Approving a pair lets it show once it has enough reports; rejecting keeps it out for good, however
many report it. Bans and unbans need a reason. Every decision, ban, unban and rebuild is written to
`moderation_log` (migration 0003) with who did it.

## Abuse rules (all on the server, see `src/rules.ts`)

- **Plausibility:** a session is thrown out when any of its maps has:
  - pickups with no kills
  - more than 3 items per kill (one kill can drop an etc, a use and an equip), or more than 1 of one
    item per kill (each with a slack of 3)
  - more kills than the time allows (2 per second, plus 10)
  - a length over a day, or under 10 active minutes
  - training rates that can't be true: a stretch under 10 minutes, more training time than the
    session, over 6,000 kills an hour, over 2,000,000 mesos a minute, or more EXP than the map's
    best monster (×4 for bonuses) could give at that kill rate (for a party, at 6,000 kills an hour)
  - more time in a map's heat squares than the session lasted

  One bad map throws out the whole session. A thrown-out session is stored as rejected, without its
  items, and the answer is the same as for a counted one.
- **Counting:** each item counts once per session ("seen in X of Y sessions"), separately from raw
  quantity. "About one per N kills" uses weighted kills and quantity. Only each reporter's latest 30
  sessions per map count.
- **Showing:** an item shows only after 3 or more reporters on more than one day. It is
  **confirmed** if it is on a known drop table, or if 6 or more weighted reporters report it on 3 or
  more days; otherwise it is **reported**.
- **Review queue:**
  - An item on no known drop table for the map waits for a moderator.
  - So does a manual report of a monster that lives on none of the item's maps.
  - A manual report naming a map the monster does not live on is not counted.
- **Weights:**
  - Signed-in accounts weigh 1.
  - Installs weigh 0.4 until they are long-clean (10+ counted sessions, 14+ days, at most 10%
    thrown out); then they weigh 1.
  - Reporters with over 25% of their sessions thrown out weigh ×0.25; over 50%, ×0.1.
  - Banned installs and accounts weigh 0, and their new reports are refused.
- **Training rates:** per map, per 5-level band, solo and party apart: EXP, kills and mesos an
  hour, and mesos a kill (solo only: total mesos over total kills, with the spread of each
  session's own average). Each is published as a middle value and the range of the middle half,
  never one figure. A band shows only with 3 or more reporters. The job branch is kept but not
  published.
- **Where players train:** per map, each reporter's square times as shares of their own time
  there, added up by weight and scaled 0–1 of the busiest square. Shown only with 3 or more
  reporters, and a square only once 2 of them stood in it.
- **Rate limits** (hashed IP / install / account):
  - map sessions: 30/h per IP, 60/day per install or account
  - monster reports: 120/h
  - sign-in: 30/h per IP
  - admin: 600/h

**Reference data:** the job syncs, at most once a day, from Leafline-data: `merged/v1/monsters.json`
(monster spawns and EXP, for the EXP ceiling) and `drops/signature.json` (drop tables). It keeps the old copy if a download
fails.

**Scheduled job** (hourly): clean up expired rows, sync the reference data, rebuild the totals, and
fill the review queue.

## Deploy: what you must set up first

1. **You: a Cloudflare account** (the free plan is enough). Then, in this folder:
   ```sh
   npx wrangler login
   npx wrangler d1 create leafline-drops
   ```
   Put the printed `database_id` into `wrangler.toml` (it is a placeholder now).
2. **You: a Turnstile widget** in the Cloudflare dashboard. Add the hostnames that will show it: the
   website (`crazy3001.github.io`), plus `tauri.localhost` / `localhost` for the desktop app.
   - The **site key** is public: put it in `TURNSTILE_SITE_KEY` in `wrangler.toml`.
   - The **secret key** goes into the Worker: `npx wrangler secret put TURNSTILE_SECRET`
3. **You: OAuth apps.** Use the redirect URI `<PUBLIC_URL>/auth/<provider>/callback`.
   - Discord: Developer Portal → New Application → OAuth2. Redirect
     `https://<worker>/auth/discord/callback`, scope `identify`.
     ```sh
     npx wrangler secret put DISCORD_CLIENT_ID
     npx wrangler secret put DISCORD_CLIENT_SECRET
     ```
   - Google: Cloud Console → OAuth consent screen (external, scope `openid` only) → Credentials →
     OAuth client ID (Web). Redirect `https://<worker>/auth/google/callback`.
     ```sh
     npx wrangler secret put GOOGLE_CLIENT_ID
     npx wrangler secret put GOOGLE_CLIENT_SECRET
     ```

   A provider without its secrets answers 503, so one is enough to start.
4. **Session secret:** any long random string, kept secret (it keys the IP hashes): `npx wrangler secret put SESSION_SECRET`
5. **`wrangler.toml` vars:**
   - `PUBLIC_URL`: the Worker's address, e.g. `https://leafline-drops.<you>.workers.dev`
   - `WEB_RETURN_PREFIXES`: already the website
   - `TURNSTILE_SITE_KEY`: the widget's public site key (clients read it from `GET /v1/config`)
   - `ADMIN_ACCOUNTS`: Leafline account IDs, comma-separated. Sign in once after deploying, read
     `id` from `/auth/me`, set it here and deploy again
6. Migrate the remote database and deploy:
   ```sh
   npm run db:migrate:remote
   npm run deploy
   ```
7. Set `DROPS_API` in `src/lib/communityDrops.ts` to the deployed address.
8. **Before go-live:** a privacy page on the website (see "What is stored" above) and a licence and
   attribution note where the totals are shown. (Both exist: Settings → Privacy, and the credit under
   every community list.)

## Licence of the published data

The published totals are CC BY-SA 4.0, attributed to "Leafline community drop reports". Every
submission is made under that licence (the `licence` field). Item, map and monster IDs are game
identifiers only; no game assets are stored or published.
