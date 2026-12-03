//! What the character wears, from the game's Equipment window: each filled slot named by its
//! picture, and the build kept in step with it. A slot that shows another item than the build
//! has there puts it on in that piece's place, an empty slot takes the piece off, and a slot
//! whose picture several items share, or none matches, is left as the build has it until the
//! player hovers it and its tooltip says. The same item already worn keeps what a tooltip read
//! of it (its scrolls and rolled stats). Pictures come from OSMS through whatever cache the
//! caller keeps; nothing read leaves the PC.

use std::collections::BTreeSet;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};

use super::bag::Pictures;
use super::builds::changed;
use super::host::Host;
use super::records::now;
use crate::build::catalog::Catalog;
use crate::build::plan::{Build, Piece, PieceStat};
use crate::error::{Error, Result};
use crate::mapdata::worn;
use crate::readers::equipment::{EquipWindow, SIZE, WornPicture, WornSlot};
use crate::readers::tooltip::ItemTooltip;

/// Raised with a [`WornCheck`] when the Equipment window was checked.
pub const WORN_EVENT: &str = "worn";

/// What the Equip tab showed, and whose it is.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeenWorn {
    pub slots: Vec<SeenWornSlot>,
    pub character: Option<String>,
    pub level: Option<u32>,
    #[serde(default)]
    pub read_id: Option<u64>,
}

/// One slot as seen: its picture as base64 (the colours, row by row), or none when empty.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeenWornSlot {
    pub slot: WornSlot,
    pub picture: Option<String>,
}

impl SeenWorn {
    pub fn new(window: &EquipWindow, character: Option<String>, level: Option<u32>) -> Self {
        let slots = window
            .slots
            .iter()
            .map(|seen| SeenWornSlot {
                slot: seen.slot,
                picture: (!seen.empty()).then(|| STANDARD.encode(seen.picture.pixels.iter().flatten().copied().collect::<Vec<u8>>())),
            })
            .collect();
        Self { slots, character, level, read_id: None }
    }

    /// Each slot's picture back, `None` for an empty one; `None` in all when a picture isn't one.
    fn pictures(&self) -> Option<Vec<(WornSlot, Option<WornPicture>)>> {
        self.slots
            .iter()
            .map(|s| {
                let Some(text) = &s.picture else { return Some((s.slot, None)) };
                let bytes = STANDARD.decode(text).ok()?;
                (bytes.len() == (SIZE * SIZE * 3) as usize)
                    .then(|| (s.slot, Some(WornPicture { pixels: bytes.chunks(3).map(|c| [c[0], c[1], c[2]]).collect() })))
            })
            .collect()
    }
}

/// What a check found.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WornCheck {
    /// Unix seconds.
    pub at: i64,
    pub character: Option<String>,
    pub slots: Vec<WornSlotCheck>,
    /// The build was changed to match.
    pub changed: bool,
    /// Why the build couldn't be kept in step, or nothing could be named.
    pub problem: Option<String>,
}

/// One slot as checked.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WornSlotCheck {
    pub slot: WornSlot,
    pub state: WornState,
    /// What the slot shows, as a PNG in base64 with its ground see-through, for one no picture
    /// named. It stays on this PC.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    /// This copy as its tooltip showed it when hovered in the window: its own stats and upgrades.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read: Option<Piece>,
}

impl WornSlotCheck {
    /// Whether `piece` is the item this slot was named as.
    fn holds(&self, piece: &Piece) -> bool {
        matches!(&self.state, WornState::Named { ids, .. } if piece.item.is_some_and(|item| ids.contains(&item)))
    }
}

/// Carries over from the check before what this one can't tell. A slot no picture matched stays
/// as it was, empty or named, since that is most often the game's cursor lying over it (a real
/// change shows when the item is hovered, or the window is read clear). Each hovered copy stays
/// while its slot holds that item.
pub fn keep_reads(previous: &WornCheck, next: &mut WornCheck) {
    if previous.character != next.character {
        return;
    }
    for slot in &mut next.slots {
        let Some(before) = previous.slots.iter().find(|p| p.slot == slot.slot) else { continue };
        if slot.state == WornState::Unknown {
            slot.state = before.state.clone();
            slot.icon = None;
        }
        if let Some(read) = before.read.as_ref().filter(|read| slot.holds(read)) {
            slot.read = Some(read.clone());
        }
    }
}

/// Puts a copy hovered in `slot` on the check; whether it changed. The tooltip says what is
/// there, so it fills a slot the pictures didn't name, or named as something else.
pub fn add_read(check: &mut WornCheck, slot: WornSlot, piece: &Piece) -> bool {
    let Some(seen) = check.slots.iter_mut().find(|s| s.slot == slot) else { return false };
    if seen.read.as_ref() == Some(piece) {
        return false;
    }
    if !seen.holds(piece) {
        let Some(item) = piece.item else { return false };
        seen.state = WornState::Named { ids: vec![item], name: piece.name.clone() };
        seen.icon = None;
    }
    seen.read = Some(piece.clone());
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum WornState {
    Empty,
    /// Named: the items drawn this way, the first the one shown.
    Named { ids: Vec<u32>, name: String },
    /// Something is worn that no picture matched (or none was downloaded).
    Unknown,
}

fn ready(h: &dyn Host) -> Result<std::sync::Arc<Catalog>> {
    if !h.settings().show_pictures {
        return Err(Error::Invalid("Worn gear is named by its pictures. Turn on Show game pictures in Settings → Data.".into()));
    }
    h.map().catalog().ok_or_else(|| Error::Invalid("Download the map data first: worn gear is named from it.".into()))
}

/// The items worn in the build for `character` now, by id.
fn worn_items(h: &dyn Host, character: Option<&str>) -> Vec<u32> {
    h.records()
        .with(|db| db.active_build(character))
        .ok()
        .flatten()
        .map(|b| b.start.pieces.iter().filter_map(|p| p.item).collect())
        .unwrap_or_default()
}

/// The pictures a check of `seen` tries, by item: every item of each filled slot's kinds up to
/// the character's level, and whatever the build wears now. The website fetches them all before
/// the check, which then finds them in the browser's cache.
pub fn wanted(h: &dyn Host, seen: &SeenWorn) -> Result<Vec<(u32, String)>> {
    let catalog = ready(h)?;
    let index = h.map().pictures();
    let extra = worn_items(h, seen.character.as_deref());
    let ids: BTreeSet<u32> = seen
        .slots
        .iter()
        .filter(|s| s.picture.is_some())
        .flat_map(|s| worn::candidates(&catalog, s.slot, seen.level, &extra))
        .collect();
    Ok(ids.into_iter().filter_map(|id| Some((id, index.resolve(&format!("/item/{id}"))?.to_string()))).collect())
}

/// Names each filled slot of `seen` and keeps the build for its character in step.
pub fn check(h: &dyn Host, pictures: &dyn Pictures, seen: &SeenWorn) -> Result<WornCheck> {
    let catalog = ready(h)?;
    let Some(slots) = seen.pictures() else {
        return Err(Error::Invalid("The Equipment window's pictures didn't come through.".into()));
    };
    let images = pictures.load(wanted(h, seen)?);
    let extra = worn_items(h, seen.character.as_deref());
    let mut check = WornCheck { at: now(), character: seen.character.clone(), ..WornCheck::default() };
    for (slot, picture) in slots {
        let mut icon = None;
        let state = match picture {
            None => WornState::Empty,
            Some(picture) => {
                let allowed: BTreeSet<u32> = worn::candidates(&catalog, slot, seen.level, &extra).into_iter().collect();
                let candidates: Vec<(u32, &image::RgbaImage)> = images
                    .iter()
                    .filter(|(id, _)| allowed.contains(id) && catalog.item(*id).is_some_and(|i| slot.data_slots().contains(&i.slot.as_str())))
                    .map(|(id, image)| (*id, image))
                    .collect();
                match worn::name(&picture, &candidates) {
                    Some(named) => {
                        let name = catalog.item(named.ids[0]).map(|i| i.name.clone()).unwrap_or_default();
                        WornState::Named { ids: named.ids, name }
                    }
                    None => {
                        icon = png(&picture);
                        WornState::Unknown
                    }
                }
            }
        };
        check.slots.push(WornSlotCheck { slot, state, icon, read: None });
    }
    match keep_in_step(h, &catalog, seen.character.as_deref(), &check.slots) {
        Ok(changed) => check.changed = changed,
        Err(e) => check.problem = Some(e.to_string()),
    }
    Ok(check)
}

/// A slot's picture as a PNG in base64, its ground and name see-through.
fn png(picture: &WornPicture) -> Option<String> {
    use image::ImageEncoder;
    let rgba: Vec<u8> = (0..SIZE * SIZE)
        .flat_map(|i| {
            let (x, y) = (i % SIZE, i / SIZE);
            let [r, g, b] = picture.get(x, y);
            [r, g, b, if picture.background(x, y) { 0 } else { 255 }]
        })
        .collect();
    let mut bytes = Vec::new();
    image::codecs::png::PngEncoder::new(&mut bytes).write_image(&rgba, SIZE, SIZE, image::ExtendedColorType::Rgba8).ok()?;
    Some(STANDARD.encode(bytes))
}

/// The build that what `character` wears goes in: theirs, or one tied to nobody. With the
/// character unread, only one tied to nobody, so a read never lands in somebody's build.
fn gear_build(h: &dyn Host, character: Option<&str>) -> Result<Option<Build>> {
    let build = h.records().with(|db| db.active_build(character))?;
    Ok(build.filter(|b| character.is_some() || b.character.is_none()))
}

/// Keeps a check as its character's last one, so it is still there on a later visit.
pub fn keep(h: &dyn Host, check: &WornCheck) -> Result<()> {
    let Some(name) = check.character.as_deref() else { return Ok(()) };
    let text = serde_json::to_string(check).map_err(|err| Error::Invalid(err.to_string()))?;
    h.records().with(|db| db.save_worn(name, &text, check.at))
}

/// The last check kept for `character`, or with none named, the newest of anybody's.
pub fn last(h: &dyn Host, character: Option<&str>) -> Result<Option<WornCheck>> {
    let text = h.records().with(|db| db.known_worn(character))?;
    Ok(text.and_then(|t| serde_json::from_str(&t).ok()))
}

/// Puts the build for `character` in step with the slots checked; whether it changed.
fn keep_in_step(h: &dyn Host, catalog: &Catalog, character: Option<&str>, slots: &[WornSlotCheck]) -> Result<bool> {
    let Some(mut build) = gear_build(h, character)? else {
        let whose = character.map(|name| format!(" for {name}")).unwrap_or_default();
        return Err(Error::Invalid(format!("Plan a build{whose} and Leafline keeps what you wear in it.")));
    };
    let pieces = &mut build.start.pieces;
    let before = pieces.clone();
    for checked in slots {
        let kinds = checked.slot.data_slots();
        let here = |p: &Piece| kinds.contains(&p.slot(catalog).as_str());
        match &checked.state {
            WornState::Empty => {
                pieces.retain(|p| !here(p));
            }
            WornState::Named { ids, .. } => {
                let worn = |p: &Piece| {
                    here(p) && ids.iter().any(|&id| catalog.item(id).is_some_and(|item| p.is_copy_of(item, catalog)))
                };
                if pieces.iter().any(worn) {
                    // Already worn, maybe read from its tooltip: kept as it is.
                    continue;
                }
                // Several items drawn alike: wait for a tooltip to say which.
                let [id] = ids.as_slice() else { continue };
                let Some(item) = catalog.item(*id) else { continue };
                let piece = Piece::of_item(item);
                let slot = piece.slot(catalog);
                pieces.retain(|p| !Piece::clashes(&p.slot(catalog), &slot));
                let next = pieces.iter().map(|p| p.id).max().unwrap_or(0) + 1;
                pieces.push(Piece { id: next, ..piece });
            }
            WornState::Unknown => {}
        }
    }
    if *pieces == before {
        return Ok(false);
    }
    build.character = build.character.or_else(|| character.map(str::to_string));
    h.records().with(|db| db.save_build(&build, now()))?;
    changed(h)?;
    Ok(true)
}

/// Tooltip stat names that the item data spells another way.
const DATA_LABELS: [(&str, &str); 2] = [("Weapon Attack", "Attack"), ("Magic Attack", "Magic")];

/// The piece a worn item's tooltip shows: this very copy, its stats and scrolls as read, with
/// what can't differ between copies (name, type, level) from the data, and any stat the read
/// missed from the data too. `None` unless the name is an item of that slot.
pub fn piece_of(catalog: &Catalog, slot: WornSlot, read: &ItemTooltip, level: Option<u32>) -> Option<Piece> {
    if read.plain {
        return None;
    }
    let item = catalog.item_like(&read.name, level).filter(|item| slot.data_slots().contains(&item.slot.as_str()))?;
    let base = Piece::of_item(item);
    let data_label = |label: &str| DATA_LABELS.iter().find(|(t, _)| *t == label).map_or(label, |(_, d)| d).to_string();
    let mut stats: Vec<PieceStat> = read.stats.iter().map(|s| PieceStat { label: s.label.clone(), value: s.value }).collect();
    for stat in base.stats {
        let label = data_label(&stat.label);
        if !read.stats.iter().any(|s| data_label(&s.label) == label) {
            stats.push(stat);
        }
    }
    Some(Piece {
        stats,
        upgrades: read.upgrades,
        slots_left: read.remaining_enhancements.or(base.slots_left),
        item_type: read.item_type.clone().or(base.item_type),
        ..base
    })
}

/// Wears a piece read from a hovered Equipment window slot in the build for `character`, in that
/// slot's place; whether the build changed. Nothing when no build is planned.
pub fn wear_read(h: &dyn Host, slot: WornSlot, piece: Piece, character: Option<&str>) -> Result<bool> {
    let catalog = ready(h)?;
    if !slot.data_slots().contains(&piece.slot(&catalog).as_str()) {
        return Ok(false);
    }
    let Some(mut build) = gear_build(h, character)? else { return Ok(false) };
    let pieces = &mut build.start.pieces;
    if pieces.iter().any(|p| Piece { id: 0, ..p.clone() } == piece) {
        return Ok(false);
    }
    let kind = piece.slot(&catalog);
    pieces.retain(|p| !Piece::clashes(&p.slot(&catalog), &kind));
    let next = pieces.iter().map(|p| p.id).max().unwrap_or(0) + 1;
    pieces.push(Piece { id: next, ..piece });
    build.character = build.character.or_else(|| character.map(str::to_string));
    h.records().with(|db| db.save_build(&build, now()))?;
    changed(h)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_seen_window_comes_back_as_read() {
        let picture = WornPicture { pixels: (0..SIZE * SIZE).map(|i| [i as u8, (i / 3) as u8, 7]).collect() };
        let seen = SeenWorn {
            slots: vec![
                SeenWornSlot { slot: WornSlot::Top, picture: Some(STANDARD.encode(picture.pixels.iter().flatten().copied().collect::<Vec<u8>>())) },
                SeenWornSlot { slot: WornSlot::Hat, picture: None },
            ],
            character: Some("Someone".into()),
            level: Some(12),
            read_id: None,
        };
        let back: SeenWorn = serde_json::from_str(&serde_json::to_string(&seen).unwrap()).unwrap();
        assert_eq!(back.pictures().unwrap(), vec![(WornSlot::Top, Some(picture)), (WornSlot::Hat, None)]);
    }

    fn club(attack: i32) -> Piece {
        Piece {
            id: 0,
            item: Some(1_322_005),
            name: "Wooden Club".into(),
            item_type: Some("One-handed Blunt Weapon".into()),
            level: None,
            stats: vec![crate::build::plan::PieceStat { label: "Weapon Attack".into(), value: attack }],
            upgrades: None,
            slots_left: Some(7),
            slots: Some(7),
        }
    }

    fn named(slot: WornSlot, id: u32) -> WornSlotCheck {
        WornSlotCheck { slot, state: WornState::Named { ids: vec![id], name: String::new() }, icon: None, read: None }
    }

    #[test]
    fn a_hovered_copy_stays_while_the_slot_holds_it() {
        let mut check = WornCheck { slots: vec![named(WornSlot::Weapon, 1_322_005)], ..WornCheck::default() };
        assert!(add_read(&mut check, WornSlot::Weapon, &club(21)));
        assert!(!add_read(&mut check, WornSlot::Weapon, &club(21)));
        // Not what the slot holds: a stale hover is left out.
        assert!(!add_read(&mut check, WornSlot::Top, &club(21)));
        let mut next = WornCheck { slots: vec![named(WornSlot::Weapon, 1_322_005)], ..WornCheck::default() };
        keep_reads(&check, &mut next);
        assert_eq!(next.slots[0].read, Some(club(21)));
        // Another weapon worn: the old copy goes.
        let mut swapped = WornCheck { slots: vec![named(WornSlot::Weapon, 1_302_000)], ..WornCheck::default() };
        keep_reads(&check, &mut swapped);
        assert_eq!(swapped.slots[0].read, None);
    }

    #[test]
    fn a_covered_slot_keeps_its_item_and_a_hover_names_one() {
        let unknown = || WornCheck {
            slots: vec![WornSlotCheck { slot: WornSlot::Weapon, state: WornState::Unknown, icon: Some("cursor".into()), read: None }],
            ..WornCheck::default()
        };
        let before = WornCheck { slots: vec![named(WornSlot::Weapon, 1_322_005)], ..WornCheck::default() };
        let mut covered = unknown();
        keep_reads(&before, &mut covered);
        assert_eq!(covered.slots, before.slots);
        // Nothing before to go by: the tooltip names it.
        let mut first = unknown();
        assert!(add_read(&mut first, WornSlot::Weapon, &club(21)));
        assert!(first.slots[0].holds(&club(21)));
        assert_eq!(first.slots[0].icon, None);
        let mut empty = WornCheck {
            slots: vec![WornSlotCheck { slot: WornSlot::Weapon, state: WornState::Empty, icon: None, read: None }],
            ..WornCheck::default()
        };
        // A pointer over an empty slot leaves it empty.
        let mut over = unknown();
        keep_reads(&empty, &mut over);
        assert_eq!((&over.slots[0].state, &over.slots[0].icon), (&WornState::Empty, &None));
        assert!(add_read(&mut empty, WornSlot::Weapon, &club(21)));
    }
}
