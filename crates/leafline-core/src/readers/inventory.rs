//! The Item Inventory window, read once when the player asks: which tab is open, and for each of
//! its slots the picture shown and the count on it.
//!
//! The window is drawn in whole window pixels (two to a font pixel at 1440p), framed by a pure
//! white line with cut corners like the quick-slot bar's, and holds a white meso box at a fixed
//! step below the line. Tabs and slots stand at fixed steps from the line too. The pictures are
//! kept as the game drew them, on its own pixel grid, for [`crate::mapdata::bag`] to name.
//!
//! Seen on one setup only: 2560 x 1440 with UI Size Default.

use serde::Serialize;

use super::counts;
use crate::vision::{Frame, Rect};

/// The tabs, left to right.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tab {
    Equip,
    Use,
    Setup,
    Etc,
    Cash,
    Deco,
}

const TABS: [Tab; 6] = [Tab::Equip, Tab::Use, Tab::Setup, Tab::Etc, Tab::Cash, Tab::Deco];

/// All in font pixels, from where the window's white top line starts.
const TOP_LINE: u32 = 201;
const CORNER: u32 = 3;
/// The left edge runs down at least this far below the top line.
const LEFT_EDGE: (u32, u32) = (6, 250);
/// The meso box's white top: where it starts and how long it is.
const MESO_BOX: (u32, u32, u32) = (21, 267, 143);
/// The tabs: the row looked at, where the first starts, the step between them and how wide each is.
const TAB_ROW: u32 = 27;
const TAB_LEFT: u32 = 1;
const TAB_STEP: u32 = 33;
const TAB_WIDTH: u32 = 33;
/// The slots: the first one's inside, the step between them, and the inside's size.
const FIRST_SLOT: (u32, u32) = (5, 50);
const SLOT_STEP: (u32, u32) = (36, 34);
pub const SLOT_SIZE: u32 = 31;
pub const COLUMNS: u32 = 5;
pub const ROWS: u32 = 6;
const MAX_CELL: u32 = 4;
/// An empty slot's ground.
pub const GROUND: [u8; 3] = [225, 223, 213];
/// Fewer pixels than this off the ground is an empty slot.
const EMPTY_BELOW: usize = 5;

/// The tab in a picked slot's top left: columns and rows of the slot it covers.
const PICKED_TAB: (u32, u32) = (10, 9);

/// Whether the slot whose inside starts at `(x0, y0)` is the picked one: the game frames it in
/// blue, along the rows just above its inside.
fn picked(frame: &Frame, x0: u32, y0: u32, cell: u32) -> bool {
    let blue_row = |above: u32| {
        let Some(y) = y0.checked_sub(above * cell) else { return false };
        let blue = (2..SLOT_SIZE - 2)
            .filter(|&x| {
                let [r, g, b, _] = frame.get_pixel(x0 + x * cell, y).0;
                b >= 150 && u32::from(b) >= u32::from(r) + 60 && g >= 100
            })
            .count() as u32;
        blue * 3 >= (SLOT_SIZE - 4) * 2
    };
    blue_row(1) || blue_row(2)
}

/// What the open tab shows.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inventory {
    /// `None` when no tab looks open.
    pub tab: Option<Tab>,
    /// The slots in view that hold something, top row first.
    pub slots: Vec<BagSlot>,
    pub window: Rect,
    /// Scroll thumb offset in game pixels, measured by the browser reader when visible.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scroll: Option<u32>,
}

/// One slot that holds something.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BagSlot {
    /// Row times five plus column, counting from the top left of the slots in view.
    pub index: u32,
    pub count: Option<u32>,
    /// Read from a video, the count didn't read the same twice: how many there are isn't known.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub count_unsure: bool,
    #[serde(skip)]
    pub picture: SlotPicture,
}

/// A slot's inside as the game drew it, one colour to each of its pixels, with the pixels the
/// count covers (and those next to it) marked to be left out.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct SlotPicture {
    pub pixels: Vec<[u8; 3]>,
    pub hidden: Vec<bool>,
}

impl SlotPicture {
    /// Whether `other` is this picture through a video's noise, leaving out what either's count
    /// covers: the same item, whatever its count.
    pub fn alike(&self, other: &SlotPicture) -> bool {
        let (mut total, mut seen) = (0u32, 0u32);
        for (i, (p, q)) in self.pixels.iter().zip(&other.pixels).enumerate() {
            if self.hidden.get(i).copied().unwrap_or(false) || other.hidden.get(i).copied().unwrap_or(false) {
                continue;
            }
            total += p.iter().zip(q).map(|(a, b)| u32::from(a.abs_diff(*b))).sum::<u32>();
            seen += 3;
        }
        self.pixels.len() == other.pixels.len() && seen > 0 && total as f32 / seen as f32 <= SAME_SLOT
    }

    pub fn get(&self, x: u32, y: u32) -> [u8; 3] {
        self.pixels[(y * SLOT_SIZE + x) as usize]
    }

    pub fn is_hidden(&self, x: u32, y: u32) -> bool {
        self.hidden[(y * SLOT_SIZE + x) as usize]
    }
}

/// Pictures of one slot this alike are the same item, through a video's noise from frame to frame:
/// the average difference per colour channel.
const SAME_SLOT: f32 = 6.0;

/// Whether two reads of an inventory tab show the same: the same slots filled, the same counts,
/// pictures alike. Live readers check a tab once it reads the same twice in a row (held still,
/// not being scrolled or rearranged), and again only when this says it changed.
pub fn same_tab(a: &Inventory, b: &Inventory) -> bool {
    let alike = |x: &BagSlot, y: &BagSlot| {
        let pixels = (x.picture.pixels.len() * 3) as f32;
        let total: u32 = x
            .picture
            .pixels
            .iter()
            .zip(&y.picture.pixels)
            .flat_map(|(p, q)| p.iter().zip(q).map(|(a, b)| u32::from(a.abs_diff(*b))))
            .sum();
        x.index == y.index && x.count == y.count && x.count_unsure == y.count_unsure && pixels > 0.0 && total as f32 / pixels <= SAME_SLOT
    };
    a.tab == b.tab && a.scroll == b.scroll && a.slots.len() == b.slots.len() && a.slots.iter().zip(&b.slots).all(|(x, y)| alike(x, y))
}

/// Whether `b` is the same view of the same tab as `a` with the pictures left out: the cursor over a
/// slot, or the tooltip fading, changes a picture without changing what the slots hold. The same
/// tab, the same slots filled but one, the window where it was, and the same scroll where both
/// read it.
pub fn same_view(a: &Inventory, b: &Inventory) -> bool {
    let near = |p: f32, q: f32| (p - q).abs() <= 8.0;
    // One slot may read otherwise: the cursor drawn over an empty one, or hiding a small item.
    let filled = |inv: &Inventory| inv.slots.iter().map(|s| s.index).collect::<std::collections::BTreeSet<u32>>();
    let differ = filled(a).symmetric_difference(&filled(b)).count();
    a.tab == b.tab
        && a.scroll.zip(b.scroll).is_none_or(|(p, q)| p.abs_diff(q) <= 3)
        && differ <= 1
        && near(a.window.x, b.window.x)
        && near(a.window.y, b.window.y)
}

/// Follows the inventory across live reads, for sell or keep: a tab is to be checked once it
/// reads the same twice in a row, and again only when what it shows changes.
#[derive(Debug, Default)]
pub struct TabWatch {
    /// The tab at the last read, and the one last checked.
    seen: Option<Inventory>,
    checked: Option<Inventory>,
}

impl TabWatch {
    /// What a new read found (`None`: no inventory). Gives back the tab to check now: one open
    /// on a tab, reading as it did at the last read, and not the one checked last.
    pub fn settled(&mut self, seen: Option<Inventory>) -> Option<Inventory> {
        let seen = seen.filter(|i| i.tab.is_some());
        let same = |a: &Option<Inventory>, b: &Option<Inventory>| matches!((a, b), (Some(a), Some(b)) if same_tab(a, b));
        let due = (same(&seen, &self.seen) && !same(&seen, &self.checked)).then(|| seen.clone()).flatten();
        self.seen = seen;
        due
    }

    /// [`TabWatch::settled`] for a live picture, the tab read from it by `read`. A picture with an
    /// item tooltip showing is passed over, as if it hadn't been taken: hovering an item in the
    /// open tab draws its tooltip over the slots, which would read as a changed tab and check it
    /// again, and again once the tooltip went.
    pub fn settled_in(&mut self, frame: &Frame, read: impl FnOnce(&Frame) -> Option<Inventory>) -> Option<Inventory> {
        if !crate::readers::tooltip::name_lines(frame).is_empty() {
            return None;
        }
        self.settled(read(frame))
    }

    /// The tab as the last read found it, settled or not.
    pub fn seen(&self) -> Option<&Inventory> {
        self.seen.as_ref()
    }

    /// Whether the tab as last read is the one last checked: it has been read.
    pub fn is_checked(&self) -> bool {
        matches!((&self.seen, &self.checked), (Some(a), Some(b)) if same_tab(a, b))
    }

    /// The tab [`TabWatch::settled`] gave is being checked. One not marked (a check was under way)
    /// is given again at the next read.
    pub fn checked(&mut self, tab: Inventory) {
        self.checked = Some(tab);
    }
}

/// Reads the window, or `None` when no Item Inventory is open.
pub fn read(frame: &Frame) -> Option<Inventory> {
    read_found(frame, frame, find(frame, is_white, 0)?, false)
}

/// [`read`] for a picture that went through a video encoding (a browser's shared window), whose
/// white comes out a shade off, whose edges may bleed a pixel, and whose colour is kept only for
/// each square of four pixels. The window is found with that give, then read on its own grid of
/// font pixels: each the average of the window pixels it covers, the grid lined up where the
/// window's white frame comes out whitest. The counts are read from a copy of that grid with
/// their white fill and black outline made pure again.
pub fn read_video(frame: &Frame) -> Option<Inventory> {
    if let Some((start, top, cell)) = find(frame, is_white, 0) {
        let mut inventory = read_found(frame, frame, (start, top, cell), false)?;
        inventory.scroll = scroll_position(frame, start, top, cell);
        return Some(inventory);
    }
    // With the give, other white lines can pass for the window's: the one with a tab open is it.
    found_all(frame, is_near_white, VIDEO_BLEED)
        .into_iter()
        .filter_map(|found| read_video_at(frame, found))
        .find(|inventory| inventory.tab.is_some())
}

/// [`read_video`] for a window known to stand at `window` (as an earlier read found it), when
/// something drawn over it hides what finding it needs: an item tooltip over the meso box, as
/// hovering the bottom rows gives. Only its top line has to show where it was, and a tab open.
pub fn read_video_where(frame: &Frame, window: Rect) -> Option<Inventory> {
    if window.x < 0.0 || window.y < 0.0 {
        return None;
    }
    let cell = ((window.w / (TOP_LINE + 2 * CORNER) as f32).round() as u32).clamp(1, MAX_CELL);
    let (start, top) = (window.x.round() as u32 + CORNER * cell, window.y.round() as u32);
    let line = TOP_LINE * cell;
    let whole = (top.saturating_sub(1)..=top + cell).any(|y| {
        let white = (start..start + line).filter(|&x| is_near_white(frame, x, y)).count() as u32;
        white * 10 >= line * 9
    });
    if !whole {
        return None;
    }
    read_video_at(frame, (start, top, cell)).filter(|inventory| inventory.tab.is_some())
}

fn read_video_at(frame: &Frame, (start, top, cell): (u32, u32, u32)) -> Option<Inventory> {
    let (width, height) = (TOP_LINE + 2 * CORNER, MESO_BOX.1 + 15);
    let left = |dx: u32| (start + dx).checked_sub(VIDEO_BLEED + CORNER * cell);
    let grids = (0..=2 * VIDEO_BLEED).flat_map(|dx| (0..=cell).map(move |dy| (dx, dy)));
    let whitest = grids
        .filter_map(|(dx, dy)| {
            let (x, y) = (left(dx)?, (top + dy).checked_sub(1)?);
            let grid = on_grid(frame, x, y, cell, width, height)?;
            Some((frame_whiteness(&grid), x, y, grid))
        })
        .max_by_key(|(white, ..)| *white)?;
    let (_, x, y, grid) = whitest;
    // The rough keying takes the pale frame between slots for fill too, so outside the slots
    // nothing is kept (the slot's edge then walls a count in, as for the others).
    let in_slot = |gx: u32, gy: u32| {
        let (x, y) = (gx.checked_sub(CORNER + FIRST_SLOT.0), gy.checked_sub(FIRST_SLOT.1));
        x.zip(y).is_some_and(|(x, y)| x % SLOT_STEP.0 < SLOT_SIZE && y % SLOT_STEP.1 < SLOT_SIZE)
    };
    let keyed = |key: Key| {
        Frame::from_fn(grid.width(), grid.height(), |gx, gy| {
            if key == Key::Rough && !in_slot(gx, gy) {
                // Neither fill nor outline.
                return image::Rgba([128, 128, 128, 255]);
            }
            image::Rgba(keyed_count(grid.get_pixel(gx, gy).0, key))
        })
    };
    let mut inventory = read_found(&grid, &keyed(Key::Strict), (CORNER, 0, 1), false)?;
    // The counts read again with the fill and outline taken more loosely: a count that reads
    // otherwise (a 1 of 11 lost where colour blurred) isn't known.
    let loose = read_found(&grid, &keyed(Key::Loose), (CORNER, 0, 1), false);
    // A slot neither reads a count in (a heavily compressed picture rings grey into the outline
    // and tints the fill) is read once more, roughly, keeping only a count in the slot's corner.
    // A reading that stands in keeps only counts in the corner with no digit lost on either side.
    let missing = inventory.slots.iter().any(|s| s.count.is_none());
    let stand_in = |key: Key| missing.then(|| read_found(&grid, &keyed(key), (CORNER, 0, 1), true)).flatten();
    let (loose_in, rough_in) = (stand_in(Key::Loose), stand_in(Key::Rough));
    let slot_in = |reading: &Option<Inventory>, index: u32| reading.as_ref().and_then(|r| r.slots.iter().find(|s| s.index == index)).cloned();
    for slot in &mut inventory.slots {
        let other = slot_in(&loose, slot.index);
        if slot.count.is_none() {
            // The first other reading with a count and no fill left over beside it stands in.
            let found = [slot_in(&loose_in, slot.index), slot_in(&rough_in, slot.index)].into_iter().flatten().find(|s| s.count.is_some() && !s.count_unsure);
            if let Some(found) = found {
                *slot = found;
                continue;
            }
        }
        if other.and_then(|s| s.count) != slot.count {
            slot.count_unsure = true;
        }
    }
    inventory.window = Rect::new(x as f32, y as f32, (width * cell) as f32, (height * cell) as f32);
    inventory.scroll = scroll_position(&grid, CORNER, 0, 1);
    Some(inventory)
}

/// The `width` x `height` font pixels from `(x, y)` of the window, each the average of its
/// `cell` x `cell` window pixels.
fn on_grid(frame: &Frame, x: u32, y: u32, cell: u32, width: u32, height: u32) -> Option<Frame> {
    if x + width * cell > frame.width() || y + height * cell > frame.height() {
        return None;
    }
    Some(Frame::from_fn(width, height, |gx, gy| {
        let mut sum = [0u32; 3];
        for py in 0..cell {
            for px in 0..cell {
                let p = frame.get_pixel(x + gx * cell + px, y + gy * cell + py).0;
                for c in 0..3 {
                    sum[c] += u32::from(p[c]);
                }
            }
        }
        let n = cell * cell;
        image::Rgba([(sum[0] / n) as u8, (sum[1] / n) as u8, (sum[2] / n) as u8, 255])
    }))
}

/// How white the window's frame comes out on a grid: its top line and left edge, the font pixels
/// that are white when the grid lines up.
fn frame_whiteness(grid: &Frame) -> u32 {
    let sum = |x: u32, y: u32| grid.get_pixel(x, y).0[..3].iter().map(|&c| u32::from(c)).sum::<u32>();
    let line: u32 = (CORNER..CORNER + TOP_LINE).map(|x| sum(x, 0)).sum();
    let edge: u32 = (LEFT_EDGE.0..LEFT_EDGE.1).map(|y| sum(0, y)).sum();
    line + edge
}

/// A count's fill and outline as drawn, from their averages through a video: white or pale blue
/// to pure white, near black to pure black.
/// `Loose` takes paler fill and greyer outline too; `Rough` any near-white fill, tinted by the
/// picture beside it, and any dark grey outline, as a compressed still gives them.
fn keyed_count([r, g, b, a]: [u8; 4], key: Key) -> [u8; 4] {
    if key == Key::Rough {
        let pale_blue = b >= ROUGH_BLUE.2 && g >= ROUGH_BLUE.1 && r >= ROUGH_BLUE.0 && b >= r;
        let ground = [r, g, b].iter().zip(SLOT_GROUND).all(|(&c, s)| c.abs_diff(s) <= ROUGH_GROUND);
        return if ground {
            [128, 128, 128, a]
        } else if r.min(g).min(b) >= ROUGH_FILL || pale_blue {
            [255, 255, 255, a]
        } else if r.max(g).max(b) <= ROUGH_DARK {
            [0, 0, 0, a]
        } else {
            [r, g, b, a]
        };
    }
    // The loose fill stays clear of an empty slot's ground, (225, 223, 213).
    let (fill, dark) = if key == Key::Loose { ((110, 120, 219), 72) } else { ((130, 140, 228), 48) };
    if r >= fill.0 && g >= fill.1 && b >= fill.2 {
        [255, 255, 255, a]
    } else if r.max(g).max(b) <= dark {
        [0, 0, 0, a]
    } else {
        [r, g, b, a]
    }
}

/// How a video's count colours are made pure again: see [`keyed_count`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Key {
    Strict,
    Loose,
    Rough,
}

/// The rough keying's fill: every channel at least this...
const ROUGH_FILL: u8 = 185;
/// ...and its outline: every channel at most this. Measured on the game's own JPEG screenshots
/// at 1440p (2026-12-04): fill beside a yellow picture came out (234, 230, 205), the outline up
/// to 165 where it met the fill.
const ROUGH_DARK: u8 = 170;
/// The pale blue the fill fades to on a count's bottom row: at least this red, green and blue,
/// with blue over red. Measured on the same screenshots: about (165, 205, 240).
const ROUGH_BLUE: (u8, u8, u8) = (140, 180, 205);
/// An empty slot's ground, which the rough fill would otherwise take for a count's fill, and
/// how far a compressed still strays from it in any channel (2026-12-04: up to 7).
const SLOT_GROUND: [u8; 3] = [225, 223, 213];
const ROUGH_GROUND: u8 = 7;
/// A roughly read count must stand within this many font pixels of the slot's bottom-left
/// corner, where the game draws counts.
const ROUGH_CORNER: u32 = 2;

/// How far a video's edges may run past or short of where they're drawn, in pixels.
const VIDEO_BLEED: u32 = 2;

/// The window whose top line starts at `(start, top)`, `cell` window pixels to a font pixel:
/// pictures from `frame`, counts from `counted` (the same, but for a video's). `corner_only`
/// keeps only counts in a slot's bottom-left corner.
fn read_found(frame: &Frame, counted: &Frame, (start, top, cell): (u32, u32, u32), corner_only: bool) -> Option<Inventory> {
    let at = |x: u32, y: u32| (start + x * cell, top + y * cell);
    let tab = open_tab(frame, start, top, cell);
    let mut slots = Vec::new();
    for row in 0..ROWS {
        for column in 0..COLUMNS {
            let (x0, y0) = at(FIRST_SLOT.0 + column * SLOT_STEP.0, FIRST_SLOT.1 + row * SLOT_STEP.1);
            if x0 + SLOT_SIZE * cell > frame.width() || y0 + SLOT_SIZE * cell > frame.height() {
                continue;
            }
            let side = SLOT_SIZE * cell;
            // The count's outline can lie on the slot's frame, so look a little past it, and keep
            // to counts that start in this slot.
            let margin = 2 * cell;
            // A picked slot's frame is drawn over the count's outline where they meet.
            let outside = |x: u32, y: u32| x < x0 || y < y0 || x >= x0 + side || y >= y0 + side;
            let area = (x0 - margin, y0 - margin, x0 + side + margin, y0 + side + margin);
            let count = counts::read_walled(counted, area, Some(cell), &outside)
                .into_iter()
                .filter(|c| c.left + margin >= x0 && c.left < x0 + side)
                .filter(|c| !corner_only || (c.left <= x0 + ROUGH_CORNER * cell && c.bottom + ROUGH_CORNER * cell >= y0 + side))
                .max_by_key(|c| c.bottom);
            let mut picture = SlotPicture { pixels: Vec::new(), hidden: Vec::new() };
            for y in 0..SLOT_SIZE {
                for x in 0..SLOT_SIZE {
                    let px = frame.get_pixel(x0 + x * cell, y0 + y * cell).0;
                    picture.pixels.push([px[0], px[1], px[2]]);
                    // The count's digits and their outline, a font pixel round them.
                    let (wx, wy) = (x0 + x * cell, y0 + y * cell);
                    let near_count = count.is_some_and(|c| {
                        wx + 2 * cell > c.left && wx < c.right + 2 * cell && wy + 2 * cell > c.top && wy < c.bottom + 2 * cell
                    });
                    picture.hidden.push(near_count);
                }
            }
            if picked(frame, x0, y0, cell) {
                // The picked slot's thick frame and the tab in its top left cover the picture's edges.
                for y in 0..SLOT_SIZE {
                    for x in 0..SLOT_SIZE {
                        let frame_part = x < 2 || y < 2 || x + 2 >= SLOT_SIZE || y + 2 >= SLOT_SIZE;
                        let tab_part = x < PICKED_TAB.0 && y < PICKED_TAB.1;
                        if frame_part || tab_part {
                            picture.hidden[(y * SLOT_SIZE + x) as usize] = true;
                        }
                    }
                }
            }
            let used = picture
                .pixels
                .iter()
                .zip(&picture.hidden)
                .filter(|(px, hidden)| !**hidden && off_ground(**px))
                .count();
            if used < EMPTY_BELOW && count.is_none() {
                continue;
            }
            // Through a video a digit can lose its outline and drop out of the count unseen: fill
            // left over beside the count, or in the corner where a count stands, makes it unsure.
            let video = !std::ptr::eq(frame, counted);
            let count_unsure = video && leftover_fill(counted, count.as_ref(), x0, y0, side, corner_only);
            slots.push(BagSlot { index: row * COLUMNS + column, count: count.map(|c| c.value), count_unsure, picture });
        }
    }
    for slot in &mut slots {
        if clock_badge(&slot.picture) {
            hide_clock(slot);
        }
        if tab == Some(Tab::Equip) {
            one_of_gear(slot);
        } else if slot.count_unsure {
            // How many is unknown, but the item can still be named from the rest of its picture.
            hide_corner(slot, STACK_CORNER);
        }
    }
    let left = start.saturating_sub(CORNER * cell) as f32;
    let window = Rect::new(left, top as f32, ((TOP_LINE + 2 * CORNER) * cell) as f32, ((MESO_BOX.1 + 15) * cell) as f32);
    Some(Inventory { tab, slots, window, scroll: None })
}

/// Where an Equip slot's "1" stands, with its outline and a font pixel round it: from the slot's
/// left, and up from its bottom.
const GEAR_ONE: (u32, u32) = (7, 13);

/// Gear never stacks, so an Equip slot holds one, whatever was read of the "1" drawn on it: one a
/// picture drawn under it hid or blurred is left out of the picture all the same.
fn one_of_gear(slot: &mut BagSlot) {
    if slot.count == Some(1) && !slot.count_unsure {
        return;
    }
    slot.count = Some(1);
    slot.count_unsure = false;
    hide_corner(slot, GEAR_ONE);
}

/// Where a count of up to three digits stands, as [`GEAR_ONE`]: left out of the picture of a slot
/// whose count couldn't be read.
const STACK_CORNER: (u32, u32) = (20, 13);

/// Where the clock of an item that lasts only a while stands: from the slot's top left.
const CLOCK: (u32, u32) = (13, 12);
/// Pixels of the clock's orange ring that tell it's there.
const CLOCK_RING: usize = 10;

/// Whether a slot carries the clock drawn on items that last only a while, going by its orange ring.
fn clock_badge(picture: &SlotPicture) -> bool {
    let ring = (0..CLOCK.1)
        .flat_map(|y| (0..CLOCK.0).map(move |x| (x, y)))
        .filter(|&(x, y)| {
            let [r, g, b] = picture.get(x, y);
            r >= 200 && (100..=160).contains(&g) && b <= 120
        })
        .count();
    ring >= CLOCK_RING
}

/// Leaves the clock out of a slot's picture: the item's own picture has none.
fn hide_clock(slot: &mut BagSlot) {
    for y in 0..CLOCK.1 {
        for x in 0..CLOCK.0 {
            slot.picture.hidden[(y * SLOT_SIZE + x) as usize] = true;
        }
    }
}

/// Leaves the bottom-left corner, `size` font pixels across and up, out of a slot's picture.
fn hide_corner(slot: &mut BagSlot, (wide, high): (u32, u32)) {
    for y in SLOT_SIZE - high..SLOT_SIZE {
        for x in 0..wide {
            slot.picture.hidden[(y * SLOT_SIZE + x) as usize] = true;
        }
    }
}

/// Font pixels of a count's fill, keyed pure white, standing against its keyed black outline and
/// not part of the count read: to the right of it along its rows, or with no count read, in the
/// slot's bottom-left corner where counts stand. Read on a video's grid, one window pixel to a
/// font pixel. `before` also looks left of the count, for a leading digit lost.
fn leftover_fill(keyed: &Frame, count: Option<&counts::Count>, x0: u32, y0: u32, side: u32, before: bool) -> bool {
    const BESIDE: u32 = 7;
    const CORNER_WIDTH: u32 = 20;
    let at = |x: u32, y: u32| (x < keyed.width() && y < keyed.height()).then(|| keyed.get_pixel(x, y).0);
    let fill = |x: u32, y: u32| at(x, y).is_some_and(|p| p[..3] == [255, 255, 255]);
    let outline = |x: u32, y: u32| at(x, y).is_some_and(|p| p[..3] == [0, 0, 0]);
    let edged = |(left, top, right, bottom): (u32, u32, u32, u32)| {
        (top..bottom)
            .flat_map(|y| (left..right).map(move |x| (x, y)))
            .filter(|&(x, y)| {
                fill(x, y) && (outline(x + 1, y) || outline(x, y + 1) || x.checked_sub(1).is_some_and(|x| outline(x, y)) || y.checked_sub(1).is_some_and(|y| outline(x, y)))
            })
            .count()
    };
    match count {
        Some(c) => {
            edged((c.right, c.top, (c.right + BESIDE).min(x0 + side), c.bottom)) >= 3
                || (before && edged((x0.saturating_sub(1), c.top, c.left.saturating_sub(1), c.bottom)) >= 3)
        }
        None => edged((x0, (y0 + side).saturating_sub(counts::DIGIT_ROWS + 2), x0 + CORNER_WIDTH, y0 + side)) >= 3,
    }
}

/// A colour that isn't an empty slot's ground.
pub fn off_ground(px: [u8; 3]) -> bool {
    px.iter().zip(GROUND).map(|(&a, b)| u32::from(a.abs_diff(b))).sum::<u32>() > 12
}

fn is_white(frame: &Frame, x: u32, y: u32) -> bool {
    x < frame.width() && y < frame.height() && frame.get_pixel(x, y).0[..3] == [255, 255, 255]
}

/// White as a video encoding gives it back.
fn is_near_white(frame: &Frame, x: u32, y: u32) -> bool {
    x < frame.width() && y < frame.height() && frame.get_pixel(x, y).0[..3].iter().all(|&c| c >= 236)
}

type White = fn(&Frame, u32, u32) -> bool;

/// Where the window's top line starts, its row, and the window pixels to a font pixel.
/// `bleed`: how far the top line may run past or short of its length at either end.
fn find(frame: &Frame, white: White, bleed: u32) -> Option<(u32, u32, u32)> {
    first_found(frame, white, bleed, &mut |found| Some(found))
}

/// Every place [`find`] would take for the window, top first.
fn found_all(frame: &Frame, white: White, bleed: u32) -> Vec<(u32, u32, u32)> {
    let mut all = Vec::new();
    first_found(frame, white, bleed, &mut |found| {
        all.push(found);
        None::<()>
    });
    all
}

/// Hands each place the window's top line, left edge and meso box are found at to `take`, top
/// first, until it takes one.
fn first_found<T>(frame: &Frame, white: White, bleed: u32, take: &mut dyn FnMut((u32, u32, u32)) -> Option<T>) -> Option<T> {
    let (width, height) = (frame.width(), frame.height());
    for y in 0..height {
        let mut x = 0;
        while x < width {
            if !white(frame, x, y) {
                x += 1;
                continue;
            }
            let start = x;
            while x < width && white(frame, x, y) {
                x += 1;
            }
            let length = x - start;
            let Some(cell) = (1..=MAX_CELL).find(|c| length.abs_diff(TOP_LINE * c) <= 2 * bleed) else { continue };
            // A bled line starts early by as much as it runs long, give or take.
            let starts = (0..=bleed).flat_map(|d| [start + d, start.saturating_sub(d)]);
            for start in starts {
                if left_edge(frame, start, y, cell, white, bleed)
                    && meso_box(frame, start, y, cell, white, bleed)
                    && let Some(taken) = take((start, y, cell))
                {
                    return Some(taken);
                }
            }
        }
    }
    None
}

fn left_edge(frame: &Frame, start: u32, top: u32, cell: u32, white: White, bleed: u32) -> bool {
    let Some(x) = start.checked_sub(CORNER * cell) else { return false };
    let (from, to) = (top + LEFT_EDGE.0 * cell, top + LEFT_EDGE.1 * cell);
    let column = |x: u32| (from..to).filter(|&y| white(frame, x, y)).count() as u32;
    let most = (x.saturating_sub(bleed)..=x + bleed).map(column).max().unwrap_or(0);
    most * 10 >= (to - from) * 9
}

fn meso_box(frame: &Frame, start: u32, top: u32, cell: u32, white: White, bleed: u32) -> bool {
    let (x, y) = (start + MESO_BOX.0 * cell, top + MESO_BOX.1 * cell);
    let length = MESO_BOX.2 * cell;
    if bleed == 0 {
        return white(frame, x, y) && !white(frame, x.wrapping_sub(1), y) && (x..x + length).all(|px| white(frame, px, y));
    }
    // The box's top, give or take the bleed at its ends and a row either way.
    (y.saturating_sub(1)..=y + 1).any(|y| (x + bleed..x + length - bleed).all(|px| white(frame, px, y)))
}

/// The tab drawn pink, the open one.
fn open_tab(frame: &Frame, start: u32, top: u32, cell: u32) -> Option<Tab> {
    let y = top + TAB_ROW * cell;
    let pink = |i: u32| {
        let left = start + (TAB_LEFT + i * TAB_STEP) * cell;
        (left..left + TAB_WIDTH * cell)
            .filter(|&x| x < frame.width())
            .filter(|&x| {
                let [r, g, _, _] = frame.get_pixel(x, y).0;
                r >= 150 && u32::from(r) >= u32::from(g) + 60
            })
            .count() as u32
    };
    let scores: Vec<u32> = (0..TABS.len() as u32).map(pink).collect();
    let (best, &most) = scores.iter().enumerate().max_by_key(|(_, s)| **s)?;
    (most * 3 >= TAB_WIDTH * cell).then_some(TABS[best])
}

/// The track sits to the right of the five columns. A disabled arrow is gray and the top
/// of an enabled thumb sits at the start of the track, immediately below the up arrow.
const TRACK_X: u32 = 192;
const TRACK_TOP: u32 = 62;
const TRACK_BOTTOM: u32 = 235;

fn scroll_position(frame: &Frame, start: u32, top: u32, cell: u32) -> Option<u32> {
    let rgb = |x: u32, y: u32| {
        let (x, y) = (start + x * cell + cell / 2, top + y * cell + cell / 2);
        frame.get_pixel_checked(x, y).map(|pixel| pixel.0)
    };
    let blue = |y: u32| {
        (TRACK_X - 1..=TRACK_X + 1).all(|x| {
            rgb(x, y).is_some_and(|[r, g, b, _]| b >= 100 && g.saturating_sub(r) >= 13 && b.saturating_sub(g) >= 9)
        })
    };
    let disabled = (52..58).filter(|&y| {
        rgb(TRACK_X, y).is_some_and(|[r, g, b, _]| (100..205).contains(&g) && r.abs_diff(g) <= 8 && b.abs_diff(g) <= 8)
    }).count() >= 2;
    if disabled {
        return Some(0);
    }
    let row = (TRACK_TOP..TRACK_BOTTOM - 7).find(|&row| (row..row + 8).all(blue))?;
    let offset = row - TRACK_TOP;
    Some(if offset <= 3 { 0 } else { offset })
}

/// The occupied slot of the tab read that a normally placed item tooltip points to, on any tab.
/// When the window, tab, scrollbar or position can't be checked, the tooltip can still be shown
/// on its own.
/// `plain`: an item with no stats (a scroll, a potion, an etc. item), whose tooltip is wider and
/// whose bottom isn't found, so more room is wanted around it.
pub fn hovered_slot(frame: &Frame, inventory: &Inventory, name: &super::tooltip::NameLines, plain: bool) -> Option<u32> {
    let cell = (inventory.window.w / (TOP_LINE + 2 * CORNER) as f32).round() as u32;
    if inventory.tab.is_none() || cell == 0 || (name.unit - cell as f32).abs() > 0.45 {
        return None;
    }
    let start = inventory.window.x as u32 + CORNER * cell;
    let top = inventory.window.y as u32;
    if top + TAB_ROW * cell >= frame.height() {
        return None;
    }
    let visible = (top.saturating_sub(1)..=top + 1).any(|y| {
        (start + 2..start + TOP_LINE * cell - 2).step_by(10)
            .filter(|&x| is_near_white(frame, x, y)).count() >= (TOP_LINE * cell / 10 * 9 / 10) as usize
            && open_tab(frame, start, y, cell) == inventory.tab
    });
    // The tooltip covers the scrollbar more often than not: a thumb that can't be seen is taken to
    // be where it was when the tab was read, and the kept tab is let go once one is seen elsewhere.
    let scrolled = scroll_position(frame, start, top, cell).zip(inventory.scroll).is_some_and(|(now, then)| now.abs_diff(then) > 3);
    if !visible || scrolled {
        return None;
    }

    // In a normally placed tooltip the name bullet is offset from the cursor, for gear and plain
    // items alike (checked on five scroll hovers in the Use tab). Tooltips clamped against a frame
    // edge are left out: a plain one is up to about 300 game pixels wide, and its few lines of
    // description are taken to end within 150 below the name.
    let scale = cell as f32;
    let clamped = if plain {
        name.bullet.x + 300.0 * scale >= frame.width() as f32 || name.bullet.y + 150.0 * scale >= frame.height() as f32
    } else {
        name.bullet.x + 239.0 * scale >= frame.width() as f32
            || super::tooltip::stat_lines(frame, name).last().is_some_and(|line| line.bottom() + 18.0 * scale >= frame.height() as f32)
    };
    if clamped {
        return None;
    }
    let x = ((name.bullet.x + name.bullet.w / 2.0) - start as f32) / scale - (FIRST_SLOT.0 as f32 + 18.0);
    let y = (name.bullet.center_y() - top as f32) / scale - (FIRST_SLOT.1 as f32 + 40.0);
    // A tooltip shows only with the cursor on an item: the slot nearest the cursor, which may
    // sit a few pixels off where the offset puts it.
    let nearest = |offset: f32, step: u32, count: u32| {
        let index = ((offset - SLOT_SIZE as f32 / 2.0) / step as f32).round();
        let off = offset - (index * step as f32 + SLOT_SIZE as f32 / 2.0);
        (index >= 0.0 && index < count as f32 && off.abs() <= SLOT_SIZE as f32 / 2.0 + 4.0).then_some(index as u32)
    };
    let (column, row) = (nearest(x, SLOT_STEP.0, COLUMNS)?, nearest(y, SLOT_STEP.1, ROWS)?);
    let index = row * COLUMNS + column;
    inventory.slots.iter().any(|slot| slot.index == index).then_some(index)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::readers::counts::tests::draw;
    use image::Rgba;

    /// A made-up inventory window, `cell` window pixels to a font pixel, with `open` as the pink
    /// tab and a made-up picture (a square of one colour) in each slot given, with its count.
    pub fn window(cell: u32, open: usize, items: &[(u32, [u8; 3], Option<&str>)]) -> (Frame, (u32, u32)) {
        let (start, top) = (100 * cell, 40 * cell);
        let mut frame = Frame::from_pixel(600 * cell, 360 * cell, Rgba([150, 120, 80, 255]));
        let fill = |frame: &mut Frame, x: u32, y: u32, w: u32, h: u32, c: [u8; 3]| {
            for py in y..y + h {
                for px in x..x + w {
                    frame.put_pixel(px, py, Rgba([c[0], c[1], c[2], 255]));
                }
            }
        };
        let left = start - CORNER * cell;
        fill(&mut frame, left + cell, top + cell, 205 * cell, 285 * cell, [245, 246, 247]);
        fill(&mut frame, start, top, TOP_LINE * cell, cell, [255, 255, 255]);
        fill(&mut frame, left, top + 3 * cell, cell, 280 * cell, [255, 255, 255]);
        fill(&mut frame, start + MESO_BOX.0 * cell, top + MESO_BOX.1 * cell, MESO_BOX.2 * cell, 14 * cell, [255, 255, 255]);
        for i in 0..6u32 {
            let colour = if i as usize == open { [255, 138, 168] } else { [189, 189, 189] };
            fill(&mut frame, start + (TAB_LEFT + i * TAB_STEP) * cell, top + (TAB_ROW - 4) * cell, (TAB_WIDTH - 1) * cell, 10 * cell, colour);
        }
        for row in 0..ROWS {
            for column in 0..COLUMNS {
                let (x, y) = (start + (FIRST_SLOT.0 + column * SLOT_STEP.0) * cell, top + (FIRST_SLOT.1 + row * SLOT_STEP.1) * cell);
                fill(&mut frame, x, y, SLOT_SIZE * cell, SLOT_SIZE * cell, GROUND);
            }
        }
        for &(index, colour, count) in items {
            let (row, column) = (index / COLUMNS, index % COLUMNS);
            let (x, y) = (start + (FIRST_SLOT.0 + column * SLOT_STEP.0) * cell, top + (FIRST_SLOT.1 + row * SLOT_STEP.1) * cell);
            fill(&mut frame, x + 4 * cell, y + 3 * cell, 22 * cell, 22 * cell, colour);
            if let Some(text) = count {
                draw(&mut frame, text, x + cell, y + 20 * cell, cell);
            }
        }
        (frame, (start, top))
    }

    #[test]
    fn reads_the_open_tab_and_each_filled_slot() {
        for cell in [1, 2] {
            let (frame, _) = window(cell, 3, &[(0, [200, 30, 30], Some("27")), (6, [30, 160, 30], Some("109")), (29, [40, 40, 200], None)]);
            let bag = read(&frame).expect("window found");
            assert_eq!(bag.tab, Some(Tab::Etc), "cell {cell}");
            let slots: Vec<(u32, Option<u32>)> = bag.slots.iter().map(|s| (s.index, s.count)).collect();
            assert_eq!(slots, [(0, Some(27)), (6, Some(109)), (29, None)], "cell {cell}");
            let picture = &bag.slots[0].picture;
            assert_eq!(picture.get(10, 5), [200, 30, 30]);
            assert!(picture.is_hidden(3, 24), "the count's corner is left out");
            assert!(!picture.is_hidden(28, 3));
        }
    }

    /// A window as a browser's video gives it back: white a shade off, every pixel's colour
    /// nudged, and the top line a pixel long at its start.
    fn through_a_video(frame: &Frame, (start, top): (u32, u32)) -> Frame {
        let mut out = Frame::from_fn(frame.width(), frame.height(), |x, y| {
            let [r, g, b, a] = frame.get_pixel(x, y).0;
            let nudge = |c: u8| if c == 255 { 250 } else { c.saturating_add(((x + y) % 3) as u8) };
            Rgba([nudge(r), nudge(g), nudge(b), a])
        });
        out.put_pixel(start - 1, top, Rgba([248, 249, 250, 255]));
        out
    }

    #[test]
    fn a_window_through_a_video_reads_on_its_own_grid() {
        let items = [(0, [200, 30, 30], Some("27")), (6, [30, 160, 30], Some("109")), (29, [40, 40, 200], None)];
        let (frame, at) = window(2, 1, &items);
        let video = through_a_video(&frame, at);
        assert!(read(&video).is_none(), "the exact reading wants pure white");
        let bag = read_video(&video).expect("window found");
        assert_eq!(bag.tab, Some(Tab::Use));
        let slots: Vec<(u32, Option<u32>, bool)> = bag.slots.iter().map(|s| (s.index, s.count, s.count_unsure)).collect();
        assert_eq!(slots, [(0, Some(27), false), (6, Some(109), false), (29, None, false)]);
        // A slot's picture is its font pixels' colours, near what was drawn.
        let px = bag.slots[0].picture.get(10, 10);
        assert!(px.iter().zip([200u8, 30, 30]).all(|(a, b)| a.abs_diff(b) <= 3), "{px:?}");
    }

    fn thumb(frame: &mut Frame, start: u32, top: u32, offset: u32) {
        for row in TRACK_TOP + offset..TRACK_TOP + offset + 20 {
            for col in TRACK_X - 1..=TRACK_X + 1 {
                frame.put_pixel(start + col, top + row, Rgba([61, 105, 149, 255]));
            }
        }
    }

    #[test]
    fn a_scroll_creates_a_new_view_even_when_the_items_look_the_same() {
        let (mut first, (start, top)) = window(1, 0, &[(6, [201, 65, 50], None)]);
        let mut second = first.clone();
        thumb(&mut first, start, top, 0);
        thumb(&mut second, start, top, 35);
        let first = read_video(&first).unwrap();
        let second = read_video(&second).unwrap();
        assert_eq!((first.scroll, second.scroll), (Some(0), Some(35)));
        assert_eq!(first.slots, second.slots);
        assert!(!same_tab(&first, &second));
    }

    #[test]
    fn an_equipment_tooltip_has_to_point_into_an_occupied_slot_in_the_current_view() {
        let (mut frame, (start, top)) = window(1, 0, &[(1, [201, 65, 50], None), (6, [201, 65, 50], None)]);
        let mut other = frame.clone();
        thumb(&mut frame, start, top, 0);
        thumb(&mut other, start, top, 40);
        let inventory = read_video(&frame).unwrap();
        let name_at = |row: u32, x: u32| super::super::tooltip::NameLines {
            bullet: Rect::new(
                (start + FIRST_SLOT.0 + SLOT_STEP.0 + x + 18) as f32 - 2.5,
                (top + FIRST_SLOT.1 + row * SLOT_STEP.1 + 15 + 40) as f32 - 2.5,
                5.0, 5.0,
            ),
            unit: 1.0,
            lines: Vec::new(),
            amber: false,
        };
        assert_eq!(hovered_slot(&frame, &inventory, &name_at(0, 15), false), Some(1));
        assert_eq!(hovered_slot(&frame, &inventory, &name_at(1, 15), false), Some(6));
        assert_eq!(hovered_slot(&frame, &inventory, &name_at(2, 15), false), None);
        assert_eq!(hovered_slot(&other, &inventory, &name_at(0, 15), false), None);
        // On the slot's edge, or a little past it: still that slot.
        assert_eq!(hovered_slot(&frame, &inventory, &name_at(0, 2), false), Some(1));
        assert_eq!(hovered_slot(&frame, &inventory, &name_at(1, 32), false), Some(6));
        // The tooltip over the scrollbar: the thumb is taken to be where it was.
        let (covered, _) = window(1, 0, &[(1, [201, 65, 50], None), (6, [201, 65, 50], None)]);
        assert_eq!(hovered_slot(&covered, &inventory, &name_at(1, 15), false), Some(6));
    }

    #[test]
    fn a_scroll_tooltip_points_into_its_slot_on_the_use_tab() {
        let (mut frame, (start, top)) = window(1, 1, &[(1, [220, 180, 60], Some("1")), (6, [220, 180, 60], Some("3"))]);
        thumb(&mut frame, start, top, 0);
        let inventory = read_video(&frame).unwrap();
        assert_eq!(inventory.tab, Some(Tab::Use));
        let name_at = |row: u32| super::super::tooltip::NameLines {
            bullet: Rect::new(
                (start + FIRST_SLOT.0 + SLOT_STEP.0 + 15 + 18) as f32 - 2.5,
                (top + FIRST_SLOT.1 + row * SLOT_STEP.1 + 15 + 40) as f32 - 2.5,
                5.0, 5.0,
            ),
            unit: 1.0,
            lines: Vec::new(),
            amber: false,
        };
        assert_eq!(hovered_slot(&frame, &inventory, &name_at(0), true), Some(1));
        assert_eq!(hovered_slot(&frame, &inventory, &name_at(1), true), Some(6));
        // With the Etc tab open, the Use tab read is not the one pointed into.
        let (mut etc, _) = window(1, 3, &[(1, [220, 180, 60], Some("1")), (6, [220, 180, 60], Some("3"))]);
        thumb(&mut etc, start, top, 0);
        assert_eq!(hovered_slot(&etc, &inventory, &name_at(0), true), None);
    }

    #[test]
    fn the_cursor_over_a_slot_leaves_the_view_the_same() {
        let (mut frame, (start, top)) = window(1, 0, &[(1, [201, 65, 50], None), (6, [40, 160, 60], None)]);
        let mut scrolled = frame.clone();
        thumb(&mut frame, start, top, 0);
        thumb(&mut scrolled, start, top, 40);
        let before = read_video(&frame).unwrap();
        for y in 0..12 {
            for x in 0..8 {
                frame.put_pixel(start + FIRST_SLOT.0 + SLOT_STEP.0 + 10 + x, top + FIRST_SLOT.1 + 10 + y, Rgba([255, 255, 255, 255]));
            }
        }
        let after = read_video(&frame).unwrap();
        assert!(!same_tab(&before, &after));
        assert!(same_view(&before, &after));
        assert!(!same_view(&before, &read_video(&scrolled).unwrap()));
    }

    #[test]
    fn a_window_seen_exactly_reads_the_same_by_either_way() {
        let (frame, _) = window(2, 3, &[(4, [90, 90, 200], Some("5"))]);
        assert_eq!(read_video(&frame), read(&frame));
    }

    #[test]
    fn no_window_no_reading() {
        assert_eq!(read(&Frame::from_pixel(800, 600, Rgba([255, 255, 255, 255]))), None);
    }

    fn tab(colour: u8, count: &str) -> Option<Inventory> {
        read(&window(1, 3, &[(0, [colour, 30, 30], Some(count)), (6, [30, 160, 30], None)]).0)
    }

    #[test]
    fn a_tab_is_checked_once_it_reads_the_same_twice() {
        let mut watch = TabWatch::default();
        assert!(watch.settled(tab(200, "27")).is_none(), "seen once");
        let due = watch.settled(tab(202, "27")).expect("held still, a shade off is the same picture");
        watch.checked(due);
        assert!(watch.settled(tab(200, "27")).is_none(), "already checked");
        assert!(watch.settled(tab(200, "28")).is_none(), "a count changed: seen once");
        assert!(watch.settled(tab(200, "28")).is_some(), "and held");
        assert!(watch.settled(tab(120, "28")).is_none(), "another item in the slot: seen once");
    }

    #[test]
    fn a_tab_not_marked_checked_is_given_again() {
        let mut watch = TabWatch::default();
        watch.settled(tab(200, "27"));
        assert!(watch.settled(tab(200, "27")).is_some());
        assert!(watch.settled(tab(200, "27")).is_some(), "a check was under way, so not marked");
    }

    #[test]
    fn a_closed_inventory_starts_afresh() {
        let mut watch = TabWatch::default();
        watch.settled(tab(200, "27"));
        assert!(watch.settled(None).is_none());
        assert!(watch.settled(tab(200, "27")).is_none(), "opened again: seen once");
    }

    /// Hovered items in saved frames beside the repository (`test-screenshots`, never committed):
    /// prints, for each, the tab read and where its tooltip puts the cursor, in slots.
    #[test]
    #[ignore = "needs local frames"]
    fn local_hover_frames() {
        let root = std::env::var("LEAFLINE_FRAMES").unwrap_or_else(|_| "../../test-screenshots".into());
        let list = std::env::var("LEAFLINE_FRAME_LIST").unwrap_or_default();
        for path in list.split(';').filter(|p| !p.is_empty()) {
            let Ok(image) = image::open(std::path::Path::new(&root).join(path)) else {
                println!("{path}: can't open");
                continue;
            };
            let frame = image.to_rgba8();
            for name in super::super::tooltip::name_lines(&frame) {
                println!("{path}: bullet centre ({:.1}, {:.1}) unit {:.2}", name.bullet.x + name.bullet.w / 2.0, name.bullet.center_y(), name.unit);
            }
            let bag = read(&frame).or_else(|| read_video(&frame));
            let Some(bag) = bag else {
                println!("{path}: no window");
                continue;
            };
            let cell = (bag.window.w / (TOP_LINE + 2 * CORNER) as f32).round();
            let (start, top) = (bag.window.x + CORNER as f32 * cell, bag.window.y);
            for name in super::super::tooltip::name_lines(&frame) {
                let x = ((name.bullet.x + name.bullet.w / 2.0) - start) / cell - FIRST_SLOT.0 as f32;
                let y = (name.bullet.center_y() - top) / cell - FIRST_SLOT.1 as f32;
                println!(
                    "{path}: tab {:?} scroll {:?} cell {cell} unit {:.2} bullet-from-first-slot ({x:.1}, {y:.1}) units -> slot plain {:?} gear {:?}",
                    bag.tab, bag.scroll, name.unit, hovered_slot(&frame, &bag, &name, true), hovered_slot(&frame, &bag, &name, false)
                );
            }
        }
    }
}
