# Leafline community drop lists: backend

A Cloudflare Worker with a D1 (SQLite) database and Turnstile. It takes opt-in drop reports from
Leafline, applies the abuse rules on the server, and publishes per-map and per-monster totals as
public JSON under CC BY-SA 4.0.

Nothing here is deployed yet, and no accounts have been created. Everything below marked **you**
needs the project owner's own accounts.

## What is stored, and what is not

- **Map sessions** (opt-in, sent once per play session): map ID, kills, item IDs with counts,
  session length and client version. They are sent either anonymously, as an install ID (the
  SHA-256 of a random secret the app keeps) plus a Turnstile token, or signed in.
- **Manual monster reports** (signed in only): monster ID, item ID and optionally a map ID. One per
  account, monster and item; a report can be taken back.
- **Accounts:** the provider (Discord or Google) and that provider's user ID. No name, email or
  avatar.
- **Rate limits:** a daily-rotating salted hash of the IP address, deleted after 3 days. The raw IP
  is never stored.
- **Never:** character names, chat, screenshots or pictures. The published totals carry no reporter
  identities.

A privacy page on the website that says this must exist before go-live.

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
| POST | `/auth/exchange`, `/auth/logout`; GET `/auth/me` | app |
| * | `/v1/admin/review`, `/v1/admin/bans`, `/v1/admin/reports`, `/v1/admin/rebuild`, `/v1/admin/sync-ref` | moderators |

Every submission must include `"licence": "CC-BY-SA-4.0"`.

**Desktop sign-in:**
1. The app makes a random verifier and listens on a `127.0.0.1` port.
2. It opens `/auth/<provider>/start?return_to=http://127.0.0.1:<port>/…&state=…&challenge=<base64url SHA-256 of the verifier>` in the browser.
3. After the provider, the browser returns to the loopback address with a one-time code (valid 2 minutes).
4. The app POSTs `{code, verifier}` to `/auth/exchange` and gets a bearer token valid for 90 days.

Return addresses must be loopback addresses (127.0.0.1, [::1] or localhost, port 1024 or above) or
start with one of `WEB_RETURN_PREFIXES`. Only hashes of tokens and codes are stored.

The typed client stub is `src/lib/communityDrops.ts` at the repo root.

## Abuse rules (all on the server, see `src/rules.ts`)

- **Plausibility:** a session is thrown out when any of its maps has:
  - pickups with no kills
  - more than 2 items per kill, or more than 1 of one item per kill (each with a slack of 3)
  - more kills than the time allows (2 per second, plus 10)
  - a length over a day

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
- **Rate limits** (hashed IP / install / account):
  - map sessions: 30/h per IP, 60/day per install or account
  - monster reports: 120/h
  - sign-in: 30/h per IP
  - admin: 600/h

**Reference data:** the job syncs, at most once a day, from Leafline-data: `merged/v1/monsters.json`
(monster spawns) and `drops/signature.json` (drop tables). It keeps the old copy if a download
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
   attribution note where the totals are shown.

## Licence of the published data

The published totals are CC BY-SA 4.0, attributed to "Leafline community drop reports". Every
submission is made under that licence (the `licence` field). Item, map and monster IDs are game
identifiers only; no game assets are stored or published.
