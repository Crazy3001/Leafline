//! Where on each map the player's time and gains came from, kept per saved session so a map's
//! hot areas add up across sessions and go when a session is deleted. Stays on this PC.

use rusqlite::params;
use serde::Serialize;

use super::UserData;
use crate::error::Result;
use crate::heat::{self, HotArea};
use crate::session::HeatCell;

/// A map's hot areas over every saved session.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapHeat {
    pub map: String,
    /// Saved sessions with time on the map's picture.
    pub sessions: u32,
    pub areas: Vec<HotArea>,
    /// The whole map: every cell with time, passed through or not, and its totals.
    pub whole: Option<HotArea>,
}

impl UserData {
    /// The hot areas on `map` (`Street : Name`), added up over every saved session: the
    /// character's own, with sessions whose character wasn't read, or everyone's with `None`.
    pub fn map_heat(&self, map: &str, character: Option<&str>) -> Result<MapHeat> {
        const WHOSE: &str = "FROM session_heat h JOIN sessions s ON s.id = h.session_id
             WHERE h.map = ?1 AND (?2 IS NULL OR s.character IS NULL OR s.character = ?2 COLLATE NOCASE)";
        let mut stmt = self.conn.prepare(&format!(
            "SELECT h.x, h.y, SUM(h.seconds), SUM(h.exp), SUM(h.kills), SUM(h.mesos), SUM(h.percent) {WHOSE}
             GROUP BY h.x, h.y"
        ))?;
        let cells = stmt
            .query_map(params![map, character], |row| {
                Ok(HeatCell {
                    map: map.to_string(),
                    x: row.get(0)?,
                    y: row.get(1)?,
                    seconds: row.get(2)?,
                    exp: row.get(3)?,
                    kills: row.get::<_, i64>(4)? as u64,
                    mesos: row.get(5)?,
                    percent: row.get(6)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let sessions: u32 = self.conn.query_row(
            &format!("SELECT COUNT(DISTINCT h.session_id) {WHOSE}"),
            params![map, character],
            |r| r.get(0),
        )?;
        Ok(MapHeat {
            map: map.to_string(),
            sessions,
            areas: heat::hot_areas(&cells),
            whole: heat::whole_map(&cells),
        })
    }

    /// Where one saved session's time went, a map each, the map with the most time first. Empty
    /// for a session saved before Leafline kept heat, or one whose minimap dot was never placed.
    pub fn session_heat(&self, id: i64) -> Result<Vec<MapHeat>> {
        let mut stmt = self.conn.prepare(
            "SELECT map, x, y, seconds, exp, kills, mesos, percent FROM session_heat
             WHERE session_id = ?1 ORDER BY map",
        )?;
        let cells = stmt
            .query_map([id], |row| {
                Ok(HeatCell {
                    map: row.get(0)?,
                    x: row.get(1)?,
                    y: row.get(2)?,
                    seconds: row.get(3)?,
                    exp: row.get(4)?,
                    kills: row.get::<_, i64>(5)? as u64,
                    mesos: row.get(6)?,
                    percent: row.get(7)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut maps: Vec<MapHeat> = Vec::new();
        for chunk in cells.chunk_by(|a, b| a.map == b.map) {
            let whole = heat::whole_map(chunk);
            if whole.is_none() {
                continue;
            }
            maps.push(MapHeat {
                map: chunk[0].map.clone(),
                sessions: 1,
                areas: heat::hot_areas(chunk),
                whole,
            });
        }
        let seconds = |m: &MapHeat| m.whole.as_ref().map_or(0.0, |w| w.seconds);
        maps.sort_by(|a, b| seconds(b).total_cmp(&seconds(a)));
        Ok(maps)
    }
}

/// Writes a session's heat cells to the row `id`, replacing what was there.
pub(super) fn write_heat(
    tx: &rusqlite::Transaction,
    id: i64,
    cells: &[HeatCell],
    renamed: &dyn Fn(&str) -> rusqlite::Result<String>,
) -> Result<()> {
    tx.execute("DELETE FROM session_heat WHERE session_id = ?1", [id])?;
    let mut insert = tx.prepare(
        "INSERT INTO session_heat (session_id, map, x, y, seconds, exp, kills, mesos, percent)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT (session_id, map, x, y) DO UPDATE SET seconds = seconds + excluded.seconds,
             exp = exp + excluded.exp, kills = kills + excluded.kills, mesos = mesos + excluded.mesos,
             percent = percent + excluded.percent",
    )?;
    for cell in cells
        .iter()
        .filter(|c| c.seconds > 0.0 || c.exp != 0 || c.mesos != 0)
    {
        insert.execute(params![
            id,
            renamed(&cell.map)?,
            cell.x,
            cell.y,
            cell.seconds,
            cell.exp,
            cell.kills as i64,
            cell.mesos,
            cell.percent
        ])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::SessionSummary;

    fn summary(cells: Vec<HeatCell>) -> SessionSummary {
        SessionSummary {
            active_seconds: 900.0,
            heat: cells,
            ..SessionSummary::default()
        }
    }

    fn cell(x: i16, seconds: f64, exp: i64) -> HeatCell {
        HeatCell {
            map: "Test Road : Field".into(),
            x,
            y: 4,
            seconds,
            exp,
            kills: 2,
            mesos: 30,
            percent: 0.0,
        }
    }

    #[test]
    fn heat_adds_up_across_sessions_and_goes_with_a_deleted_one() {
        let mut db = UserData::open_in_memory().unwrap();
        let first = db
            .save_session(
                &summary(vec![cell(3, 500.0, 5000), cell(9, 50.0, 400)]),
                "",
                1,
            )
            .unwrap();
        let second = db
            .save_session(&summary(vec![cell(3, 200.0, 2100)]), "", 2)
            .unwrap();
        // Saving the live session again replaces its cells rather than adding them twice.
        db.update_session(second, &summary(vec![cell(3, 300.0, 3000)]), 3)
            .unwrap();
        let heat = db.map_heat("Test Road : Field", None).unwrap();
        assert_eq!(heat.sessions, 2);
        assert_eq!(heat.areas.len(), 2);
        assert_eq!(heat.areas[0].seconds, 800.0);
        assert_eq!(heat.areas[0].exp, 8000);
        assert!(heat.areas[0].enough);
        assert_eq!(heat.whole.as_ref().unwrap().seconds, 850.0);
        db.delete_session(first).unwrap();
        let heat = db.map_heat("Test Road : Field", Some("Someone")).unwrap();
        assert_eq!(
            heat.sessions, 1,
            "a session whose character wasn't read counts for anyone"
        );
        assert_eq!(heat.areas.len(), 1);
        assert!(!heat.areas[0].enough);
    }

    #[test]
    fn one_sessions_heat_comes_a_map_each_busiest_first() {
        let mut db = UserData::open_in_memory().unwrap();
        let mut other = cell(5, 900.0, 100);
        other.map = "Test Road : Hill".into();
        let id = db
            .save_session(&summary(vec![cell(3, 500.0, 5000), other]), "", 1)
            .unwrap();
        db.save_session(&summary(vec![cell(3, 200.0, 2100)]), "", 2)
            .unwrap();
        let maps = db.session_heat(id).unwrap();
        assert_eq!(maps.len(), 2);
        assert_eq!(maps[0].map, "Test Road : Hill");
        assert_eq!(maps[1].whole.as_ref().unwrap().seconds, 500.0, "another session's time stays out");
        assert!(db.session_heat(id + 10).unwrap().is_empty());
    }

    #[test]
    fn a_renamed_map_keeps_its_heat() {
        let mut db = UserData::open_in_memory().unwrap();
        db.save_session(&summary(vec![cell(3, 500.0, 5000)]), "", 1)
            .unwrap();
        db.rename_map("Test Road : Field", "Test Road : Meadow")
            .unwrap();
        assert!(
            db.map_heat("Test Road : Field", None)
                .unwrap()
                .areas
                .is_empty()
        );
        assert_eq!(
            db.map_heat("Test Road : Meadow", None).unwrap().areas.len(),
            1
        );
    }
}
