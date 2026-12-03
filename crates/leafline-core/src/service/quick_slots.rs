//! Names the potions on the quick slots by their pictures, so what was drunk is counted and priced
//! with no setup: each slot's picture against the item pictures of the potions NPC shops sell
//! (downloaded at runtime, kept on this PC), and the cheapest shop's price as the potion's own
//! until the player sets another. An item that no picture fits clearly is left for the player to
//! name.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::Mutex;

use super::bag::Pictures;
use super::host::Host;
use super::records::POTIONS_EVENT;
use crate::error::Result;
use crate::readers::quickslot::{self, SlotPicture};
use crate::session::QuickSlotUse;

/// Potions and food: items that heal or cure (`200xxxx`–`202xxxx`), not scrolls or stars.
pub fn is_potion(id: u32) -> bool {
    matches!(id / 10_000, 200..=202)
}

/// The pictures naming tries, by item: every potion some NPC shop sells. The website fetches them
/// all at once first, which the naming then finds in the browser's cache.
pub fn wanted(h: &dyn Host) -> Vec<(u32, String)> {
    if !h.settings().show_pictures {
        return Vec::new();
    }
    let data = h.map();
    let (Some(atlas), Some(catalog)) = (data.atlas(), data.catalog()) else { return Vec::new() };
    let index = data.pictures();
    atlas
        .sold_ids()
        .into_iter()
        .filter(|&id| is_potion(id) && catalog.item(id).is_some())
        .filter_map(|id| Some((id, index.resolve(&format!("/item/{id}"))?.to_string())))
        .collect()
}

/// Pictures already named, by a hash of the picture: the same picture comes back with every
/// summary until the count on it changes.
static NAMED: Mutex<Option<HashMap<u64, Option<Vec<u32>>>>> = Mutex::new(None);
/// Kept named pictures past this are forgotten together (a session sees a few dozen).
const NAMED_KEPT: usize = 512;

fn key(picture: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    picture.hash(&mut hasher);
    hasher.finish()
}

/// Names each use that carries a picture: its items (alike ones together), the name of the first,
/// and the least a shop asks for any of them. The picture is dropped either way, being of no use
/// past this. Pictures off or no item data leaves them unnamed.
pub fn name_uses(h: &dyn Host, pictures: &dyn Pictures, uses: &mut [QuickSlotUse]) {
    let data = h.map();
    let (Some(atlas), Some(catalog)) = (data.atlas(), data.catalog()) else {
        uses.iter_mut().for_each(|u| u.picture.clear());
        return;
    };
    let mut named = NAMED.lock().unwrap_or_else(|e| e.into_inner());
    let named = named.get_or_insert_with(HashMap::new);
    let fresh: Vec<usize> = (0..uses.len()).filter(|&i| !uses[i].picture.is_empty() && !named.contains_key(&key(&uses[i].picture))).collect();
    let images = if fresh.is_empty() { Vec::new() } else { pictures.load(wanted(h)) };
    let candidates: Vec<(u32, &image::RgbaImage)> = images.iter().map(|(id, image)| (*id, image)).collect();
    if named.len() > NAMED_KEPT {
        named.clear();
    }
    for (i, use_) in uses.iter_mut().enumerate() {
        let picture = std::mem::take(&mut use_.picture);
        if picture.is_empty() {
            continue;
        }
        let ids = if fresh.contains(&i) && !candidates.is_empty() {
            let ids = SlotPicture::decode(&picture).and_then(|p| quickslot::name_picture(&p, &candidates));
            named.insert(key(&picture), ids.clone());
            ids
        } else {
            named.get(&key(&picture)).cloned().flatten()
        };
        let Some(mut ids) = ids else { continue };
        let price = |id: u32| atlas.cheapest_price(id).and_then(|p| i64::try_from(p).ok());
        // Of items drawn alike, the one a shop sells is the likelier.
        if let Some(at) = ids.iter().position(|&id| price(id).is_some()) {
            ids[..=at].rotate_right(1);
        }
        let Some(first) = ids.first().and_then(|&id| catalog.item(id)) else { continue };
        use_.name = Some(first.name.clone());
        use_.price = ids.iter().filter_map(|&id| price(id)).min();
        use_.ids = ids;
    }
}

/// Names the uses (see [`name_uses`]) and sets up a potion slot for each named potion the player
/// has none for yet, at the shop's price, so it is counted and costed without setup. Returns the
/// uses named, their pictures dropped.
pub fn name_and_keep(h: &dyn Host, pictures: &dyn Pictures, character: Option<String>, mut uses: Vec<QuickSlotUse>) -> Result<Vec<QuickSlotUse>> {
    name_uses(h, pictures, &mut uses);
    let added = h.records().with(|db| db.add_read_potions(character.as_deref(), &uses))?;
    if added {
        h.emit_json(POTIONS_EVENT, serde_json::Value::Null);
    }
    Ok(uses)
}
