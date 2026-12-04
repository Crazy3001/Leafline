//! Each character's quest log, as the game's Quest window last showed it, and the quest totals.

use super::host::{Host, emit};
use crate::error::Result;
use crate::mapdata::questlog::RegionTotal;
use crate::clock::now as unix_now;
use crate::mapdata::wholelog::{Hero, WholeLog, stamp};
use crate::readers::hud::job_code;
use crate::userdata::questlog::QuestLog;

/// Emitted to every window when a character's quest log changes, with the character's name.
pub const QUEST_LOG_EVENT: &str = "quest-log";

/// A character's quest log as last seen, or the last one read's.
pub fn quest_log(h: &dyn Host, name: Option<String>) -> Result<QuestLog> {
    h.records().with(|db| db.quest_log(name.as_deref()))
}

/// Forgets a character's quest log; the next look at the Quest window starts it again.
pub fn forget_quest_log(h: &dyn Host, name: String) -> Result<()> {
    h.records().with(|db| db.forget_quest_log(&name))?;
    emit(h, QUEST_LOG_EVENT, &name);
    Ok(())
}

/// How many quests the data files under each region.
pub fn quest_region_totals(h: &dyn Host) -> Vec<RegionTotal> {
    h.map().atlas().map(|atlas| atlas.quest_region_totals()).unwrap_or_default()
}

/// Every quest in the data with where it stands for a character at `level`, from their quest log
/// as last seen and the quests their Quest Helper shows now (`helper`, by title). Empty without
/// map data.
pub fn whole_quest_log(
    h: &dyn Host,
    name: Option<String>,
    level: Option<u32>,
    helper: Vec<String>,
    map_name: Option<String>,
    map_street: Option<String>,
    map_twin: Option<u32>,
) -> Result<WholeLog> {
    let Some(atlas) = h.map().atlas() else { return Ok(WholeLog::default()) };
    let (log, known) = h.records().with(|db| Ok((db.quest_log(name.as_deref())?, db.known_character(name.as_deref())?)))?;
    let from = map_name.and_then(|name| atlas.find_twin(&name, map_street.as_deref(), map_twin)).map(|m| m.card.map.id);
    // Their level and job as last read of them, where the HUD isn't saying now.
    let hero = Hero {
        level: level.or_else(|| known.as_ref().and_then(|k| k.level)),
        job: known.as_ref().and_then(|k| k.job.as_deref()).and_then(job_code),
        off_island: from.is_some_and(|id| !atlas.on_starting_island(id)),
        now: stamp(unix_now()),
    };
    let mut whole = atlas.whole_quest_log_for(&log, &hero, &helper);
    if let Some(from) = from {
        atlas.add_giver_hops(&mut whole, from, &super::mapdata::travel(h, &atlas));
    }
    Ok(whole)
}
