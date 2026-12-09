//! Heat zones the player kept together as one named training spot on a map, such as platforms
//! they loop between. Kept as the heat squares the spot covers, since zone numbers move as play
//! adds up. Stays with the records; never shared.

use rusqlite::params;
use serde::{Deserialize, Serialize};

use super::UserData;
use crate::error::{Error, Result};

/// More spots than anyone names on one map; stops a runaway list.
const MAX_PER_MAP: usize = 40;
/// Squares one spot can cover; a whole large map is a few thousand.
const MAX_CELLS: usize = 20_000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptSpot {
    pub id: String,
    pub name: String,
    /// Heat squares as `[x, y]`.
    pub cells: Vec<[i32; 2]>,
}

impl UserData {
    /// A map's kept spots (`Street : Name`), in the order they were kept.
    pub fn heat_spots(&self, map: &str) -> Result<Vec<KeptSpot>> {
        let mut stmt = self.conn.prepare("SELECT id, name, cells FROM heat_spots WHERE map = ?1 ORDER BY place")?;
        let rows = stmt.query_map([map], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?))
        })?;
        let mut spots = Vec::new();
        for row in rows {
            let (id, name, cells) = row?;
            spots.push(KeptSpot { id, name, cells: serde_json::from_str(&cells).unwrap_or_default() });
        }
        Ok(spots)
    }

    /// Replaces a map's kept spots with these.
    pub fn set_heat_spots(&mut self, map: &str, spots: &[KeptSpot]) -> Result<()> {
        if spots.len() > MAX_PER_MAP {
            return Err(Error::Invalid(format!("Up to {MAX_PER_MAP} spots can be kept on one map.")));
        }
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM heat_spots WHERE map = ?1", [map])?;
        for (place, spot) in spots.iter().enumerate() {
            let name = spot.name.trim();
            if spot.id.is_empty() || name.is_empty() || spot.cells.is_empty() || spot.cells.len() > MAX_CELLS {
                return Err(Error::Invalid("A kept spot needs a name and the squares it covers.".into()));
            }
            tx.execute(
                "INSERT INTO heat_spots (map, id, place, name, cells) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![map, spot.id, place as i64, name, serde_json::to_string(&spot.cells).map_err(|e| Error::Invalid(e.to_string()))?],
            )?;
        }
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spot(id: &str, name: &str) -> KeptSpot {
        KeptSpot { id: id.into(), name: name.into(), cells: vec![[1, 2], [-3, 4]] }
    }

    #[test]
    fn kept_per_map_in_order_and_replaced() {
        let mut db = UserData::open_in_memory().unwrap();
        let map = "Henesys : Hunting Ground III";
        db.set_heat_spots(map, &[spot("b", " Upper loop "), spot("a", "Ledge")]).unwrap();
        db.set_heat_spots("Ellinia : Other", &[spot("c", "Elsewhere")]).unwrap();
        let kept = db.heat_spots(map).unwrap();
        assert_eq!(kept.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["Upper loop", "Ledge"]);
        assert_eq!(kept[0].cells, vec![[1, 2], [-3, 4]]);

        db.set_heat_spots(map, &[]).unwrap();
        assert!(db.heat_spots(map).unwrap().is_empty());
        assert_eq!(db.heat_spots("Ellinia : Other").unwrap().len(), 1);
    }

    #[test]
    fn follows_a_corrected_map_name() {
        let mut db = UserData::open_in_memory().unwrap();
        db.set_heat_spots("Henesys : Huntng Ground", &[spot("a", "Loop")]).unwrap();
        db.rename_map("Henesys : Huntng Ground", "Henesys : Hunting Ground").unwrap();
        assert_eq!(db.heat_spots("Henesys : Hunting Ground").unwrap().len(), 1);
    }

    #[test]
    fn refuses_a_nameless_spot() {
        let mut db = UserData::open_in_memory().unwrap();
        assert!(db.set_heat_spots("A : B", &[spot("a", "  ")]).is_err());
    }
}
