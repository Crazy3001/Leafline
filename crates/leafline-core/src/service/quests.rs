//! Each character's quest log, as the game's Quest window last showed it, and the quest totals.

use super::host::{Host, emit};
use crate::error::Result;
use crate::mapdata::questlog::RegionTotal;
use crate::clock::now as unix_now;
use crate::mapdata::wholelog::{Hero, WholeLog, stamp};
use crate::readers::hud::job_code;
use crate::readers::questlog::DetailCounter;
use crate::readers::text::squash;
use crate::userdata::questlog::{HelperSeen, LogState, Mark, QuestLog};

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

/// One quest as the Quest Helper shows it, sent by the window that reads it.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelperQuest {
    pub title: String,
    #[serde(default)]
    pub objectives: Vec<HelperObjective>,
}

/// One count line under a Quest Helper quest.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelperObjective {
    pub target: String,
    pub current: u32,
    pub required: u32,
    #[serde(default)]
    pub unread: bool,
}

/// Keeps what the Quest Helper shows now in a character's quest log: each quest there is under
/// way, and one that was there and has gone may be ready to hand in. The window sends it only when
/// what the Helper shows has changed and held for a moment. Titles that fit no quest in
/// the data are left out; counts are kept only when every line read.
pub fn keep_quest_helper(h: &dyn Host, name: String, quests: Vec<HelperQuest>) -> Result<()> {
    let Some(atlas) = h.map().atlas() else { return Ok(()) };
    let seen: Vec<HelperSeen> = quests
        .iter()
        .filter_map(|quest| {
            let readings = [quest.title.as_str()];
            let (title, quest_id) = match atlas.log_quest(&readings, false, None) {
                Some(id) => (atlas.quest_name(id)?, Some(id)),
                None => match atlas.log_series(&readings, false, None)? {
                    (_, ids) if ids.len() == 1 => (atlas.quest_name(ids[0])?, Some(ids[0])),
                    (series, _) => (series, None),
                },
            };
            let read = !quest.objectives.is_empty() && quest.objectives.iter().all(|o| !o.unread && o.required > 0);
            let counters = read.then(|| {
                quest.objectives.iter().map(|o| DetailCounter { name: o.target.clone(), have: o.current, need: o.required }).collect()
            });
            Some(HelperSeen { title, quest_id, counters })
        })
        .collect();
    h.records().with(|db| db.record_quest_helper(&name, &seen, unix_now()))?;
    emit(h, QUEST_LOG_EVENT, &name);
    Ok(())
}

/// Keeps that the game's "Quest Complete!" notice named a quest: its goals are met and it is
/// ready to hand in. `title` is the name as the notice drew it, `cut` when it ended in dots. A
/// name that fits no one quest in the data is let go.
pub fn keep_quest_complete(h: &dyn Host, name: String, title: String, cut: bool) -> Result<()> {
    let Some(atlas) = h.map().atlas() else { return Ok(()) };
    let id = match atlas.log_quest(&[title.as_str()], cut, None) {
        Some(id) => Some(id),
        // A cut name more than one quest starts with: the one under way, if only one is.
        None if cut => {
            let start = squash(&title);
            let log = h.records().with(|db| db.quest_log(Some(&name)))?;
            let mut under_way = log.quests.iter().filter(|q| q.state == LogState::InProgress).filter_map(|q| q.quest_id).filter(
                |&id| atlas.quest_name(id).is_some_and(|n| start.len() >= 8 && squash(&n).starts_with(&start)),
            );
            match (under_way.next(), under_way.next()) {
                (Some(id), None) => Some(id),
                _ => None,
            }
        }
        None => None,
    };
    let Some(id) = id else { return Ok(()) };
    let Some(full) = atlas.quest_name(id) else { return Ok(()) };
    h.records().with(|db| db.record_quest_complete(&name, id, &full, unix_now()))?;
    emit(h, QUEST_LOG_EVENT, &name);
    Ok(())
}

/// Marks a quest done, not done or under way for a character, or clears the mark (`None`). A mark
/// holds until the game shows something newer about the quest.
pub fn set_quest_mark(h: &dyn Host, name: String, quest_id: Option<u32>, title: String, mark: Option<Mark>) -> Result<()> {
    h.records().with(|db| db.set_quest_mark(&name, quest_id, &title, mark, unix_now()))?;
    emit(h, QUEST_LOG_EVENT, &name);
    Ok(())
}

/// Follows a quest for a character, or stops following it.
pub fn set_quest_follow(h: &dyn Host, name: String, quest_id: Option<u32>, title: String, follow: bool) -> Result<()> {
    h.records().with(|db| db.set_quest_follow(&name, quest_id, &title, follow, unix_now()))?;
    emit(h, QUEST_LOG_EVENT, &name);
    Ok(())
}
