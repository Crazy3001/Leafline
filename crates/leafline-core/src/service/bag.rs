//! Sell or keep: an Item Inventory tab as read from the game, each item named by its picture and
//! given what says to keep it. The program checks on a hotkey, and both it and the website once the
//! tab has been open and held still. Pictures come from OSMS through whatever cache the caller keeps.
//!
//! A check tries the items a character near this level most likely carries, plus the items named
//! in this tab lately; "Look further" tries every item of the tab on the slots still unknown, which
//! may download many pictures. With Leafline's picture prints (`mapdata::prints`) it downloads
//! only the [`PRINT_KEEP`] items whose prints come nearest each unknown slot. Each slot picture
//! named is remembered for a while, so a re-check of a tab that barely changed (the cursor moved,
//! a stack was used) names only what changed.

use std::collections::{BTreeSet, HashSet, VecDeque};
use std::sync::Mutex;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};

use super::builds::planned_gear;
use super::host::Host;
use crate::clock::now;
use crate::error::{Error, Result};
use crate::mapdata::bag;
use crate::mapdata::osms::ItemKind;
use crate::mapdata::prints::Prints;
use crate::readers::inventory::{BagSlot, Inventory, SLOT_SIZE, SlotPicture, Tab};
use crate::vision::Rect;

/// An item hovered in a bag tab: this very copy, on its slot (the "inventory-slot" event).
pub const SLOT_EVENT: &str = "inventory-slot";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotTooltip {
    /// The view handed over that the slot is in, when it is one of them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub read_id: Option<u64>,
    /// Where the slot is: the page puts the copy on its view of this tab and scroll, whichever
    /// read it came from, or on the next one there.
    pub tab: Option<Tab>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scroll: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub character: Option<String>,
    pub slot: u32,
    pub item: crate::readers::tooltip::ItemTooltip,
    /// The item the name means in the data: the slot's picture may stand for several.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<u32>,
    /// What the data says of that item, for when the slot's picture was matched to another.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub facts: Option<SlotFacts>,
}

/// What the item data says of a hovered item: enough to stand in for a wrong picture match.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotFacts {
    pub name: String,
    pub price: Option<i64>,
    pub untradable: bool,
    pub quest: bool,
    pub scroll: bool,
}

impl SlotFacts {
    pub fn of(record: &crate::mapdata::osms::ItemRecord) -> Self {
        Self {
            name: record.name.clone(),
            price: record.price,
            untradable: record.untradable,
            quest: record.quest_item,
            scroll: record.kind == ItemKind::Scroll,
        }
    }
}

/// Emitted with each check's result, and with `busy` while one runs.
pub const BAG_EVENT: &str = "bag";

/// Where item pictures come from: the program's picture cache, or the website's downloads.
pub trait Pictures {
    /// Whether the picture at `url` is kept already, so trying it costs nothing.
    fn has(&self, url: &str) -> bool;
    /// The pictures at these addresses, decoded, downloaded first when not kept. One that can't be
    /// had is left out.
    fn load(&self, wanted: Vec<(u32, String)>) -> Vec<(u32, image::RgbaImage)>;
}

/// A tab read from the game, and whose it is.
#[derive(Debug, Clone)]
pub struct BagRead {
    pub inventory: Inventory,
    pub character: Option<String>,
    pub level: Option<u32>,
    /// Read from a video (`inventory::read_video`): items are named by `bag::name_video`.
    pub video: bool,
}

/// What a check found.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BagCheck {
    /// A check is under way; the rest is from the one before.
    pub busy: bool,
    /// Unix seconds.
    pub at: i64,
    pub tab: Option<Tab>,
    pub character: Option<String>,
    pub items: Vec<BagItem>,
    /// Slots holding something no picture matched.
    pub unknown: Vec<u32>,
    /// Raw slot thumbnails for items the browser could not name.
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub unknown_icons: std::collections::BTreeMap<u32, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scroll: Option<u32>,
    /// When the browser captured this view, in Unix milliseconds.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub read_id: Option<u64>,
    /// Every item of the tab was tried.
    pub wide: bool,
    /// Pictures "Look further" would still download.
    pub more: usize,
    pub problem: Option<String>,
}

impl BagCheck {
    pub fn failed(problem: String) -> Self {
        Self { at: now(), problem: Some(problem), ..Self::default() }
    }
}

/// One slot's item.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BagItem {
    pub slot: u32,
    pub count: u32,
    /// How many wasn't read: `count` is then at least one, not the number held.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub count_unsure: bool,
    /// Every item drawn the same, best first. More than one when the picture can't tell them apart.
    pub ids: Vec<u32>,
    pub name: String,
    /// What an NPC pays for one, from the item data, when the items drawn alike agree. What the
    /// data's price means in Classic isn't confirmed.
    pub price: Option<i64>,
    /// The lowest and highest when they don't agree.
    pub price_range: Option<(i64, i64)>,
    /// Can't be traded or dropped: an NPC may still buy it.
    pub untradable: bool,
    /// What says to keep it, from the data and the build.
    pub keep: Vec<Keep>,
    /// Quests that ask for it, for the window to check against the ones being done.
    pub wanted_by: Vec<QuestAsk>,
    /// Each item drawn the same, when there are several: a hovered copy names which it is.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub alike: Vec<Alike>,
}

/// One of the items a slot's picture may be, with what an NPC pays for one.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Alike {
    pub id: u32,
    pub name: String,
    pub price: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestAsk {
    pub id: u32,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Keep {
    /// A crafting recipe uses it.
    Recipe,
    /// Gear the build will wear.
    Plan,
    /// The data marks it a quest item.
    Quest,
    /// A scroll: worth more to players than to an NPC, as a rule.
    Scroll,
}

/// A slot picture named lately: what it was named, or `None` when even every item of the tab
/// (`wide`) matched nothing.
struct Remembered {
    tab: Tab,
    video: bool,
    picture: SlotPicture,
    ids: Option<Vec<u32>>,
}

static REMEMBERED: Mutex<VecDeque<Remembered>> = Mutex::new(VecDeque::new());
/// Slot pictures remembered: a few tabs' worth at a few scroll positions.
const REMEMBERED_KEPT: usize = 400;

/// What a slot picture was named lately: `Some(None)` when every item of the tab was tried on it.
fn recall(tab: Tab, video: bool, picture: &SlotPicture) -> Option<Option<Vec<u32>>> {
    let kept = REMEMBERED.lock().ok()?;
    kept.iter().find(|r| r.tab == tab && r.video == video && r.picture.alike(picture)).map(|r| r.ids.clone())
}

fn remember(tab: Tab, video: bool, picture: &SlotPicture, ids: Option<Vec<u32>>) {
    let Ok(mut kept) = REMEMBERED.lock() else { return };
    kept.retain(|r| !(r.tab == tab && r.video == video && r.picture.alike(picture)));
    kept.push_front(Remembered { tab, video, picture: picture.clone(), ids });
    kept.truncate(REMEMBERED_KEPT);
}

/// Items whose prints come nearest an unknown slot that "Look further" tries on it. On saved frames
/// (2026-12-04, plain and through a browser's video) the item the full comparison named was the
/// nearest print every time.
pub const PRINT_KEEP: usize = 20;

/// The items of `every` "Look further" tries on `slot`: those whose prints come nearest, and any
/// without a print. `None` without prints: then every item is tried.
fn by_print(prints: &Prints, every: &[u32], slot: &SlotPicture) -> Option<HashSet<u32>> {
    if prints.is_empty() {
        return None;
    }
    let printed: Vec<(u32, &[u8])> = every.iter().filter_map(|id| Some((*id, prints.get(id)?.as_slice()))).collect();
    let mut ids: HashSet<u32> = bag::nearest(slot, &printed, PRINT_KEEP).into_iter().collect();
    ids.extend(every.iter().filter(|id| !prints.contains_key(id)));
    Some(ids)
}

/// The items named in `tab` lately.
fn remembered_ids(tab: Tab) -> BTreeSet<u32> {
    REMEMBERED.lock().map(|kept| kept.iter().filter(|r| r.tab == tab).flat_map(|r| r.ids.iter().flatten().copied()).collect()).unwrap_or_default()
}

/// The pictures a check of `read` tries, by item: what a character of its level likely carries
/// and what was named in the tab lately, or every item of the tab with `wide`: with prints, only
/// the items nearest each slot not yet named.
/// The website fetches them all at once before the check, which then finds them in the browser's
/// cache.
pub fn wanted(h: &dyn Host, _pictures: &dyn Pictures, read: &BagRead, wide: bool) -> Result<Vec<(u32, String)>> {
    let (tab, _, catalog) = ready(h, read)?;
    let data = h.map();
    let index = data.pictures();
    let url = |id: u32| index.resolve(&format!("/item/{id}")).map(str::to_string);
    let every = bag::every(&catalog, tab);
    let prints = data.prints();
    let mut ids: BTreeSet<u32> = if wide && !prints.is_empty() {
        read.inventory
            .slots
            .iter()
            .filter(|slot| recall(tab, read.video, &slot.picture).is_none())
            .flat_map(|slot| by_print(&prints, &every, &slot.picture).unwrap_or_default())
            .collect()
    } else if wide {
        every.iter().copied().collect()
    } else {
        let Some(atlas) = data.atlas() else { return Ok(Vec::new()) };
        let planned = read.level.map_or_else(HashSet::new, |level| planned_gear(h, read.character.as_deref(), level));
        let extra: Vec<u32> = planned.iter().copied().collect();
        let dropped = data.dropped_pairs().unwrap_or_default();
        bag::likely(&atlas, &catalog, &dropped, read.level, tab, &extra).into_iter().collect()
    };
    if !wide {
        ids.extend(remembered_ids(tab));
    }
    Ok(ids.into_iter().filter_map(|id| Some((id, url(id)?))).collect())
}

/// The tab, the atlas and the item data a check needs, or why it can't be made.
fn ready(h: &dyn Host, read: &BagRead) -> Result<(Tab, std::sync::Arc<crate::mapdata::Atlas>, std::sync::Arc<crate::build::catalog::Catalog>)> {
    if !h.settings().show_pictures {
        return Err(Error::Invalid(
            "Sell or keep names items by their pictures. Turn on Show game pictures in Settings → Data.".into(),
        ));
    }
    let Some(tab) = read.inventory.tab else {
        return Err(Error::Invalid("Leafline couldn't tell which tab is open.".into()));
    };
    if bag::kinds(tab).is_empty() {
        return Err(Error::Invalid("Cash and Deco items aren't in the item data. Open Equip, Use, Set-up or Etc.".into()));
    }
    let data = h.map();
    let (Some(atlas), Some(catalog)) = (data.atlas(), data.catalog()) else {
        return Err(Error::Invalid("Download the map data first: items are named from it.".into()));
    };
    Ok((tab, atlas, catalog))
}

/// Names the items of the tab in `read` by their pictures. `wide` tries every item of the tab.
pub fn name_items(h: &dyn Host, pictures: &dyn Pictures, read: &BagRead, wide: bool) -> Result<BagCheck> {
    let (tab, atlas, catalog) = ready(h, read)?;
    let index = h.map().pictures();
    let url = |id: u32| index.resolve(&format!("/item/{id}")).map(str::to_string);
    let planned = read.level.map_or_else(HashSet::new, |level| planned_gear(h, read.character.as_deref(), level));
    let every = bag::every(&catalog, tab);
    let wanted = wanted(h, pictures, read, wide)?;
    let prints = h.map().prints();
    // A slot named lately keeps its name; one every item was tried on stays unknown.
    let recalled: Vec<Option<Option<Vec<u32>>>> = read.inventory.slots.iter().map(|slot| recall(tab, read.video, &slot.picture)).collect();
    let images = if recalled.iter().any(Option::is_none) { pictures.load(wanted.clone()) } else { Vec::new() };
    let candidates: Vec<(u32, &image::RgbaImage)> = images.iter().map(|(id, image)| (*id, image)).collect();
    let tried_wide = |recalled: &Option<Option<Vec<u32>>>| matches!(recalled, Some(None));
    let tried: HashSet<u32> = wanted.iter().map(|(id, _)| *id).collect();
    let more = if wide { 0 } else { every.iter().filter(|&&id| !tried.contains(&id) && url(id).is_some()).count() };

    let facts = bag::KeepFacts::new(&atlas, &catalog, planned);
    let mut check = BagCheck { at: now(), tab: Some(tab), character: read.character.clone(), wide, more, ..BagCheck::default() };
    let mut left_to_try = false;
    for (slot, recalled) in read.inventory.slots.iter().zip(&recalled) {
        // Named even when how many isn't read: the count then shows as unknown.
        let ids = match recalled {
            Some(ids) => ids.clone(),
            None => {
                let near: Vec<(u32, &image::RgbaImage)>;
                let candidates = match by_print(&prints, &every, &slot.picture).filter(|_| wide) {
                    Some(ids) => {
                        near = candidates.iter().filter(|(id, _)| ids.contains(id)).copied().collect();
                        &near
                    }
                    None => &candidates,
                };
                let named = if read.video {
                    bag::name_video(&slot.picture, candidates)
                } else {
                    bag::name(&slot.picture, candidates)
                };
                let ids = named.map(|named| named.ids);
                if ids.is_some() || wide {
                    remember(tab, read.video, &slot.picture, ids.clone());
                }
                ids
            }
        };
        let Some(ids) = ids else {
            check.unknown.push(slot.index);
            left_to_try |= !tried_wide(recalled);
            continue;
        };
        let named = bag::Named { ids, score: 0.0 };
        let records: Vec<_> = named.ids.iter().filter_map(|&id| catalog.item(id)).collect();
        let Some(first) = records.first() else { continue };
        let prices: Vec<i64> = records.iter().filter_map(|r| r.price).collect();
        let (low, high) = (prices.iter().min().copied(), prices.iter().max().copied());
        let any = |test: &dyn Fn(u32) -> bool| named.ids.iter().any(|&id| test(id));
        let mut keep = Vec::new();
        if any(&|id| facts.in_recipes.contains(&id)) {
            keep.push(Keep::Recipe);
        }
        if any(&|id| facts.planned.contains(&id)) {
            keep.push(Keep::Plan);
        }
        if records.iter().any(|r| r.quest_item) {
            keep.push(Keep::Quest);
        }
        if records.iter().all(|r| r.kind == ItemKind::Scroll) {
            keep.push(Keep::Scroll);
        }
        check.items.push(BagItem {
            slot: slot.index,
            count: slot.count.unwrap_or(1),
            count_unsure: slot.count_unsure,
            ids: named.ids.clone(),
            name: if records.len() > 1 && records.iter().all(|r| r.kind == ItemKind::Scroll) {
                // Scrolls for different gear are drawn alike: only the hovered copy can say which.
                let chances: BTreeSet<_> = records.iter().map(|r| crate::build::catalog::scroll_chance(r)).collect();
                match chances.into_iter().collect::<Vec<_>>().as_slice() {
                    [Some(chance)] => format!("Unknown {chance} Scroll"),
                    _ => "Unknown Scroll".into(),
                }
            } else {
                first.name.clone()
            },
            price: (low == high).then_some(low).flatten(),
            price_range: low.zip(high).filter(|(l, h)| l != h),
            untradable: records.iter().all(|r| r.untradable),
            keep,
            wanted_by: named
                .ids
                .iter()
                .flat_map(|id| facts.wanted_by.get(id).into_iter().flatten())
                .map(|(id, name)| QuestAsk { id: *id, name: name.clone() })
                .collect(),
            alike: if records.len() > 1 {
                records.iter().map(|r| Alike { id: r.id, name: r.name.clone(), price: r.price }).collect()
            } else {
                Vec::new()
            },
        });
    }
    // Every item was tried on each slot still unknown: looking further would find nothing more.
    if !left_to_try {
        check.more = 0;
    } else if !wide && !prints.is_empty() {
        // With prints, looking further downloads only the items nearest each unknown slot.
        let near: HashSet<u32> = read
            .inventory
            .slots
            .iter()
            .zip(&recalled)
            .filter(|(slot, recalled)| check.unknown.contains(&slot.index) && !tried_wide(recalled))
            .flat_map(|(slot, _)| by_print(&prints, &every, &slot.picture).unwrap_or_default())
            .collect();
        check.more = near.iter().filter(|&&id| !tried.contains(&id) && url(id).is_some()).count();
    }
    Ok(check)
}

/// A tab as the website's live reading hands it from its worker to the one that keeps the
/// records: each slot's picture as base64, the pixels' colours and then which the count hides.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeenBag {
    pub tab: Option<Tab>,
    pub slots: Vec<SeenSlot>,
    pub character: Option<String>,
    pub level: Option<u32>,
    #[serde(default)]
    pub scroll: Option<u32>,
    #[serde(default)]
    pub read_id: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeenSlot {
    pub index: u32,
    pub count: Option<u32>,
    #[serde(default)]
    pub count_unsure: bool,
    pub picture: String,
}

impl SeenBag {
    pub fn new(inventory: &Inventory, character: Option<String>, level: Option<u32>) -> Self {
        let slots = inventory
            .slots
            .iter()
            .map(|slot| {
                let mut bytes: Vec<u8> = slot.picture.pixels.iter().flatten().copied().collect();
                bytes.extend(slot.picture.hidden.iter().map(|&h| u8::from(h)));
                SeenSlot { index: slot.index, count: slot.count, count_unsure: slot.count_unsure, picture: STANDARD.encode(bytes) }
            })
            .collect();
        Self { tab: inventory.tab, slots, character, level, scroll: inventory.scroll, read_id: None }
    }

    /// The tab back as read; `None` when a picture isn't one.
    pub fn read(&self) -> Option<BagRead> {
        let cells = (SLOT_SIZE * SLOT_SIZE) as usize;
        let slots = self
            .slots
            .iter()
            .map(|slot| {
                let bytes = STANDARD.decode(&slot.picture).ok()?;
                if bytes.len() != cells * 4 {
                    return None;
                }
                let (colours, hidden) = bytes.split_at(cells * 3);
                let picture = SlotPicture {
                    pixels: colours.chunks(3).map(|c| [c[0], c[1], c[2]]).collect(),
                    hidden: hidden.iter().map(|&h| h != 0).collect(),
                };
                Some(BagSlot { index: slot.index, count: slot.count, count_unsure: slot.count_unsure, picture })
            })
            .collect::<Option<Vec<_>>>()?;
        let inventory = Inventory { tab: self.tab, slots, window: Rect::new(0.0, 0.0, 0.0, 0.0), scroll: self.scroll };
        Some(BagRead { inventory, character: self.character.clone(), level: self.level, video: true })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_seen_tab_comes_back_as_read() {
        let cells = (SLOT_SIZE * SLOT_SIZE) as usize;
        let picture = SlotPicture {
            pixels: (0..cells).map(|i| [i as u8, (i / 3) as u8, 7]).collect(),
            hidden: (0..cells).map(|i| i % 5 == 0).collect(),
        };
        let inventory = Inventory {
            tab: Some(Tab::Etc),
            slots: vec![BagSlot { index: 4, count: Some(12), count_unsure: false, picture }],
            scroll: Some(8),
            window: Rect::new(1.0, 2.0, 3.0, 4.0),
        };
        let seen = SeenBag::new(&inventory, Some("Someone".into()), Some(31));
        let json = serde_json::to_string(&seen).unwrap();
        let back: SeenBag = serde_json::from_str(&json).unwrap();
        let read = back.read().expect("read back");
        assert_eq!((read.inventory.tab, read.level), (Some(Tab::Etc), Some(31)));
        assert_eq!(read.inventory.slots, inventory.slots);
    }
}
