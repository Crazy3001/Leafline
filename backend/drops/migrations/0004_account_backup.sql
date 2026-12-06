-- One encrypted records backup per signed-in account. The Worker never sees what is inside: the
-- browser encrypts it with a passphrase only the player knows. The blob is split into chunks
-- because a D1 row holds at most 2 MB.
CREATE TABLE account_backups (
  account_id INTEGER PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
  -- Counts up on every write; a write must name the version it replaces, so two devices
  -- can't silently overwrite each other.
  version INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  chunks INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE account_backup_chunks (
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (account_id, idx)
);
