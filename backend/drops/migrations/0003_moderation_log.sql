-- What moderators did and why: review decisions, bans and unbans, rebuilds. Written by the admin
-- endpoints (by = 'account:<id>') and by scripts/moderate.mjs (by = 'script'). Holds IDs only.
CREATE TABLE moderation_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  by TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('approve', 'reject', 'reopen', 'ban', 'unban', 'rebuild')),
  target TEXT,
  reason TEXT
);
CREATE INDEX moderation_log_at ON moderation_log (at);
