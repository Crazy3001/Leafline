//! What a session picked up, from the Pickup Log: each item and how many, the mesos, and the
//! EXP lines whose colour tells the player's own kills from a partymate's share.
//!
//! The log is only counted while it can be seen, so the rates are over the active time since
//! it was first found. Lines that arrived but didn't read, and items no item in the data
//! matches, are counted apart and add nothing: loot may come out short, never over.

use serde::{Deserialize, Serialize};

/// One line of the log, as the session takes it in.
#[derive(Debug, Clone, PartialEq)]
pub enum Pickup {
    Mesos(u64),
    /// An item, named from the item data. `id` is `None` when no item matched the name read.
    Item { id: Option<u32>, name: String, count: u32 },
    Exp { amount: u64, party: bool },
    PartyBonus(u64),
    /// A line that arrived but didn't read.
    Unread,
}

/// The running totals, kept with the session tracker's state.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct LootTally {
    /// The active clock when the log was first seen this session.
    watched_from: Option<f64>,
    mesos: u64,
    items: Vec<LootItem>,
    lines: u32,
    unread: u32,
    unnamed: u32,
    own_exp: u64,
    party_exp: u64,
    party_bonus: u64,
    /// The active clock at the last line that showed party play.
    party_at: Option<f64>,
    /// Mesos and items picked up while the clock was paused (a break, town, standing still):
    /// they count in the totals but not in the rates, which are over the clock's time.
    paused_mesos: u64,
    paused_items: Vec<LootItem>,
    /// The latest items picked up, with when and where, newest first.
    recent: Vec<PickupEntry>,
    /// Every item picked up on a known map, counted by map.
    by_map: Vec<MapLoot>,
    /// Of `by_map`, the items picked up soon after a kill on the same map: what community drop
    /// sharing sends, since a pickup with no kill near it may be a trade, a quest or the ground.
    after_kill: Vec<MapLoot>,
}

/// How many of one item were picked up on one map.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapLoot {
    /// The map as the minimap named it ("street : name").
    pub map: String,
    pub id: u32,
    pub name: String,
    pub count: u64,
}

/// Items picked up together: the same item on the same map within a minute is one entry.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickupEntry {
    /// Unix seconds of the first pickup in the entry.
    pub at: f64,
    /// The map as the minimap named it ("street : name"), when it was known.
    pub map: Option<String>,
    pub id: u32,
    pub name: String,
    pub count: u64,
}

/// Pickup entries kept for the list.
const RECENT_KEPT: usize = 200;
/// Seconds after an entry's first pickup in which the same item on the same map joins it.
const RECENT_JOIN: f64 = 60.0;

/// One item and how many were picked up.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LootItem {
    pub id: u32,
    pub name: String,
    pub count: u64,
}

/// What the session shows of its loot.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LootSummary {
    /// The log has been seen this session, so the totals mean something.
    pub watched: bool,
    /// Active seconds since it was first seen: what the rates are over.
    pub seconds: f64,
    pub mesos: u64,
    /// Over the mesos picked up while the clock ran.
    pub mesos_per_hour: Option<f64>,
    /// Most picked up first.
    pub items: Vec<LootItem>,
    /// Of `mesos`, those picked up while the clock was paused: not in the rate.
    pub paused_mesos: u64,
    /// The items picked up while the clock ran, most first: what loot rates are over.
    pub rate_items: Vec<LootItem>,
    /// Lines counted, read or not.
    pub lines: u32,
    pub unread: u32,
    /// Items whose name matched nothing in the item data.
    pub unnamed: u32,
    pub own_exp: u64,
    pub party_exp: u64,
    pub party_bonus: u64,
    /// A partymate's share or party bonus showed in the last five minutes of play.
    pub party_now: bool,
    /// The latest items picked up, with when and where, newest first.
    pub recent: Vec<PickupEntry>,
    /// Items by the map they were picked up on; pickups made while no map was read are left out.
    pub by_map: Vec<MapLoot>,
    /// Of `by_map`, those picked up soon after a kill on the same map.
    pub after_kill: Vec<MapLoot>,
}

/// Seconds of play after a party line that the player still counts as partied.
const PARTY_FOR: f64 = 300.0;

impl LootTally {
    /// The log was seen at active clock `clock`.
    pub fn watching(&mut self, clock: f64) {
        self.watched_from.get_or_insert(clock);
    }

    /// Adds a line that arrived at active clock `clock`, while the clock ran.
    pub fn add(&mut self, pickup: &Pickup, clock: f64) {
        self.add_while(pickup, clock, true);
    }

    /// Notes an item picked up at `at` Unix seconds on `map`: in that map's counts and in the
    /// list of latest pickups.
    /// Mesos and items no item in the data matches are left out.
    pub fn note(&mut self, pickup: &Pickup, at: f64, map: Option<&str>) {
        self.note_with_kill(pickup, at, map, false);
    }

    /// As [`note`](Self::note), and `after_kill` when a kill on the same map came just before.
    pub fn note_with_kill(&mut self, pickup: &Pickup, at: f64, map: Option<&str>, after_kill: bool) {
        let Pickup::Item { id: Some(id), name, count } = pickup else { return };
        let count = u64::from(*count);
        if let Some(map) = map {
            add_map_loot(&mut self.by_map, map, *id, name, count);
            if after_kill {
                add_map_loot(&mut self.after_kill, map, *id, name, count);
            }
        }
        let joins = |e: &PickupEntry| e.id == *id && e.map.as_deref() == map && (0.0..=RECENT_JOIN).contains(&(at - e.at));
        if let Some(entry) = self.recent.iter_mut().find(|e| joins(e)) {
            entry.count += count;
            return;
        }
        self.recent.insert(0, PickupEntry { at, map: map.map(str::to_owned), id: *id, name: name.clone(), count });
        self.recent.truncate(RECENT_KEPT);
    }

    /// Adds a line that arrived at active clock `clock`. Mesos and items picked up while the
    /// clock was paused (`running` false) count in the totals only.
    pub fn add_while(&mut self, pickup: &Pickup, clock: f64, running: bool) {
        if !running {
            match pickup {
                Pickup::Mesos(amount) => self.paused_mesos += amount,
                Pickup::Item { id: Some(id), name, count } => add_item(&mut self.paused_items, *id, name, *count),
                _ => {}
            }
        }
        self.watching(clock);
        self.lines += 1;
        match pickup {
            Pickup::Mesos(amount) => self.mesos += amount,
            Pickup::Item { id: Some(id), name, count } => add_item(&mut self.items, *id, name, *count),
            Pickup::Item { id: None, .. } => self.unnamed += 1,
            Pickup::Exp { amount, party: false } => self.own_exp += amount,
            Pickup::Exp { amount, party: true } => {
                self.party_exp += amount;
                self.party_at = Some(clock);
            }
            Pickup::PartyBonus(amount) => {
                self.party_bonus += amount;
                self.party_at = Some(clock);
            }
            Pickup::Unread => self.unread += 1,
        }
    }

    /// The summary at active clock `clock`, rates shown after `min_seconds` of watching.
    pub fn summary(&self, clock: f64, min_seconds: f64) -> LootSummary {
        let seconds = self.watched_from.map_or(0.0, |from| (clock - from).max(0.0));
        let mut items = self.items.clone();
        sort_items(&mut items);
        let mut rate_items: Vec<LootItem> = items
            .iter()
            .filter_map(|item| {
                let paused = self.paused_items.iter().find(|p| p.id == item.id).map_or(0, |p| p.count);
                let count = item.count.saturating_sub(paused);
                (count > 0).then(|| LootItem { count, ..item.clone() })
            })
            .collect();
        sort_items(&mut rate_items);
        let paused_mesos = self.paused_mesos.min(self.mesos);
        LootSummary {
            watched: self.watched_from.is_some(),
            seconds,
            mesos: self.mesos,
            mesos_per_hour: (seconds >= min_seconds).then(|| (self.mesos - paused_mesos) as f64 * 3600.0 / seconds),
            items,
            paused_mesos,
            rate_items,
            lines: self.lines,
            unread: self.unread,
            unnamed: self.unnamed,
            own_exp: self.own_exp,
            party_exp: self.party_exp,
            party_bonus: self.party_bonus,
            party_now: self.party_at.is_some_and(|at| clock - at <= PARTY_FOR),
            recent: self.recent.clone(),
            by_map: self.by_map.clone(),
            after_kill: self.after_kill.clone(),
        }
    }
}

fn add_map_loot(list: &mut Vec<MapLoot>, map: &str, id: u32, name: &str, count: u64) {
    match list.iter_mut().find(|m| m.id == id && m.map == map) {
        Some(entry) => entry.count += count,
        None => list.push(MapLoot { map: map.to_owned(), id, name: name.to_owned(), count }),
    }
}

fn add_item(items: &mut Vec<LootItem>, id: u32, name: &str, count: u32) {
    match items.iter_mut().find(|i| i.id == id) {
        Some(item) => item.count += u64::from(count),
        None => items.push(LootItem { id, name: name.to_owned(), count: u64::from(count) }),
    }
}

fn sort_items(items: &mut [LootItem]) {
    items.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.cmp(&b.name)));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: u32, name: &str, count: u32) -> Pickup {
        Pickup::Item { id: Some(id), name: name.into(), count }
    }

    #[test]
    fn items_add_up_by_kind_and_mesos_by_amount() {
        let mut tally = LootTally::default();
        tally.add(&Pickup::Mesos(27), 10.0);
        tally.add(&item(4000000, "Snail Shell", 1), 12.0);
        tally.add(&item(4000000, "Snail Shell", 2), 14.0);
        tally.add(&item(2000000, "Red Potion", 1), 15.0);
        tally.add(&Pickup::Mesos(11), 20.0);
        let summary = tally.summary(10.0 + 1800.0, 30.0);
        assert_eq!(summary.mesos, 38);
        assert_eq!(summary.mesos_per_hour, Some(76.0), "over the half hour since the log was first seen");
        let items: Vec<(&str, u64)> = summary.items.iter().map(|i| (i.name.as_str(), i.count)).collect();
        assert_eq!(items, vec![("Snail Shell", 3), ("Red Potion", 1)]);
        assert_eq!(summary.lines, 5);
    }

    #[test]
    fn unread_lines_and_unknown_items_add_nothing() {
        let mut tally = LootTally::default();
        tally.add(&Pickup::Unread, 1.0);
        tally.add(&Pickup::Item { id: None, name: "Lcaf Xyz".into(), count: 1 }, 2.0);
        let summary = tally.summary(100.0, 30.0);
        assert!(summary.items.is_empty());
        assert_eq!((summary.lines, summary.unread, summary.unnamed), (2, 1, 1));
    }

    #[test]
    fn party_lines_mark_party_play_for_a_while() {
        let mut tally = LootTally::default();
        tally.add(&Pickup::Exp { amount: 20, party: false }, 1.0);
        assert!(!tally.summary(2.0, 30.0).party_now);
        tally.add(&Pickup::Exp { amount: 4, party: true }, 3.0);
        tally.add(&Pickup::PartyBonus(2), 3.0);
        let summary = tally.summary(4.0, 30.0);
        assert!(summary.party_now);
        assert_eq!((summary.own_exp, summary.party_exp, summary.party_bonus), (20, 4, 2));
        assert!(!tally.summary(3.0 + PARTY_FOR + 1.0, 30.0).party_now);
    }

    #[test]
    fn nothing_seen_shows_no_rate() {
        let summary = LootTally::default().summary(500.0, 30.0);
        assert!(!summary.watched);
        assert_eq!(summary.mesos_per_hour, None);
    }

    #[test]
    fn pickups_while_paused_count_in_totals_but_not_rates() {
        let mut tally = LootTally::default();
        tally.add(&Pickup::Mesos(100), 0.0);
        tally.add(&item(4000000, "Snail Shell", 2), 10.0);
        // Selling and restocking in town: the clock stands still.
        tally.add_while(&Pickup::Mesos(5000), 20.0, false);
        tally.add_while(&item(4000000, "Snail Shell", 1), 20.0, false);
        tally.add_while(&item(2000000, "Red Potion", 3), 20.0, false);
        let summary = tally.summary(3600.0, 30.0);
        assert_eq!(summary.mesos, 5100);
        assert_eq!(summary.paused_mesos, 5000);
        assert_eq!(summary.mesos_per_hour, Some(100.0));
        let all: Vec<(&str, u64)> = summary.items.iter().map(|i| (i.name.as_str(), i.count)).collect();
        assert_eq!(all, vec![("Red Potion", 3), ("Snail Shell", 3)]);
        let rated: Vec<(&str, u64)> = summary.rate_items.iter().map(|i| (i.name.as_str(), i.count)).collect();
        assert_eq!(rated, vec![("Snail Shell", 2)]);
    }

    #[test]
    fn latest_pickups_join_by_item_map_and_minute() {
        let mut tally = LootTally::default();
        let here = Some("Victoria Road : Henesys Hunting Ground I");
        tally.note(&item(4000000, "Snail Shell", 1), 1000.0, here);
        tally.note(&Pickup::Mesos(20), 1005.0, here);
        tally.note(&item(2000000, "Red Potion", 1), 1010.0, here);
        tally.note(&item(4000000, "Snail Shell", 2), 1050.0, here);
        // A minute after the first: a new entry.
        tally.note(&item(4000000, "Snail Shell", 1), 1070.0, here);
        tally.note(&item(4000000, "Snail Shell", 1), 1075.0, None);
        tally.note(&Pickup::Item { id: None, name: "Lcaf Xyz".into(), count: 1 }, 1080.0, here);
        let summary = tally.summary(0.0, 30.0);
        let by_map: Vec<(&str, u64)> = summary.by_map.iter().map(|m| (m.name.as_str(), m.count)).collect();
        assert_eq!(by_map, vec![("Snail Shell", 4), ("Red Potion", 1)], "the pickup with no map read is left out");
        let recent = summary.recent;
        let got: Vec<(&str, u64, f64, bool)> = recent.iter().map(|e| (e.name.as_str(), e.count, e.at, e.map.is_some())).collect();
        assert_eq!(
            got,
            vec![("Snail Shell", 1, 1075.0, false), ("Snail Shell", 1, 1070.0, true), ("Red Potion", 1, 1010.0, true), ("Snail Shell", 3, 1000.0, true)]
        );
    }

    #[test]
    fn a_tally_saved_before_paused_counts_loads_with_all_in_the_rate() {
        let old = serde_json::json!({ "watched_from": 0.0, "mesos": 50, "items": [{ "id": 1, "name": "A", "count": 2 }], "lines": 3 });
        let tally: LootTally = serde_json::from_value(old).unwrap();
        let summary = tally.summary(3600.0, 30.0);
        assert_eq!(summary.mesos_per_hour, Some(50.0));
        assert_eq!(summary.rate_items.len(), 1);
        assert_eq!(summary.paused_mesos, 0);
    }
}
