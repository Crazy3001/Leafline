-- Leafline community drop lists: first schema.
--
-- What is stored about a player: a random install ID (only its SHA-256), or a Discord/Google
-- account's provider and subject ID. No names, emails, chat, pictures or character names.
-- IP addresses appear only as salted hashes inside rate_limits, which expire after 3 days.

-- Installs that share anonymously. `id` is the SHA-256 (hex) of a random secret the app keeps,
-- so nobody can report as another install by knowing its ID.
CREATE TABLE installs (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

-- Signed-in accounts: provider and the provider's stable user ID, nothing else.
CREATE TABLE accounts (
  id INTEGER PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('discord', 'google')),
  subject TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  UNIQUE (provider, subject)
);

-- Bearer tokens (only their hash) for signed-in requests from the app and the website.
CREATE TABLE auth_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX auth_sessions_account ON auth_sessions (account_id);

-- A sign-in in progress: where to send the player back, and the app's PKCE challenge.
CREATE TABLE oauth_flows (
  state TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  return_to TEXT NOT NULL,
  client_state TEXT NOT NULL,
  client_challenge TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- One-time codes handed back to the loopback address (or the website); exchanged for a token
-- together with the verifier only the app knows.
CREATE TABLE oauth_codes (
  code_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  client_challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- One row per map per shared session. `reporter` is 'i:<install id>' or 'a:<account id>'.
-- Rejected sessions keep their row (for trust weights and moderation) but no items.
CREATE TABLE map_reports (
  id INTEGER PRIMARY KEY,
  reporter TEXT NOT NULL,
  session_key TEXT NOT NULL,
  map_id INTEGER NOT NULL,
  kills INTEGER NOT NULL,
  seconds INTEGER NOT NULL,
  client_version TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  day TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok', 'rejected')),
  reject_reason TEXT,
  UNIQUE (reporter, session_key, map_id)
);
CREATE INDEX map_reports_map ON map_reports (map_id, status);
CREATE INDEX map_reports_reporter ON map_reports (reporter);

CREATE TABLE map_report_items (
  report_id INTEGER NOT NULL REFERENCES map_reports (id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (report_id, item_id)
);
CREATE INDEX map_report_items_item ON map_report_items (item_id);

-- Manual "I saw this monster drop this" marks: one per account per monster+item, so each can
-- be set again (which updates it) or taken back (which deletes it).
CREATE TABLE monster_reports (
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  monster_id INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  map_id INTEGER,
  created_at INTEGER NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (account_id, monster_id, item_id)
);
CREATE INDEX monster_reports_pair ON monster_reports (monster_id, item_id);

-- Pairs held back until a moderator looks: an item on no known drop table for a map, or a
-- monster that lives on none of the item's maps. place_id is the map or the monster.
CREATE TABLE review_queue (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('map_item', 'monster_item')),
  place_id INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  reporters INTEGER NOT NULL DEFAULT 0,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected')),
  decided_by INTEGER,
  decided_at INTEGER,
  note TEXT,
  UNIQUE (kind, place_id, item_id)
);
CREATE INDEX review_queue_status ON review_queue (status);

-- Bans by install ID or account ID. Banned reporters are left out of every total, past
-- reports included, and their new reports are refused.
CREATE TABLE bans (
  kind TEXT NOT NULL CHECK (kind IN ('install', 'account')),
  subject TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  created_by INTEGER,
  PRIMARY KEY (kind, subject)
);

-- Fixed-window counters. Keys hold a salted hash of the IP (rotating daily), never the IP;
-- the scheduled job deletes rows past expires_at (3 days).
CREATE TABLE rate_limits (
  key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (key, window_start)
);
CREATE INDEX rate_limits_expiry ON rate_limits (expires_at);

-- Reference data synced from Leafline-data: which monsters live on which maps, and which
-- items each monster is known to drop (presence only).
CREATE TABLE ref_monster_maps (
  monster_id INTEGER NOT NULL,
  map_id INTEGER NOT NULL,
  PRIMARY KEY (monster_id, map_id)
);
CREATE INDEX ref_monster_maps_map ON ref_monster_maps (map_id);
CREATE TABLE ref_monster_items (
  monster_id INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  PRIMARY KEY (monster_id, item_id)
);
CREATE INDEX ref_monster_items_item ON ref_monster_items (item_id);
CREATE TABLE ref_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- The published totals, one JSON document per key ('map/<id>', 'monster/<id>', 'index').
CREATE TABLE published (
  key TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
