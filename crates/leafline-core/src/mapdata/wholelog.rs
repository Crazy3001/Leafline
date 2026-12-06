//! Every quest in the data, with where it stands for one character: done, in progress, ready to
//! hand in, one they can take, or one they can't take yet and why. What the game's Quest window
//! showed comes first; the data fills in the rest. A quest that needs another done first shows
//! that one done once it is in progress or done itself, and a series the game lists under its own
//! name stands for the step the player is on. The data has levels and earlier quests but not every
//! condition (jobs, events), so "can take" from the data alone is a guess, and the Available tab,
//! once looked through, says which of those the game doesn't offer.
//!
//! "Can take" from the data alone also asks for the character's job, the quest's dates, and any
//! citizenship or crafting level, which Leafline can't read: those count as held only when the
//! quest log shows a quest that asks as much taken, offered or done.
//!
//! The player's own marks count as readings made when they marked: a quest marked done is done,
//! one marked not done (or dropped) isn't, even where a later quest suggests it, and the step
//! they say they're on is under way. A newer reading that says otherwise wins. A quest gone from
//! In Progress isn't taken as done until the Completed tab or the player says it was handed in.
//!
//! The quests of a series the data names make a questline. Quests of no series stay apart even
//! when one needs another first, and so does a quest leading into a series, as the game's Quest
//! window lists and counts them.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde::Serialize;

use super::atlas::{Atlas, QuestRef, STARTING_REGION, fold};
use super::osms::QuestRecord;
use super::travel::Travel;
use crate::readers::questlog::{DetailCounter, QuestTab, RowIcon};
use crate::userdata::questlog::{LogState, LoggedQuest, Mark, QuestLog, log_key};

/// Where a quest stands for the character.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Stand {
    /// In progress with its counters full, or shown with the ring that stands by a full one.
    Ready,
    InProgress,
    /// On the Available tab, or as far as the data says, one they can start.
    CanTake,
    /// Their level or an earlier quest stands in the way, or the game doesn't offer it.
    NotYet,
    Done,
    /// Was in progress, and a full look at the In Progress tab no longer had it.
    Gone,
}

/// Why a quest can't be taken yet.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotYet {
    /// The level it asks for, when the character is below it.
    pub level: Option<u32>,
    /// Quests to finish first that aren't done.
    pub after: Vec<QuestRef>,
    /// When the Available tab was last looked through without it, though the data says it could
    /// be taken.
    pub not_offered_at: Option<i64>,
    /// Anything else in the way, each said in a few words: job, dates, citizenship, crafting.
    pub why: Vec<String>,
}

/// What is known of the character besides their quest log.
#[derive(Debug, Clone, Default)]
pub struct Hero {
    pub level: Option<u32>,
    /// The client's job code, once the job was read.
    pub job: Option<u32>,
    /// Their map is known and isn't on the starting island.
    pub off_island: bool,
    /// Today as `YYYY-MM-DDThh:mm`; empty leaves dates unchecked.
    pub now: String,
}

/// `unix` seconds as `YYYY-MM-DDThh:mm` UTC, to set against the quest file's dates (which don't
/// state a time zone, so a quest may open or close a few hours off).
pub fn stamp(unix: i64) -> String {
    let (days, secs) = (unix.div_euclid(86_400), unix.rem_euclid(86_400));
    // Days since 1970-01-01 to a civil date, counting years from March.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}", secs / 3600, secs % 3600 / 60)
}

/// A job code in words, by its class: the file limits quests to a class's first job or to all.
fn class_name(job: u32) -> &'static str {
    match job / 100 {
        0 => "Beginners",
        1 => "Warriors",
        2 => "Magicians",
        3 => "Bowmen",
        4 => "Thieves",
        5 => "Pirates",
        _ => "another job",
    }
}

/// `2026-12-09T00:00` as `2026-12-09`.
fn date(stamp: &str) -> &str {
    stamp.split('T').next().unwrap_or(stamp)
}

/// The quest's dates standing in the way today.
fn out_of_date(quest: &QuestRecord, now: &str) -> Option<String> {
    if now.is_empty() {
        return None;
    }
    let limits = &quest.limits;
    if let Some(end) = limits.closes.as_deref().filter(|end| *end < now) {
        return Some(format!("Ended {}", date(end)));
    }
    limits.opens.as_deref().filter(|start| *start > now).map(|start| format!("Opens {}", date(start)))
}

/// The citizenship and crafting levels the quest log proves: the most any quest the game showed
/// taken, offered or done asked for.
#[derive(Default)]
struct Proven {
    citizenship: HashMap<String, u32>,
    crafts: HashMap<u32, u32>,
}

/// Everything besides level and earlier quests that keeps `hero` from taking `quest`.
fn barred(quest: &QuestRecord, hero: &Hero, proven: &Proven) -> Vec<String> {
    let limits = &quest.limits;
    let mut why: Vec<String> = out_of_date(quest, &hero.now).into_iter().collect();
    if !limits.jobs.is_empty() && !hero.job.is_some_and(|job| limits.jobs.contains(&job)) {
        let who = match limits.jobs[..] {
            [0] => "Beginners only".to_string(),
            [one] if one % 100 == 0 => format!("Only for {} before 2nd job", class_name(one)),
            _ => "Not for your job".to_string(),
        };
        why.push(if hero.job.is_none() { format!("{who} (your job isn't read yet)") } else { who });
    }
    let left = hero.off_island || hero.job.is_some_and(|job| job != 0);
    if left && quest.region.as_deref() == Some(STARTING_REGION) {
        why.push(format!("You've left {STARTING_REGION}"));
    }
    for (town, grade) in &limits.citizenship {
        if proven.citizenship.get(town).is_none_or(|held| held < grade) {
            why.push(format!("Needs {town} citizenship grade {grade}"));
        }
    }
    for (skill, level) in &limits.crafts {
        if proven.crafts.get(skill).is_none_or(|held| held < level) {
            why.push(format!("Needs a crafting skill at Lv {level}"));
        }
    }
    why
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WholeQuest {
    /// The quest in the data; none for a quest the game listed that the data lacks.
    pub quest_id: Option<u32>,
    pub title: String,
    pub stand: Stand,
    /// Done because a quest that needs it is in progress or done, not seen on the Completed tab.
    pub inferred: bool,
    /// The game listed it under its series' name, and this is the step the player is likely on.
    pub series: Option<String>,
    pub not_yet: Option<NotYet>,
    pub level_min: Option<u32>,
    pub giver: Option<String>,
    pub repeat: Option<String>,
    /// The EXP the data says it pays.
    pub exp: u32,
    /// Maps from the player to whoever gives it, once the player's map is known (see
    /// [`Atlas::add_giver_hops`]).
    pub giver_hops: Option<u32>,
    /// When the Quest window last showed where it stands.
    pub seen_at: Option<i64>,
    /// The questline it is a step of, when the data chains it with others.
    pub line: Option<LineStep>,
    /// The counts the Quest window's detail pane last showed, while it is in progress.
    pub counters: Vec<DetailCounter>,
    /// The player's own mark, while no newer reading says otherwise.
    pub marked: Option<Mark>,
    /// Worth asking the player whether they handed it in: it left In Progress, or left the Quest
    /// Helper with every count full, and they haven't said.
    pub ask: bool,
    /// The player follows it.
    pub followed: bool,
}

/// A quest's place in its questline.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LineStep {
    /// The line's first quest, which tells it apart from every other line.
    pub head: u32,
    /// The series' name in the data, or the first quest's for a line the data doesn't name.
    pub name: String,
    /// Which step this is, from 1; 0 for a row the game listed by the line's name that couldn't be
    /// put on a step.
    pub step: usize,
    /// How many steps the line has.
    pub of: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WholeRegion {
    pub region: String,
    /// The quests here the Quest window showed done, or handed in; not those only taken to be done.
    pub done: usize,
    /// The quests the data and the log have here.
    pub total: usize,
    /// The count the game's Completed tab showed for the region, when read. The game counts a
    /// questline once and a repeated quest each time, so it is a check, not a count of quests.
    pub completed_tab: Option<usize>,
    pub quests: Vec<WholeQuest>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WholeLog {
    pub regions: Vec<WholeRegion>,
    /// Whether the Quest window has been read at all; without it everything is from the data.
    pub seen: bool,
    /// The level "not yet" went by, when it was known.
    pub level: Option<u32>,
    /// The character's job is known, so quests for other jobs are held back with certainty.
    pub job_known: bool,
}

/// A chain longer than this is cut short: no real one is, so a loop in the data stops here.
const CHAIN_LIMIT: usize = 40;

/// Where the log has a quest, by id, after series rows are put on their steps.
struct Placed<'a> {
    logged: &'a LoggedQuest,
    series: Option<String>,
}

/// Whether a mark made at `at` still holds against what the log read of the quest since.
fn holds(mark: Mark, at: i64, q: Option<&LoggedQuest>) -> bool {
    let Some(q) = q else { return true };
    let newer = |t: Option<i64>| t.is_some_and(|t| t > at);
    match mark {
        Mark::Done => !(matches!(q.state, LogState::InProgress | LogState::Available) && newer(q.state_seen_at)),
        Mark::NotDone => !(q.done && newer(q.done_seen_at)),
        Mark::Doing => {
            !((q.done && newer(q.done_seen_at)) || (matches!(q.state, LogState::Gone | LogState::Available) && newer(q.state_seen_at)))
        }
    }
}

/// A row for a quest the log doesn't have yet.
fn blank_row(key: String, quest_id: Option<u32>, title: &str) -> LoggedQuest {
    LoggedQuest {
        key,
        title: title.to_string(),
        cut: false,
        quest_id,
        region: None,
        state: LogState::None,
        state_seen_at: None,
        done: false,
        done_on: None,
        done_seen_at: None,
        on_helper: None,
        icon: None,
        level: None,
        counters: Vec::new(),
        talk_to: None,
        rewards: Vec::new(),
        reward_exp: None,
        reward_mesos: None,
        detail_seen_at: None,
        left_helper_at: None,
    }
}

/// The log as the player's marks and the Quest Helper leave it.
struct Overlaid {
    quests: Vec<LoggedQuest>,
    /// The marks that hold, by log key.
    marks: HashMap<String, Mark>,
    /// Quests the player says aren't done, which no later quest makes done.
    not_done: HashSet<u32>,
    /// The log keys of followed quests.
    followed: HashSet<String>,
}

fn ready(q: &LoggedQuest) -> bool {
    if q.counters.is_empty() {
        q.icon == Some(RowIcon::Ring)
    } else {
        q.counters.iter().all(|c| c.have >= c.need)
    }
}

/// Whether to ask the player if they handed in a quest that stands so.
fn asks(q: &LoggedQuest, stand: Stand) -> bool {
    match stand {
        Stand::Gone => true,
        Stand::Ready | Stand::InProgress => q.left_helper_at.is_some() && ready(q),
        _ => false,
    }
}

impl Atlas {
    /// Every quest in the data and every one the log has that the data lacks, by region, with
    /// where each stands for a character at `level` whose Quest Helper shows `helper`.
    pub fn whole_quest_log(&self, log: &QuestLog, level: Option<u32>, helper: &[String]) -> WholeLog {
        self.whole_quest_log_for(log, &Hero { level, ..Hero::default() }, helper)
    }

    /// [`Atlas::whole_quest_log`] with all that is known of the character.
    pub fn whole_quest_log_for(&self, log: &QuestLog, hero: &Hero, helper: &[String]) -> WholeLog {
        let level = hero.level;
        let Overlaid { quests: log_quests, marks, not_done, followed } = self.overlay(log, helper);
        let mut placed: HashMap<u32, Placed> = HashMap::new();
        let mut extras: Vec<&LoggedQuest> = Vec::new();
        let mut series_rows: Vec<&LoggedQuest> = Vec::new();
        for q in &log_quests {
            match q.quest_id {
                // A finished line whose name is also its first quest's: the row settled on that
                // quest, but on the Completed tab it is the line.
                Some(id) if q.done && q.state != LogState::InProgress && self.names_its_series(id, q) => series_rows.push(q),
                Some(id) if self.quests.contains_key(&id) => {
                    placed.insert(id, Placed { logged: q, series: None });
                }
                Some(_) => extras.push(q),
                None if self.series_quests(&q.title, q.region.as_deref()).len() > 1 => series_rows.push(q),
                None => extras.push(q),
            }
        }

        // What is done or under way, and so what every quest before them must be.
        let started = |placed: &HashMap<u32, Placed>| -> HashSet<u32> {
            let mut known: HashSet<u32> = placed
                .iter()
                .filter(|(_, p)| p.logged.done || p.logged.state == LogState::InProgress)
                .map(|(id, _)| *id)
                .collect();
            let mut queue: Vec<u32> = known.iter().copied().collect();
            while let Some(id) = queue.pop() {
                let before = self.quests.get(&id).map(|q| q.follows.clone()).unwrap_or_default();
                let leads: Vec<u32> = self.quests.values().filter(|q| q.next_quest_id == Some(id)).map(|q| q.id).collect();
                for earlier in before.into_iter().chain(leads) {
                    if known.insert(earlier) {
                        queue.push(earlier);
                    }
                }
            }
            known
        };

        // A series row stands for its step on the Quest Helper, or else the first step not done.
        // On the Completed tab, and not under way, it stands for the whole line: the game lists a
        // line there once, by its name, when it is finished. (Every series in the data is one
        // quest after another, none a pick-one set, so every step of it was done.)
        let helped: HashSet<String> = helper.iter().map(|t| fold(t)).collect();
        for row in series_rows {
            let steps = self.series_quests(&row.title, row.region.as_deref());
            if row.done && row.state != LogState::InProgress {
                let mut stood = false;
                for &id in &steps {
                    if let std::collections::hash_map::Entry::Vacant(free) = placed.entry(id) {
                        free.insert(Placed { logged: row, series: Some(row.title.clone()) });
                        stood = true;
                    }
                }
                if !stood {
                    extras.push(row);
                }
                continue;
            }
            let known = started(&placed);
            let on_helper = steps.iter().find(|id| self.quests.get(id).is_some_and(|q| helped.contains(&fold(&q.name))));
            let step = on_helper.or_else(|| steps.iter().find(|id| !known.contains(id) && !placed.contains_key(id)));
            match step {
                Some(&id) if !placed.contains_key(&id) => {
                    placed.insert(id, Placed { logged: row, series: Some(row.title.clone()) });
                }
                // The Quest Helper's reading already has that step under way, by its own name.
                Some(&id) if on_helper.is_some() && placed.get(&id).is_some_and(|p| p.logged.state == LogState::InProgress) => {}
                _ => extras.push(row),
            }
        }

        let known = started(&placed);
        let done: HashSet<u32> = self
            .quests
            .keys()
            .copied()
            .filter(|id| !not_done.contains(id))
            .filter(|id| match placed.get(id) {
                Some(p) => p.logged.done || (known.contains(id) && p.logged.state != LogState::InProgress),
                None => known.contains(id),
            })
            .collect();
        let available_whole = log.looks.iter().find(|l| l.tab == QuestTab::Available).and_then(|l| l.whole_at);
        let available_at = |q: &LoggedQuest| q.state == LogState::Available;

        let mut proven = Proven::default();
        for (id, p) in &placed {
            let shown = p.logged.done || matches!(p.logged.state, LogState::InProgress | LogState::Available | LogState::Gone);
            let Some(quest) = self.quests.get(id).filter(|_| shown) else { continue };
            for (town, grade) in &quest.limits.citizenship {
                let held = proven.citizenship.entry(town.clone()).or_default();
                *held = (*held).max(*grade);
            }
            for (skill, level) in &quest.limits.crafts {
                let held = proven.crafts.entry(*skill).or_default();
                *held = (*held).max(*level);
            }
        }

        let lines = self.questlines();
        // A row the game listed by a line's name, that no step could stand for, still goes with it.
        let named_lines: HashMap<String, &LineStep> = lines.values().filter(|l| l.step == 1).map(|l| (fold(&l.name), l)).collect();

        let mut regions: BTreeMap<String, Vec<WholeQuest>> = BTreeMap::new();
        for quest in self.quests.values() {
            let entry = placed.get(&quest.id);
            let logged = entry.map(|p| p.logged);
            let (stand, inferred, not_yet) = match logged {
                Some(q) if q.state == LogState::InProgress && entry.is_some_and(|p| p.series.is_none() || !done.contains(&quest.id)) => {
                    (if ready(q) { Stand::Ready } else { Stand::InProgress }, false, None)
                }
                // Offered again: a repeat, or offered since it was seen done.
                Some(q) if available_at(q) && (!q.done || quest.repeat.is_some() || q.state_seen_at > q.done_seen_at) => {
                    match out_of_date(quest, &hero.now) {
                        None => (Stand::CanTake, false, None),
                        Some(why) => (Stand::NotYet, false, Some(NotYet { why: vec![why], ..NotYet::default() })),
                    }
                }
                Some(q) if q.done => (Stand::Done, false, None),
                Some(q) if q.state == LogState::Gone => (Stand::Gone, false, None),
                // The game offered it; only its dates can have passed since.
                Some(q) if available_at(q) => match out_of_date(quest, &hero.now) {
                    None => (Stand::CanTake, false, None),
                    Some(why) => (Stand::NotYet, false, Some(NotYet { why: vec![why], ..NotYet::default() })),
                },
                _ if done.contains(&quest.id) => (Stand::Done, true, None),
                _ => self.can_take(quest, level, &done, available_whole, barred(quest, hero, &proven)),
            };
            let marked = logged.and_then(|q| marks.get(&q.key).copied());
            let row = WholeQuest {
                ask: marked.is_none() && logged.is_some_and(|q| asks(q, stand)),
                followed: followed.contains(&log_key(Some(quest.id), "")) || logged.is_some_and(|q| followed.contains(&q.key)),
                marked,
                quest_id: Some(quest.id),
                title: quest.name.clone(),
                stand,
                inferred,
                series: entry.and_then(|p| p.series.clone()),
                not_yet,
                level_min: quest.level_min,
                giver: quest.npc_id.and_then(|npc| self.npc_names.get(&npc).cloned()),
                repeat: quest.repeat.clone(),
                exp: quest.reward_exp,
                giver_hops: None,
                seen_at: logged.and_then(|q| if q.done { q.done_seen_at.or(q.state_seen_at) } else { q.state_seen_at }),
                line: lines.get(&quest.id).cloned(),
                counters: logged.filter(|q| q.state == LogState::InProgress).map(|q| q.counters.clone()).unwrap_or_default(),
            };
            regions.entry(quest.region.clone().unwrap_or_else(|| "Other".into())).or_default().push(row);
        }
        for q in extras {
            let stand = match q.state {
                LogState::InProgress if ready(q) => Stand::Ready,
                LogState::InProgress => Stand::InProgress,
                _ if q.done => Stand::Done,
                LogState::Available => Stand::CanTake,
                LogState::Gone => Stand::Gone,
                LogState::None => continue,
            };
            let title = if q.cut { format!("{}…", q.title) } else { q.title.clone() };
            let marked = marks.get(&q.key).copied();
            regions.entry(q.region.clone().unwrap_or_else(|| "Other".into())).or_default().push(WholeQuest {
                ask: marked.is_none() && asks(q, stand),
                followed: followed.contains(&q.key),
                marked,
                quest_id: None,
                title,
                stand,
                inferred: false,
                series: None,
                not_yet: None,
                level_min: q.level,
                giver: None,
                repeat: None,
                exp: 0,
                giver_hops: None,
                seen_at: q.state_seen_at,
                line: named_lines.get(&fold(&q.title)).map(|l| LineStep { step: 0, ..(*l).clone() }),
                counters: if q.state == LogState::InProgress { q.counters.clone() } else { Vec::new() },
            });
        }

        let counted: HashMap<&str, usize> = log
            .regions
            .iter()
            .filter(|r| r.tab == QuestTab::Completed)
            .map(|r| (r.region.as_str(), r.count as usize))
            .collect();
        let regions = regions
            .into_iter()
            .map(|(region, mut quests)| {
                quests.sort_by(|a, b| a.level_min.unwrap_or(0).cmp(&b.level_min.unwrap_or(0)).then_with(|| a.title.cmp(&b.title)));
                let done = quests.iter().filter(|q| q.stand == Stand::Done && !q.inferred).count();
                let completed_tab = counted.get(region.as_str()).copied();
                WholeRegion { total: quests.len(), done, completed_tab, region, quests }
            })
            .collect();
        WholeLog { regions, seen: !log.looks.is_empty(), level, job_known: hero.job.is_some() }
    }

    /// The log with the player's marks laid over it, each as a reading made when they marked, and
    /// the quests the Quest Helper shows now (by title) under way where the log lacks them.
    fn overlay(&self, log: &QuestLog, helper: &[String]) -> Overlaid {
        let mut quests = log.quests.clone();
        let have: HashSet<u32> = quests.iter().filter_map(|q| q.quest_id).collect();
        // Helper quests not kept yet: only a title that is one quest's alone, outside a series
        // (a series row the game lists by the series' name is put on its step by the Helper).
        for title in helper {
            let key = fold(title);
            let mut named = self.quests.values().filter(|q| fold(&q.name) == key);
            if let (Some(one), None) = (named.next(), named.next())
                && one.chain.is_none()
                && !have.contains(&one.id)
            {
                let mut row = blank_row(log_key(Some(one.id), &one.name), Some(one.id), &one.name);
                row.region = one.region.clone();
                row.state = LogState::InProgress;
                row.on_helper = Some(true);
                quests.push(row);
            }
        }
        let mut marks = HashMap::new();
        let mut not_done = HashSet::new();
        for m in &log.marks {
            let (Some(mark), Some(at)) = (m.mark, m.marked_at) else { continue };
            let found = quests.iter().position(|q| q.key == m.key);
            if !holds(mark, at, found.map(|i| &quests[i])) {
                continue;
            }
            let q = match found {
                Some(i) => &mut quests[i],
                None if m.quest_id.is_some_and(|id| self.quests.contains_key(&id)) => {
                    let mut row = blank_row(m.key.clone(), m.quest_id, &m.title);
                    row.region = m.quest_id.and_then(|id| self.quests.get(&id)).and_then(|q| q.region.clone());
                    quests.push(row);
                    quests.last_mut().unwrap()
                }
                None => continue,
            };
            let older = q.state_seen_at.is_none_or(|t| t <= at);
            match mark {
                Mark::Done => {
                    q.done = true;
                    q.done_seen_at = Some(at);
                    if older && matches!(q.state, LogState::InProgress | LogState::Gone | LogState::Available) {
                        q.state = LogState::None;
                    }
                }
                Mark::NotDone => {
                    q.done = false;
                    q.done_seen_at = None;
                    if older && matches!(q.state, LogState::InProgress | LogState::Gone) {
                        q.state = LogState::None;
                    }
                    not_done.extend(m.quest_id);
                }
                Mark::Doing => {
                    q.done = false;
                    q.state = LogState::InProgress;
                    q.state_seen_at = Some(at);
                    q.left_helper_at = None;
                }
            }
            marks.insert(m.key.clone(), mark);
        }
        let followed = log.marks.iter().filter(|m| m.follow).map(|m| m.key.clone()).collect();
        Overlaid { quests, marks, not_done, followed }
    }

    /// Says on every quest how many maps lie between `from` and the nearest place its giver
    /// stands, walking or by the rides and scrolls in `travel`.
    pub fn add_giver_hops(&self, whole: &mut WholeLog, from: u32, travel: &Travel) {
        let walking = self.hops_from(from);
        let shorter = self.shortcuts_from(from, travel, &walking);
        let mut nearest: HashMap<u32, u32> = HashMap::new();
        for (map, npcs) in &self.npcs_on {
            let Some(hops) = shorter.get(map).map(|s| s.hops).or_else(|| walking.get(map).copied()) else { continue };
            for &npc in npcs {
                let best = nearest.entry(npc).or_insert(hops);
                *best = (*best).min(hops);
            }
        }
        for row in whole.regions.iter_mut().flat_map(|r| &mut r.quests) {
            row.giver_hops = row
                .quest_id
                .and_then(|id| self.quests.get(&id))
                .and_then(|q| q.npc_id)
                .and_then(|npc| nearest.get(&npc).copied());
        }
    }

    /// Every quest in a series of two or more, with its place there.
    pub fn questlines(&self) -> HashMap<u32, LineStep> {
        let series_key = |q: &QuestRecord| q.chain.as_deref().map(|c| format!("{}|{}", fold(c), q.region.as_deref().unwrap_or("")));
        let mut members: BTreeMap<String, Vec<u32>> = BTreeMap::new();
        for q in self.quests.values() {
            if let Some(key) = series_key(q) {
                members.entry(key).or_default().push(q.id);
            }
        }
        // What each quest leads on to: its next quest, and the quests that need it first.
        let mut leads: HashMap<u32, Vec<u32>> = HashMap::new();
        for q in self.quests.values() {
            let earlier = q.follows.iter().copied().filter(|id| *id != q.id && self.quests.contains_key(id)).map(|e| (e, q.id));
            let next = q.next_quest_id.filter(|n| *n != q.id && self.quests.contains_key(n)).map(|n| (q.id, n));
            for (from, to) in earlier.chain(next) {
                let after = leads.entry(from).or_default();
                if !after.contains(&to) {
                    after.push(to);
                }
            }
        }

        let mut out = HashMap::new();
        for mut ids in members.into_values().filter(|ids| ids.len() > 1) {
            ids.sort_unstable();
            let order = self.line_order(&ids, &leads);
            let head = order[0];
            let name = order.iter().find_map(|id| self.quests[id].chain.clone()).unwrap_or_else(|| self.quests[&head].name.clone());
            for (i, &id) in order.iter().enumerate() {
                out.insert(id, LineStep { head, name: name.clone(), step: i + 1, of: order.len() });
            }
        }
        out
    }

    /// A line's quests in the order they're done: each after the ones leading to it, the lower
    /// level first where the data doesn't say. A loop in the data ends the walk; the rest follow.
    fn line_order(&self, ids: &[u32], leads: &HashMap<u32, Vec<u32>>) -> Vec<u32> {
        let inside: HashSet<u32> = ids.iter().copied().collect();
        let mut waiting: HashMap<u32, usize> = ids.iter().map(|&id| (id, 0)).collect();
        for id in ids {
            for next in leads.get(id).into_iter().flatten().filter(|n| inside.contains(n)) {
                *waiting.get_mut(next).unwrap() += 1;
            }
        }
        let rank = |id: &u32| (self.quests[id].level_min.unwrap_or(0), *id);
        let mut order: Vec<u32> = Vec::with_capacity(ids.len());
        let mut free: Vec<u32> = ids.iter().copied().filter(|id| waiting[id] == 0).collect();
        while !free.is_empty() && order.len() < CHAIN_LIMIT {
            free.sort_by_key(|id| std::cmp::Reverse(rank(id)));
            let id = free.pop().unwrap();
            order.push(id);
            for next in leads.get(&id).into_iter().flatten().filter(|n| inside.contains(n)) {
                let left = waiting.get_mut(next).unwrap();
                *left -= 1;
                if *left == 0 {
                    free.push(*next);
                }
            }
        }
        let mut rest: Vec<u32> = ids.iter().copied().filter(|id| !order.contains(id)).collect();
        rest.sort_by_key(rank);
        order.extend(rest);
        order
    }

    /// Whether a quest not in the log can be taken, as far as the data and the Available tab say.
    fn can_take(
        &self,
        quest: &QuestRecord,
        level: Option<u32>,
        done: &HashSet<u32>,
        available_whole: Option<i64>,
        why: Vec<String>,
    ) -> (Stand, bool, Option<NotYet>) {
        let low = level.zip(quest.level_min).and_then(|(at, min)| (at < min).then_some(min));
        let after: Vec<QuestRef> = quest.follows.iter().filter(|id| !done.contains(id)).filter_map(|id| self.quest_ref(*id)).collect();
        let clear = low.is_none() && after.is_empty() && why.is_empty();
        let not_offered_at = clear.then_some(available_whole).flatten();
        if clear && not_offered_at.is_none() {
            return (Stand::CanTake, false, None);
        }
        (Stand::NotYet, false, Some(NotYet { level: low, after, not_offered_at, why }))
    }

    /// Whether a row's title is the name of a series of two or more that quest `id` is in.
    fn names_its_series(&self, id: u32, row: &LoggedQuest) -> bool {
        let chain = self.quests.get(&id).and_then(|q| q.chain.as_deref());
        chain.is_some_and(|c| fold(c) == fold(&row.title)) && self.series_quests(&row.title, row.region.as_deref()).len() > 1
    }

    /// The quests of the series named `name` (as the data names it), in the order they're done,
    /// within `region` when the data files that series there.
    fn series_quests(&self, name: &str, region: Option<&str>) -> Vec<u32> {
        let key = fold(name);
        let all: Vec<&QuestRecord> = self.quests.values().filter(|q| q.chain.as_deref().is_some_and(|c| fold(c) == key)).collect();
        let here: Vec<&QuestRecord> = all.iter().copied().filter(|q| region.is_some_and(|r| q.region.as_deref() == Some(r))).collect();
        let members = if here.is_empty() { all } else { here };
        let ids: HashSet<u32> = members.iter().map(|q| q.id).collect();
        // Walk each step to the next, from the ones no other step leads to.
        let mut order: Vec<u32> = Vec::new();
        let mut heads: Vec<&QuestRecord> =
            members.iter().copied().filter(|q| !members.iter().any(|m| m.next_quest_id == Some(q.id) || (q.follows.contains(&m.id) && m.id != q.id))).collect();
        heads.sort_by_key(|q| (q.level_min.unwrap_or(0), q.id));
        for head in heads {
            let mut at = Some(head.id);
            while let Some(id) = at.filter(|id| ids.contains(id) && !order.contains(id) && order.len() < CHAIN_LIMIT) {
                order.push(id);
                at = self.quests.get(&id).and_then(|q| q.next_quest_id).or_else(|| members.iter().find(|m| m.follows.contains(&id)).map(|m| m.id));
            }
        }
        let mut rest: Vec<&QuestRecord> = members.into_iter().filter(|q| !order.contains(&q.id)).collect();
        rest.sort_by_key(|q| (q.level_min.unwrap_or(0), q.id));
        order.extend(rest.into_iter().map(|q| q.id));
        order
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mapdata::osms::{Dataset, QuestLimits};
    use crate::readers::questlog::DetailCounter;
    use crate::userdata::questlog::{RegionCount, TabLook};

    fn quest(id: u32, name: &str, region: &str, level: u32) -> QuestRecord {
        QuestRecord { id, name: name.into(), region: Some(region.into()), level_min: Some(level), ..QuestRecord::default() }
    }

    #[test]
    fn can_take_asks_for_the_job_the_dates_and_citizenship() {
        let limited = |id, name: &str, limits: QuestLimits| QuestRecord { limits, ..quest(id, name, "Fern Isle", 1) };
        let atlas = Atlas::new(Dataset {
            quests: vec![
                limited(1, "Bow Lesson", QuestLimits { jobs: vec![300], ..QuestLimits::default() }),
                limited(2, "Old Feast", QuestLimits { closes: Some("2026-08-12T23:59".into()), ..QuestLimits::default() }),
                limited(3, "Next Feast", QuestLimits { opens: Some("2027-01-01T00:00".into()), ..QuestLimits::default() }),
                limited(4, "Town Errand", QuestLimits { citizenship: vec![("Fernby".into(), 1)], ..QuestLimits::default() }),
                limited(5, "Town Welcome", QuestLimits { citizenship: vec![("Fernby".into(), 2)], ..QuestLimits::default() }),
            ],
            ..Dataset::default()
        });
        let archer = Hero { level: Some(30), job: Some(300), now: stamp(1_796_400_000), ..Hero::default() };
        let whole = atlas.whole_quest_log_for(&QuestLog::default(), &archer, &[]);
        assert_eq!(of(&whole, "Bow Lesson").stand, Stand::CanTake);
        let why = |whole: &WholeLog, title: &str| of(whole, title).not_yet.clone().unwrap().why;
        assert_eq!(why(&whole, "Old Feast"), ["Ended 2026-08-12"]);
        assert_eq!(why(&whole, "Next Feast"), ["Opens 2027-01-01"]);
        assert_eq!(why(&whole, "Town Errand"), ["Needs Fernby citizenship grade 1"]);

        let hunter = Hero { job: Some(310), ..archer.clone() };
        let whole = atlas.whole_quest_log_for(&QuestLog::default(), &hunter, &[]);
        assert_eq!(why(&whole, "Bow Lesson"), ["Only for Bowmen before 2nd job"]);

        // A grade 2 quest done proves grade 1.
        let log = QuestLog { quests: vec![logged(Some(5), "Town Welcome", "Fern Isle", LogState::None, true)], ..QuestLog::default() };
        let whole = atlas.whole_quest_log_for(&log, &archer, &[]);
        assert_eq!(of(&whole, "Town Errand").stand, Stand::CanTake);
    }

    #[test]
    fn a_stamp_is_the_civil_date() {
        assert_eq!(stamp(0), "1970-01-01T00:00");
        assert_eq!(stamp(1_796_400_000), "2026-12-04T16:00");
    }

    fn atlas() -> Atlas {
        let mut first = quest(1, "Baskets One", "Meadow", 5);
        first.chain = Some("Baskets For Bea".into());
        first.next_quest_id = Some(2);
        let mut second = quest(2, "Baskets Two", "Meadow", 8);
        second.chain = Some("Baskets For Bea".into());
        second.follows = vec![1];
        let mut third = quest(3, "Baskets Three", "Meadow", 10);
        third.chain = Some("Baskets For Bea".into());
        third.follows = vec![2];
        let lone = quest(4, "Lone Errand", "Meadow", 3);
        let high = quest(5, "Far Errand", "Cliffs", 40);
        let mut after = quest(6, "Errand After", "Cliffs", 1);
        after.follows = vec![4];
        Atlas::new(Dataset { quests: vec![first, second, third, lone, high, after], ..Dataset::default() })
    }

    fn logged(id: Option<u32>, title: &str, region: &str, state: LogState, done: bool) -> LoggedQuest {
        LoggedQuest {
            key: title.into(),
            title: title.into(),
            cut: false,
            quest_id: id,
            region: Some(region.into()),
            state,
            state_seen_at: Some(100),
            done,
            done_on: None,
            done_seen_at: done.then_some(100),
            on_helper: None,
            icon: None,
            level: None,
            counters: Vec::new(),
            talk_to: None,
            rewards: Vec::new(),
            reward_exp: None,
            reward_mesos: None,
            detail_seen_at: None,
            left_helper_at: None,
        }
    }

    fn stands(whole: &WholeLog) -> Vec<(String, Stand, bool)> {
        let mut all: Vec<(String, Stand, bool)> =
            whole.regions.iter().flat_map(|r| r.quests.iter().map(|q| (q.title.clone(), q.stand, q.inferred))).collect();
        all.sort_by(|a, b| a.0.cmp(&b.0));
        all
    }

    fn of<'a>(whole: &'a WholeLog, title: &str) -> &'a WholeQuest {
        whole.regions.iter().flat_map(|r| &r.quests).find(|q| q.title == title).unwrap()
    }

    #[test]
    fn with_no_log_the_data_says_what_can_be_taken_and_why_not() {
        let whole = atlas().whole_quest_log(&QuestLog::default(), Some(6), &[]);
        assert!(!whole.seen);
        assert_eq!(of(&whole, "Baskets One").stand, Stand::CanTake);
        assert_eq!(of(&whole, "Lone Errand").stand, Stand::CanTake);
        let far = of(&whole, "Far Errand");
        assert_eq!((far.stand, far.not_yet.as_ref().unwrap().level), (Stand::NotYet, Some(40)));
        let two = of(&whole, "Baskets Two");
        assert_eq!(two.not_yet.as_ref().unwrap().level, Some(8), "both its level and the step before");
        assert_eq!(two.not_yet.as_ref().unwrap().after.iter().map(|q| q.id).collect::<Vec<_>>(), [1]);
        let without = atlas().whole_quest_log(&QuestLog::default(), None, &[]);
        assert_eq!(of(&without, "Far Errand").stand, Stand::CanTake, "with no level, only earlier quests stand in the way");
    }

    #[test]
    fn a_series_row_stands_for_its_step_and_the_steps_before_are_done() {
        let log = QuestLog {
            character: Some("Tester".into()),
            looks: vec![TabLook { tab: QuestTab::InProgress, seen_at: 100, whole_at: None }],
            quests: vec![logged(None, "Baskets For Bea", "Meadow", LogState::InProgress, false), logged(Some(4), "Lone Errand", "Meadow", LogState::None, true)],
            regions: vec![RegionCount { tab: QuestTab::Completed, region: "Meadow".into(), count: 7, seen_at: 100 }],
            marks: Vec::new(),
        };
        // With nothing else to go by, it is the first step not done.
        let whole = atlas().whole_quest_log(&log, Some(20), &[]);
        assert_eq!(of(&whole, "Baskets One").stand, Stand::InProgress);
        assert_eq!(of(&whole, "Baskets One").series.as_deref(), Some("Baskets For Bea"));
        assert_eq!(of(&whole, "Baskets Two").stand, Stand::NotYet);
        // The Quest Helper names the step.
        let whole = atlas().whole_quest_log(&log, Some(20), &["Baskets Two".into()]);
        assert_eq!(
            stands(&whole),
            [
                ("Baskets One".into(), Stand::Done, true),
                ("Baskets Three".into(), Stand::NotYet, false),
                ("Baskets Two".into(), Stand::InProgress, false),
                ("Errand After".into(), Stand::CanTake, false),
                ("Far Errand".into(), Stand::NotYet, false),
                ("Lone Errand".into(), Stand::Done, false),
            ]
        );
        let meadow = whole.regions.iter().find(|r| r.region == "Meadow").unwrap();
        assert_eq!((meadow.done, meadow.total), (1, 4), "only what the Quest window showed done; Baskets One is taken to be");
        assert_eq!(meadow.completed_tab, Some(7), "the game's own count, kept as a check");
    }

    #[test]
    fn a_series_stands_apart_from_other_series_and_the_quest_leading_into_it() {
        let mut atlas_quests = vec![quest(10, "Lead In", "Town", 2)];
        let mut a = quest(11, "Bells One", "Town", 3);
        a.chain = Some("Ringing Bells".into());
        a.follows = vec![10];
        let mut b = quest(12, "Bells Two", "Town", 3);
        b.chain = Some("Ringing Bells".into());
        let mut c = quest(13, "Bells Again", "Town", 9);
        c.chain = Some("More Bells".into());
        c.follows = vec![12];
        atlas_quests.extend([a, b, c, quest(14, "Alone", "Town", 1)]);
        let atlas = Atlas::new(Dataset { quests: atlas_quests, ..Dataset::default() });
        let lines = atlas.questlines();
        let step = |id: u32| lines.get(&id).map(|l| (l.head, l.name.as_str(), l.step, l.of));
        assert_eq!(step(10), None, "the game lists the quest leading in by itself");
        assert_eq!(step(11), Some((11, "Ringing Bells", 1, 2)));
        assert_eq!(step(12), Some((11, "Ringing Bells", 2, 2)));
        assert_eq!(step(13), None, "a series of one, named apart, is no line");
        assert_eq!(step(14), None);

        // A quest of no series is no line with the one that needs it.
        let mut wish = quest(31, "Guard's Wish", "Town", 46);
        wish.follows = vec![30];
        let apart = Atlas::new(Dataset { quests: vec![quest(30, "Guard", "Town", 19), wish], ..Dataset::default() });
        assert!(apart.questlines().is_empty());

        // Real data has a series the game lists by its own name: it lands on its step, in its line.
        let mut first = quest(20, "Maya's First Collection", "Henesys", 30);
        first.chain = Some("Collecting For Maya".into());
        let mut second = quest(21, "Maya's Second Collection", "Henesys", 30);
        second.chain = Some("Collecting For Maya".into());
        let atlas = Atlas::new(Dataset { quests: vec![first, second], ..Dataset::default() });
        let mut row = logged(None, "Collecting For Maya", "Henesys", LogState::InProgress, false);
        row.counters = vec![DetailCounter { name: "Cap".into(), have: 28, need: 20 }];
        let log = QuestLog { character: Some("Tester".into()), looks: Vec::new(), quests: vec![row], regions: Vec::new(), marks: Vec::new() };
        let whole = atlas.whole_quest_log(&log, Some(34), &["Maya's First Collection".into()]);
        let on = of(&whole, "Maya's First Collection");
        assert_eq!(on.stand, Stand::Ready, "a count past its target is kept, and full");
        assert_eq!(on.counters[0].have, 28);
        assert_eq!(on.line.as_ref().map(|l| (l.name.as_str(), l.step, l.of)), Some(("Collecting For Maya", 1, 2)));
        assert!(whole.regions.iter().flat_map(|r| &r.quests).all(|q| q.quest_id.is_some()), "nothing left out as not in the data");
    }

    #[test]
    fn a_series_on_the_completed_tab_is_done_every_step() {
        // The game's Completed tab lists a finished line once, by its name.
        let log = QuestLog {
            character: Some("Tester".into()),
            looks: vec![TabLook { tab: QuestTab::Completed, seen_at: 100, whole_at: Some(100) }],
            quests: vec![logged(None, "Baskets For Bea", "Meadow", LogState::None, true)],
            regions: Vec::new(),
            marks: Vec::new(),
        };
        let whole = atlas().whole_quest_log(&log, Some(20), &["Baskets Two".into()]);
        for title in ["Baskets One", "Baskets Two", "Baskets Three"] {
            let q = of(&whole, title);
            assert_eq!((q.stand, q.inferred), (Stand::Done, false), "{title} was shown done, by its line");
            assert_eq!(q.series.as_deref(), Some("Baskets For Bea"));
        }
        let meadow = whole.regions.iter().find(|r| r.region == "Meadow").unwrap();
        assert_eq!(meadow.done, 3);

        // Listed under way as well, it stands for one step, as before.
        let log = QuestLog { quests: vec![logged(None, "Baskets For Bea", "Meadow", LogState::InProgress, true)], ..log };
        let whole = atlas().whole_quest_log(&log, Some(20), &[]);
        assert_eq!(of(&whole, "Baskets Three").stand, Stand::NotYet);
    }

    #[test]
    fn a_completed_line_named_for_its_first_quest_is_done_every_step() {
        let step = |id, name: &str| {
            let mut q = quest(id, name, "Town", 3);
            q.chain = Some("Digging".into());
            q
        };
        let mut second = step(2, "Clearing Out");
        second.follows = vec![1];
        let atlas = Atlas::new(Dataset { quests: vec![step(1, "Digging"), second], ..Dataset::default() });
        let log = QuestLog {
            character: Some("Tester".into()),
            looks: Vec::new(),
            quests: vec![logged(Some(1), "Digging", "Town", LogState::None, true)],
            regions: Vec::new(),
            marks: Vec::new(),
        };
        let whole = atlas.whole_quest_log(&log, Some(20), &[]);
        for title in ["Digging", "Clearing Out"] {
            assert_eq!(of(&whole, title).stand, Stand::Done, "{title}");
        }
        assert_eq!(of(&whole, "Clearing Out").series.as_deref(), Some("Digging"));
    }

    #[test]
    fn full_counters_are_ready_and_a_quest_the_data_lacks_is_kept() {
        let mut errand = logged(Some(4), "Lone Errand", "Meadow", LogState::InProgress, false);
        errand.counters = vec![DetailCounter { name: "Leaves".into(), have: 10, need: 10 }];
        let log = QuestLog {
            character: Some("Tester".into()),
            looks: vec![TabLook { tab: QuestTab::Available, seen_at: 100, whole_at: Some(90) }],
            quests: vec![errand, logged(None, "Festival Lanterns", "Event", LogState::InProgress, false)],
            regions: Vec::new(),
            marks: Vec::new(),
        };
        let whole = atlas().whole_quest_log(&log, Some(6), &[]);
        assert_eq!(of(&whole, "Lone Errand").stand, Stand::Ready);
        assert_eq!(of(&whole, "Festival Lanterns").quest_id, None);
        // The Available tab was looked through without Baskets One, so the game doesn't offer it.
        let one = of(&whole, "Baskets One");
        assert_eq!((one.stand, one.not_yet.as_ref().unwrap().not_offered_at), (Stand::NotYet, Some(90)));
    }

    fn mark(id: u32, title: &str, mark: Mark, at: i64) -> crate::userdata::questlog::QuestMark {
        crate::userdata::questlog::QuestMark {
            key: log_key(Some(id), title),
            quest_id: Some(id),
            title: title.into(),
            mark: Some(mark),
            marked_at: Some(at),
            follow: false,
            follow_at: None,
        }
    }

    fn keyed(mut q: LoggedQuest) -> LoggedQuest {
        q.key = log_key(q.quest_id, &q.title);
        q
    }

    #[test]
    fn a_repeat_offered_again_can_be_taken_and_a_quest_gone_from_in_progress_isnt_done() {
        let mut daily = quest(7, "Daily Dew", "Meadow", 1);
        daily.repeat = Some("Daily".into());
        let mut next = quest(8, "After Dew", "Meadow", 1);
        next.follows = vec![9];
        let atlas = Atlas::new(Dataset { quests: vec![daily, next, quest(9, "Dropped Errand", "Meadow", 1)], ..Dataset::default() });
        let mut dew = logged(Some(7), "Daily Dew", "Meadow", LogState::Available, true);
        dew.done_seen_at = Some(200);
        let dropped = logged(Some(9), "Dropped Errand", "Meadow", LogState::Gone, false);
        let log = QuestLog { quests: vec![dew, dropped], ..QuestLog::default() };
        let whole = atlas.whole_quest_log(&log, Some(10), &[]);
        assert_eq!(of(&whole, "Daily Dew").stand, Stand::CanTake, "the game offers it again");
        let gone = of(&whole, "Dropped Errand");
        assert_eq!((gone.stand, gone.ask), (Stand::Gone, true), "handed in or dropped: asked, not taken as done");
        assert_eq!(of(&whole, "After Dew").stand, Stand::NotYet);
        assert_eq!(whole.regions[0].done, 0);
    }

    #[test]
    fn a_mark_holds_until_a_newer_reading_says_otherwise() {
        let gone = keyed(logged(Some(4), "Lone Errand", "Meadow", LogState::Gone, false));
        let log = QuestLog { quests: vec![gone.clone()], marks: vec![mark(4, "Lone Errand", Mark::Done, 150)], ..QuestLog::default() };
        let whole = atlas().whole_quest_log(&log, Some(20), &[]);
        let errand = of(&whole, "Lone Errand");
        assert_eq!((errand.stand, errand.marked, errand.ask), (Stand::Done, Some(Mark::Done), false), "handed in, they said");
        assert_eq!(of(&whole, "Errand After").stand, Stand::CanTake);

        // Seen in progress after the mark: the game wins.
        let mut again = gone.clone();
        again.state = LogState::InProgress;
        again.state_seen_at = Some(300);
        let log = QuestLog { quests: vec![again], ..log };
        let errand = of(&atlas().whole_quest_log(&log, Some(20), &[]), "Lone Errand").clone();
        assert_eq!((errand.stand, errand.marked), (Stand::InProgress, None));

        // Not done beats what a later quest suggests.
        let log = QuestLog {
            quests: vec![keyed(logged(Some(6), "Errand After", "Cliffs", LogState::InProgress, false))],
            marks: vec![mark(4, "Lone Errand", Mark::NotDone, 150)],
            ..QuestLog::default()
        };
        let whole = atlas().whole_quest_log(&log, Some(20), &[]);
        assert_eq!(of(&whole, "Lone Errand").stand, Stand::CanTake);

        // "I'm on this step" puts it under way and the steps before it done.
        let log = QuestLog { marks: vec![mark(2, "Baskets Two", Mark::Doing, 150)], ..QuestLog::default() };
        let whole = atlas().whole_quest_log(&log, Some(20), &[]);
        assert_eq!(of(&whole, "Baskets Two").stand, Stand::InProgress);
        assert_eq!((of(&whole, "Baskets One").stand, of(&whole, "Baskets One").inferred), (Stand::Done, true));
    }

    #[test]
    fn a_quest_on_the_helper_is_under_way_and_one_that_left_it_full_is_asked_about() {
        let whole = atlas().whole_quest_log(&QuestLog::default(), Some(20), &["Lone Errand".into()]);
        assert_eq!(of(&whole, "Lone Errand").stand, Stand::InProgress);
        assert_eq!(of(&whole, "Errand After").stand, Stand::NotYet, "under way, not done");

        let mut left = keyed(logged(Some(4), "Lone Errand", "Meadow", LogState::InProgress, false));
        left.counters = vec![DetailCounter { name: "Leaves".into(), have: 10, need: 10 }];
        left.left_helper_at = Some(200);
        let log = QuestLog { quests: vec![left], ..QuestLog::default() };
        let errand = of(&atlas().whole_quest_log(&log, Some(20), &[]), "Lone Errand").clone();
        assert_eq!((errand.stand, errand.ask), (Stand::Ready, true));
    }
}
