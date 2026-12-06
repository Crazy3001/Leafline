-- Training rates shared with a session (opt-in): one row per stretch of 10+ active minutes on a
-- map at one 5-level band, solo or party, one job branch. Never the exact level, the character's
-- name or the time of day. Kills are NULL in a party, where the app can't tell whose kill it was.
CREATE TABLE map_report_rates (
  report_id INTEGER NOT NULL REFERENCES map_reports (id) ON DELETE CASCADE,
  level_band INTEGER NOT NULL,
  party INTEGER NOT NULL CHECK (party IN (0, 1)),
  job TEXT CHECK (job IN ('beginner', 'warrior', 'magician', 'bowman', 'thief', 'pirate')),
  active_minutes INTEGER NOT NULL,
  exp INTEGER NOT NULL,
  mesos INTEGER NOT NULL,
  kills INTEGER
);
CREATE INDEX map_report_rates_report ON map_report_rates (report_id);

-- The most EXP one of a map's monsters gives, from the reference data: the ceiling the
-- impossible-rate rule checks a stretch's EXP against.
CREATE TABLE ref_map_exp (
  map_id INTEGER PRIMARY KEY,
  best_exp INTEGER NOT NULL
);
