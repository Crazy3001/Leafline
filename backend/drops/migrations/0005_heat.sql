-- Where on a map a shared session's time went (opt-in, approved 2026-12-09): seconds per square of
-- a 64 x 64 grid over the minimap, as "x,y,seconds" joined by ";", one row per map report. Totals
-- only: no path through the map and no times of day.
CREATE TABLE map_report_heat (
  report_id INTEGER PRIMARY KEY REFERENCES map_reports (id) ON DELETE CASCADE,
  squares TEXT NOT NULL
);
