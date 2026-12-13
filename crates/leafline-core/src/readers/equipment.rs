//! The Equipment Inventory window's Equip tab: which slots hold an item and each one's picture,
//! for naming what the character wears. The window is found by the red line under its tabs and
//! checked by the blue-grey ground of its slots. Read from a browser's video as well as a
//! screenshot: each game pixel is the average of the screen pixels it covers.
//!
//! Measured on the game's own screenshots at 2560x1440 (two screen pixels per game pixel,
//! 2026-12-02). Only the slots a level 1 character's window shows are known: Hat, Earring, Cape,
//! Top, Weapon, Shield, Gloves, Bottom and Shoes.

use serde::{Deserialize, Serialize};

use crate::readers::tooltip::{self, NameLines};
use crate::vision::{Frame, Rect};

/// A slot's ground, in game pixels, square.
pub const SIZE: u32 = 31;
/// The red line under the tabs: its length and height, in game pixels.
const LINE: u32 = 168;
const LINE_HEIGHT: u32 = 3;
/// The first slot's ground from the red line's top left, and from one slot to the next.
const FIRST: (u32, u32) = (3, 27);
const STEP: u32 = 33;
/// The Equip tab's middle, from the line's top left (it lies above the line).
const EQUIP_TAB: (u32, u32, u32) = (5, 30, 10);
/// The largest UI size, in screen pixels per game pixel.
const MAX_UNIT: u32 = 4;

/// An empty slot's ground, and the ink of the slot's name drawn on it.
pub const GROUND: [u8; 3] = [180, 199, 214];
const INK: [u8; 3] = [86, 113, 133];

/// The window's slots that Leafline knows the place of.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub enum WornSlot {
    Hat,
    Earring,
    Cape,
    Top,
    Weapon,
    Shield,
    Glove,
    Bottom,
    Shoes,
}

impl WornSlot {
    pub const ALL: [WornSlot; 9] = [
        WornSlot::Hat,
        WornSlot::Earring,
        WornSlot::Cape,
        WornSlot::Top,
        WornSlot::Weapon,
        WornSlot::Shield,
        WornSlot::Glove,
        WornSlot::Bottom,
        WornSlot::Shoes,
    ];

    /// Column and row in the window's grid of slots.
    fn place(self) -> (u32, u32) {
        match self {
            WornSlot::Hat => (2, 0),
            WornSlot::Earring => (3, 1),
            WornSlot::Cape => (0, 2),
            WornSlot::Top => (1, 2),
            WornSlot::Weapon => (3, 2),
            WornSlot::Shield => (4, 2),
            WornSlot::Glove => (0, 3),
            WornSlot::Bottom => (1, 3),
            WornSlot::Shoes => (1, 4),
        }
    }

    /// The item data's slots an item worn here has. An overall is worn in the Top slot.
    pub fn data_slots(self) -> &'static [&'static str] {
        match self {
            WornSlot::Hat => &["Hat"],
            WornSlot::Earring => &["Earring"],
            WornSlot::Cape => &["Cape"],
            WornSlot::Top => &["Top", "Overall"],
            WornSlot::Weapon => &["Weapon"],
            WornSlot::Shield => &["Shield"],
            WornSlot::Glove => &["Glove"],
            WornSlot::Bottom => &["Bottom"],
            WornSlot::Shoes => &["Shoes"],
        }
    }

    /// The window's slot an item of the data's `slot` is worn in.
    pub fn of_data(slot: &str) -> Option<WornSlot> {
        Self::ALL.into_iter().find(|s| s.data_slots().contains(&slot))
    }
}

/// The window's open tab.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EquipTab {
    Equip,
    /// Deco or Beauty: nothing on them is read.
    Other,
}

/// A slot's ground as seen, a colour per game pixel, row by row.
#[derive(Debug, Clone, PartialEq)]
pub struct WornPicture {
    pub pixels: Vec<[u8; 3]>,
}

impl WornPicture {
    pub fn get(&self, x: u32, y: u32) -> [u8; 3] {
        self.pixels[(y * SIZE + x) as usize]
    }

    /// Whether the pixel at `(x, y)` is the slot's own: its ground, or its name on it.
    pub fn background(&self, x: u32, y: u32) -> bool {
        background(self.get(x, y))
    }

    /// Nothing is worn here: the slot shows only its ground and name.
    pub fn empty(&self) -> bool {
        let drawn = self.pixels.iter().filter(|&&p| !background(p)).count();
        drawn * 100 <= self.pixels.len() * 2
    }
}

/// Whether `p` is a slot's ground, its name's ink, or between the two (the ink's soft edge).
pub fn background(p: [u8; 3]) -> bool {
    let p = p.map(f32::from);
    let (g, i) = (GROUND.map(f32::from), INK.map(f32::from));
    let d = [g[0] - i[0], g[1] - i[1], g[2] - i[2]];
    let along = ((0..3).map(|c| (p[c] - i[c]) * d[c]).sum::<f32>() / (0..3).map(|c| d[c] * d[c]).sum::<f32>()).clamp(0.0, 1.0);
    let off: f32 = (0..3).map(|c| (p[c] - (i[c] + along * d[c])).abs()).sum();
    off <= 20.0
}

/// One slot as seen.
#[derive(Debug, Clone, PartialEq)]
pub struct WornSeen {
    pub slot: WornSlot,
    pub picture: WornPicture,
    /// Where its ground is on screen.
    pub at: Rect,
}

impl WornSeen {
    pub fn empty(&self) -> bool {
        self.picture.empty()
    }
}

/// The window as read.
#[derive(Debug, Clone, PartialEq)]
pub struct EquipWindow {
    /// The red line under the tabs, on screen.
    pub line: Rect,
    /// Screen pixels per game pixel.
    pub unit: u32,
    pub tab: EquipTab,
    /// On the Equip tab, each known slot that shows its ground: one hidden under a tooltip or
    /// another window is left out, and so is every slot on another tab.
    pub slots: Vec<WornSeen>,
}

impl EquipWindow {
    pub fn slot(&self, slot: WornSlot) -> Option<&WornSeen> {
        self.slots.iter().find(|s| s.slot == slot)
    }

    /// Whether the screen point `(x, y)` is on `slot`'s ground or within `slack` game pixels of it.
    pub fn near(&self, slot: WornSlot, x: f32, y: f32, slack: u32) -> bool {
        let reach = (slack * self.unit) as f32;
        let at = ground_at(self.line.x as u32, self.line.y as u32, self.unit, slot);
        x >= at.x - reach && y >= at.y - reach && x < at.right() + reach && y < at.bottom() + reach
    }

    /// The known slot whose ground holds the screen point `(x, y)`, seen or not.
    pub fn slot_at(&self, x: f32, y: f32) -> Option<WornSlot> {
        let u = self.unit as f32;
        WornSlot::ALL.into_iter().find(|&slot| {
            let at = ground_at(self.line.x as u32, self.line.y as u32, self.unit, slot);
            x >= at.x - u && y >= at.y - u && x < at.right() + u && y < at.bottom() + u
        })
    }
}

/// `slot`'s ground on screen for the red line's top left at `(left, top)`.
fn ground_at(left: u32, top: u32, unit: u32, slot: WornSlot) -> Rect {
    let (column, row) = slot.place();
    let x = left + (FIRST.0 + STEP * column) * unit;
    let y = top + (FIRST.1 + STEP * row) * unit;
    Rect::new(x as f32, y as f32, (SIZE * unit) as f32, (SIZE * unit) as f32)
}

fn red(frame: &Frame, x: u32, y: u32) -> bool {
    let [r, g, b, _] = frame.get_pixel(x, y).0;
    r >= 140 && g <= 70 && b <= 80 && u32::from(r) >= u32::from(g) + 90
}

/// Finds the Equipment window in `frame` and reads it.
pub fn read(frame: &Frame) -> Option<EquipWindow> {
    let (width, height) = frame.dimensions();
    let shortest = LINE - 4;
    // Rows two apart: the line is at least three pixels tall.
    for y in (0..height).step_by(2) {
        let mut x = 0;
        while x < width {
            if !red(frame, x, y) {
                x += 1;
                continue;
            }
            let start = x;
            while x < width && red(frame, x, y) {
                x += 1;
            }
            if x - start >= shortest
                && let Some(window) = at_line(frame, start, x - start, y)
            {
                return Some(window);
            }
        }
    }
    None
}

/// The window whose red line runs `length` pixels from `(left, y)`, when its slots are where they
/// should be.
fn at_line(frame: &Frame, left: u32, length: u32, y: u32) -> Option<EquipWindow> {
    let unit = (length as f32 / LINE as f32).round() as u32;
    if unit == 0 || unit > MAX_UNIT || length.abs_diff(LINE * unit) > unit + 1 {
        return None;
    }
    let mut top = y;
    while top > 0 && red(frame, left + length / 2, top - 1) {
        top -= 1;
    }
    let tall = (top..frame.height()).take_while(|&row| red(frame, left + length / 2, row)).count() as u32;
    if tall.abs_diff(LINE_HEIGHT * unit) > unit + 1 {
        return None;
    }
    // A video blurs the line's ends by a pixel: line the slots up by their ground.
    let shifts = [0i32, -1, 1];
    let (left, top, seen) = shifts
        .iter()
        .flat_map(|&dx| shifts.iter().map(move |&dy| (dx, dy)))
        .filter_map(|(dx, dy)| {
            let (l, t) = (left.checked_add_signed(dx)?, top.checked_add_signed(dy)?);
            Some((l, t, grounds(frame, l, t, unit)))
        })
        .max_by_key(|(_, _, seen)| seen.iter().map(|(_, ring)| *ring).sum::<u32>())?;
    // Most known slots show their ground somewhere along their edge; a tooltip may hide some.
    let showing: Vec<WornSlot> = seen.iter().filter(|(_, ring)| *ring * 100 >= RING * 40).map(|(s, _)| *s).collect();
    if showing.len() < 3 {
        return None;
    }
    let line = Rect::new(left as f32, top as f32, (LINE * unit) as f32, (LINE_HEIGHT * unit) as f32);
    let tab = if equip_tab(frame, left, top, unit) { EquipTab::Equip } else { EquipTab::Other };
    let slots = if tab == EquipTab::Equip {
        showing
            .into_iter()
            .map(|slot| {
                let at = ground_at(left, top, unit, slot);
                WornSeen { slot, picture: picture(frame, &at, unit), at }
            })
            .collect()
    } else {
        Vec::new()
    };
    Some(EquipWindow { line, unit, tab, slots })
}

/// Game pixels around the inside edge of a slot's ground.
const RING: u32 = 4 * (SIZE - 1);

fn ring() -> impl Iterator<Item = (u32, u32)> {
    (0..SIZE - 1).flat_map(|i| [(i, 0), (SIZE - 1, i), (SIZE - 1 - i, SIZE - 1), (0, SIZE - 1 - i)])
}

/// Per known slot, how many game pixels around the inside edge of its ground look like ground.
fn grounds(frame: &Frame, left: u32, top: u32, unit: u32) -> Vec<(WornSlot, u32)> {
    WornSlot::ALL
        .into_iter()
        .map(|slot| {
            let at = ground_at(left, top, unit, slot);
            let ring = ring()
                .filter(|&(x, y)| sample(frame, &at, unit, x, y).is_some_and(|p| (0..3).map(|c| u32::from(p[c].abs_diff(GROUND[c]))).sum::<u32>() <= 24))
                .count() as u32;
            (slot, ring)
        })
        .collect()
}

/// The Equip tab is the one picked: drawn pink.
fn equip_tab(frame: &Frame, left: u32, top: u32, unit: u32) -> bool {
    let Some(y) = top.checked_sub(EQUIP_TAB.2 * unit) else { return false };
    let xs = (left + EQUIP_TAB.0 * unit)..(left + EQUIP_TAB.1 * unit).min(frame.width());
    let all = xs.len().max(1);
    let pink = xs
        .filter(|&x| {
            let [r, g, b, _] = frame.get_pixel(x, y).0;
            r >= 170 && u32::from(r) >= u32::from(g) + 30 && u32::from(r) >= u32::from(b) + 20
        })
        .count();
    pink * 100 >= all * 35
}

/// The game pixel `(x, y)` of the ground at `at`: the average of the screen pixels it covers.
fn sample(frame: &Frame, at: &Rect, unit: u32, x: u32, y: u32) -> Option<[u8; 3]> {
    let (sx, sy) = (at.x as u32 + x * unit, at.y as u32 + y * unit);
    if sx + unit > frame.width() || sy + unit > frame.height() {
        return None;
    }
    let mut sum = [0u32; 3];
    for py in sy..sy + unit {
        for px in sx..sx + unit {
            let p = frame.get_pixel(px, py).0;
            for c in 0..3 {
                sum[c] += u32::from(p[c]);
            }
        }
    }
    let n = unit * unit;
    Some(sum.map(|s| ((s + n / 2) / n) as u8))
}

fn picture(frame: &Frame, at: &Rect, unit: u32) -> WornPicture {
    let pixels = (0..SIZE * SIZE).map(|i| sample(frame, at, unit, i % SIZE, i / SIZE).unwrap_or(GROUND)).collect();
    WornPicture { pixels }
}


/// How far, in game pixels, the pointer worked out from a tooltip may lie from the slot.
const WORN_REACH: u32 = 16;

/// Follows the Equipment window: its last read, how many reads in a row showed it the same, and
/// what was last handed over.
#[derive(Debug, Default)]
pub struct WornWatch {
    last: Option<EquipWindow>,
    same: u32,
    handed: Option<EquipWindow>,
}

impl WornWatch {
    /// The window as the last read found it, settled or not.
    pub fn last(&self) -> Option<&EquipWindow> {
        self.last.as_ref()
    }

    /// Where the window stands for the page: closed (empty), `reading` or `done`.
    pub fn view(&self) -> &'static str {
        match (&self.last, &self.handed) {
            (None, _) => "",
            (Some(last), Some(handed)) if same_worn(last, handed) => "done",
            _ => "reading",
        }
    }

    /// The window to hand over, once it has shown the same twice and differs from the last handed.
    pub fn settled(&mut self, now: Option<EquipWindow>) -> Option<EquipWindow> {
        let now = now.filter(|w| w.tab == EquipTab::Equip);
        // Opened again, it is handed over again: the character or the build may have changed.
        if now.is_none() {
            self.handed = None;
        }
        match (&self.last, &now) {
            (Some(last), Some(now)) if same_worn(last, now) => self.same += 1,
            _ => self.same = 0,
        }
        self.last = now;
        let window = self.last.as_ref().filter(|_| self.same >= 1)?;
        if self.handed.as_ref().is_some_and(|handed| same_worn(handed, window)) {
            return None;
        }
        self.handed = Some(window.clone());
        Some(window.clone())
    }
}

/// Two reads of the window show the same: every slot filled or empty alike, and its picture alike
/// within a video's noise.
pub fn same_worn(a: &EquipWindow, b: &EquipWindow) -> bool {
    a.slots.len() == b.slots.len()
        && a.slots.iter().zip(&b.slots).all(|(x, y)| {
            x.slot == y.slot
                && x.empty() == y.empty()
                && {
                    let total: u32 = x.picture.pixels.iter().zip(&y.picture.pixels)
                        .map(|(p, q)| p.iter().zip(q).map(|(a, b)| u32::from(a.abs_diff(*b))).sum::<u32>())
                        .sum();
                    total as f32 / (x.picture.pixels.len().max(1) * 3) as f32 <= 6.0
                }
        })
}


/// Whether a tooltip is of what's worn in `slot`, the item's own kind of slot: the cursor, a
/// fixed way from the tooltip's name bullet, is on or by it. The working out is rough (a pointer
/// held with its tip at a slot's edge lands outside it), so the item says which slot and the
/// place only that the hover is the window's. A tooltip pushed in by the frame's edge doesn't say.
pub fn hovered_worn_slot(frame: &Frame, window: &EquipWindow, name: &NameLines, slot: WornSlot) -> bool {
    let unit = window.unit as f32;
    if (name.unit - unit).abs() > 0.45
        || name.bullet.x + 239.0 * unit >= frame.width() as f32
        || tooltip::stat_lines(frame, name).last().is_some_and(|line| line.bottom() + 18.0 * unit >= frame.height() as f32)
    {
        return false;
    }
    window.near(slot, name.bullet.x + name.bullet.w / 2.0 - 18.0 * unit, name.bullet.center_y() - 40.0 * unit, WORN_REACH)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    /// A hand-made window: the red line, the picked Equip tab and the known slots' ground, one
    /// holding a made-up item, at `unit` screen pixels per game pixel.
    fn window(unit: u32, filled: Option<WornSlot>) -> Frame {
        let mut frame = Frame::from_pixel(400 * unit, 260 * unit, Rgba([245, 246, 248, 255]));
        let (left, top) = (20 * unit, 40 * unit);
        let mut fill = |x: u32, y: u32, w: u32, h: u32, c: [u8; 3]| {
            for py in y..y + h {
                for px in x..x + w {
                    frame.put_pixel(px, py, Rgba([c[0], c[1], c[2], 255]));
                }
            }
        };
        fill(left, top, LINE * unit, LINE_HEIGHT * unit, [200, 0, 0]);
        fill(left + 2 * unit, top - 30 * unit, 32 * unit, 28 * unit, [240, 205, 210]);
        for slot in WornSlot::ALL {
            let at = ground_at(left, top, unit, slot);
            fill(at.x as u32, at.y as u32, SIZE * unit, SIZE * unit, GROUND);
            if Some(slot) == filled {
                fill(at.x as u32 + 8 * unit, at.y as u32 + 6 * unit, 14 * unit, 18 * unit, [200, 60, 40]);
            }
        }
        frame
    }

    #[test]
    fn finds_the_window_and_which_slots_hold_something() {
        for unit in [1, 2, 3] {
            let read = read(&window(unit, Some(WornSlot::Top))).expect("the window");
            assert_eq!((read.unit, read.tab, read.slots.len()), (unit, EquipTab::Equip, 9));
            let filled: Vec<WornSlot> = read.slots.iter().filter(|s| !s.empty()).map(|s| s.slot).collect();
            assert_eq!(filled, vec![WornSlot::Top]);
            let top = read.slot(WornSlot::Top).unwrap();
            assert_eq!(top.picture.get(15, 15), [200, 60, 40]);
            assert_eq!(read.slot_at(top.at.x + 2.0, top.at.y + 2.0), Some(WornSlot::Top));
            assert!(read.near(WornSlot::Top, top.at.x - 10.0 * unit as f32, top.at.y + 2.0, 16));
            assert!(!read.near(WornSlot::Top, top.at.x - 20.0 * unit as f32, top.at.y + 2.0, 16));
        }
    }

    #[test]
    fn another_tab_reads_no_slots() {
        let mut frame = window(2, Some(WornSlot::Hat));
        for y in 0..80 {
            for x in 0..200 {
                if frame.get_pixel(x, y).0[1] == 205 {
                    frame.put_pixel(x, y, Rgba([150, 150, 150, 255]));
                }
            }
        }
        let read = read(&frame).expect("the window");
        assert_eq!((read.tab, read.slots.len()), (EquipTab::Other, 0));
    }

    #[test]
    fn a_slot_s_name_is_its_own_ground() {
        assert!(background(GROUND));
        assert!(background(INK));
        assert!(background([133, 156, 173]));
        assert!(!background([200, 60, 40]));
        assert!(!background([250, 250, 250]));
    }
}
