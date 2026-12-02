//! Naming what the character wears from the Equipment window's slot pictures.
//!
//! Like the bag, the game draws each item's picture pixel for pixel on the slot's ground, so the
//! picture OSMS publishes, laid on that ground, gives the slot back. Each slot also shows its own
//! name in darker ink under the picture; ink and ground alike count as "nothing drawn", so the
//! name never counts against a picture. A picture is lined up by the corners and middle of what
//! it draws, then tried a little either way. Pictures are downloaded at runtime from OSMS and
//! kept on the player's PC.

use std::collections::BTreeSet;

use image::RgbaImage;

use super::bag::Named;
use crate::build::catalog::Catalog;
use crate::readers::equipment::{GROUND, SIZE, WornPicture, WornSlot};

/// A picture's pixels this opaque or more are part of what it draws.
const OPAQUE: u8 = 32;
/// How far either way a picture is tried from each lining up.
const SHIFT: i32 = 2;
/// The best match must differ by no more than this on average (the three channels summed): the
/// right item scored 25 to 35 on the game's screenshots and a browser-like video of them, and
/// the best wrong one 157 and up, among every item of its slot (2026-12-02)...
const ACCEPT: f32 = 60.0;
/// ...and every picture not drawn the same by this much more.
const MARGIN: f32 = 40.0;
/// Pictures this close to the best are taken as drawn the same.
const SAME_PICTURE: f32 = 2.0;

/// The items that may be worn in `slot`: of the slot's kinds, no higher than `level` asks for
/// when it is known, and every one of `extra` (what the build already wears there, say).
pub fn candidates(catalog: &Catalog, slot: WornSlot, level: Option<u32>, extra: &[u32]) -> Vec<u32> {
    let kinds = slot.data_slots();
    let mut ids: BTreeSet<u32> = catalog
        .items()
        .iter()
        .filter(|item| kinds.contains(&item.slot.as_str()))
        .filter(|item| level.is_none_or(|level| item.req_level <= level))
        .map(|item| item.id)
        .collect();
    ids.extend(extra.iter().copied());
    ids.into_iter().collect()
}

/// Every candidate's best difference from the slot, best first.
pub fn scores(slot: &WornPicture, pictures: &[(u32, &RgbaImage)]) -> Vec<(f32, u32)> {
    let Some(seen) = bounds(|x, y| !slot.background(x, y), SIZE, SIZE) else { return Vec::new() };
    let mut scored: Vec<(f32, u32)> = pictures
        .iter()
        .filter_map(|&(id, picture)| {
            let (w, h) = picture.dimensions();
            let drawn = bounds(|x, y| picture.get_pixel(x, y).0[3] >= OPAQUE, w, h)?;
            let mut tried = BTreeSet::new();
            let best = anchors(seen, drawn)
                .into_iter()
                .flat_map(|(dx, dy)| (-SHIFT..=SHIFT).flat_map(move |sx| (-SHIFT..=SHIFT).map(move |sy| (dx + sx, dy + sy))))
                .filter(|&at| tried.insert(at))
                .map(|(dx, dy)| difference(slot, picture, dx, dy))
                .fold(f32::INFINITY, f32::min);
            Some((best, id))
        })
        .collect();
    scored.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    scored
}

/// Names what a slot holds from the pictures given: only a picture that fits well and clearly
/// better than any other. Pictures drawn the same come back together, never guessed between.
pub fn name(slot: &WornPicture, pictures: &[(u32, &RgbaImage)]) -> Option<Named> {
    let scored = scores(slot, pictures);
    let &(best, _) = scored.first()?;
    if best > ACCEPT {
        return None;
    }
    let ids: Vec<u32> = scored.iter().take_while(|(s, _)| *s <= best + SAME_PICTURE).map(|(_, id)| *id).collect();
    let next = scored.get(ids.len()).map_or(f32::INFINITY, |(s, _)| *s);
    (next - best >= MARGIN).then_some(Named { ids, score: best })
}

/// Left, top, right and bottom (inclusive) of what `drawn` covers.
fn bounds(drawn: impl Fn(u32, u32) -> bool, w: u32, h: u32) -> Option<(i32, i32, i32, i32)> {
    let mut b: Option<(i32, i32, i32, i32)> = None;
    for y in 0..h {
        for x in 0..w {
            if drawn(x, y) {
                let (x, y) = (x as i32, y as i32);
                b = Some(b.map_or((x, y, x, y), |(l, t, r, bt)| (l.min(x), t.min(y), r.max(x), bt.max(y))));
            }
        }
    }
    b
}

/// Offsets from picture to slot that line up their corners and middles.
fn anchors(seen: (i32, i32, i32, i32), drawn: (i32, i32, i32, i32)) -> Vec<(i32, i32)> {
    let (sl, st, sr, sb) = seen;
    let (pl, pt, pr, pb) = drawn;
    let middle = ((sl + sr) / 2 - (pl + pr) / 2, (st + sb) / 2 - (pt + pb) / 2);
    let mut all = vec![(sr - pr, st - pt), (sl - pl, st - pt), (sr - pr, sb - pb), (sl - pl, sb - pb), middle];
    all.dedup();
    all
}

/// The average difference between the slot and the picture laid on the ground at `(dx, dy)`,
/// over the pixels either draws on. What the slot shows of its own ground or name counts as
/// ground.
fn difference(slot: &WornPicture, picture: &RgbaImage, dx: i32, dy: i32) -> f32 {
    let (w, h) = picture.dimensions();
    let (mut total, mut count) = (0u32, 0u32);
    for y in 0..SIZE {
        for x in 0..SIZE {
            let (px, py) = (x as i32 - dx, y as i32 - dy);
            let laid = if px >= 0 && py >= 0 && (px as u32) < w && (py as u32) < h {
                let [r, g, b, a] = picture.get_pixel(px as u32, py as u32).0;
                (a >= OPAQUE).then(|| {
                    let blend = |c: u8, ground: u8| {
                        ((u32::from(c) * u32::from(a) + u32::from(ground) * (255 - u32::from(a)) + 127) / 255) as u8
                    };
                    [blend(r, GROUND[0]), blend(g, GROUND[1]), blend(b, GROUND[2])]
                })
            } else {
                None
            };
            let seen = (!slot.background(x, y)).then(|| slot.get(x, y));
            let (seen, laid) = match (seen, laid) {
                (None, None) => continue,
                (seen, laid) => (seen.unwrap_or(GROUND), laid.unwrap_or(GROUND)),
            };
            total += seen.iter().zip(laid).map(|(&a, b)| u32::from(a.abs_diff(b))).sum::<u32>();
            count += 1;
        }
    }
    if count == 0 { f32::INFINITY } else { total as f32 / count as f32 }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    /// A made-up picture: a block of `colour` with a lighter band, `w` by `h`.
    fn picture(w: u32, h: u32, colour: [u8; 3]) -> RgbaImage {
        RgbaImage::from_fn(w + 4, h + 4, |x, y| {
            if x < 2 || y < 2 || x >= w + 2 || y >= h + 2 {
                Rgba([0, 0, 0, 0])
            } else if y % 4 == 0 {
                Rgba([colour[0] / 2, colour[1] / 2, colour[2] / 2, 255])
            } else {
                Rgba([colour[0], colour[1], colour[2], 255])
            }
        })
    }

    /// `picture` laid in a slot at `(x, y)`, with the slot's name in ink at its top left.
    fn slot_with(p: &RgbaImage, x: u32, y: u32) -> WornPicture {
        let mut pixels = vec![GROUND; (SIZE * SIZE) as usize];
        for i in 2..12 {
            pixels[(3 * SIZE + i) as usize] = [86, 113, 133];
        }
        for py in 0..p.height() {
            for px in 0..p.width() {
                let [r, g, b, a] = p.get_pixel(px, py).0;
                if a > 0 && x + px < SIZE && y + py < SIZE {
                    pixels[((y + py) * SIZE + x + px) as usize] = [r, g, b];
                }
            }
        }
        WornPicture { pixels }
    }

    #[test]
    fn names_the_picture_drawn_wherever_it_stands() {
        let (club, shirt) = (picture(10, 20, [150, 90, 40]), picture(18, 14, [240, 240, 240]));
        let slot = slot_with(&club, 9, 4);
        let named = name(&slot, &[(1, &club), (2, &shirt)]).expect("named");
        assert_eq!(named.ids, vec![1]);
        assert!(named.score < 1.0);
        let named = name(&slot_with(&shirt, 5, 10), &[(1, &club), (2, &shirt)]).expect("named");
        assert_eq!(named.ids, vec![2]);
    }

    #[test]
    fn pictures_drawn_the_same_come_back_together() {
        let a = picture(12, 12, [40, 120, 200]);
        let named = name(&slot_with(&a, 8, 8), &[(5, &a), (6, &a.clone())]).expect("named");
        assert_eq!(named.ids, vec![5, 6]);
    }

    #[test]
    fn an_empty_slot_is_never_named() {
        let a = picture(12, 12, [40, 120, 200]);
        assert!(name(&WornPicture { pixels: vec![GROUND; (SIZE * SIZE) as usize] }, &[(5, &a)]).is_none());
    }
}
