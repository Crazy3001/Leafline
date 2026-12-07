//! The quick-slot bar: how many of each item sits on its slots, and what each looks like, so the
//! session can count the potions drunk without the player typing them, and name them by picture.
//!
//! The bar is found by its frame: a white line along its top, 141 font pixels long, with white
//! edges down both sides. The slots stand in rows of four at fixed steps from that line. The
//! player can add rows above the first two (keys 1 to 4 over Shift, Ins, Home, Page Up), which
//! moves the top line up; the bottom stays put, so the edges' length tells how many rows there are.
//!
//! The bar is read on its own grid of font pixels, whatever the UI size (window height / 768 at
//! Default Ratio, whole steps at Ideal), lined up where its frame comes out whitest; and the
//! counts from a copy of that grid with their fill and outline made pure again, as the inventory
//! is read through a video. A count read otherwise when taken more loosely isn't known.
//!
//! Seen at 2560 x 1440 (Default Ratio and Ideal, the game's own JPEG screenshots too), 1920 x 1080
//! and 1366 x 768. Not yet seen through a browser's screen share.

use serde::Serialize;

use super::counts;
use super::ui::sample;
use crate::vision::{Frame, Rect};

/// Slots numbered so the first two rows keep the numbers they always had: 0 to 3 the row of
/// Shift, Ins, Home and Page Up, 4 to 7 the bottom row (Ctrl, Del, End, Page Down), then each row
/// added above: 8 to 11 the row of keys 1 to 4, 12 to 15 the one over it.
pub const SLOTS: usize = 16;
const COLUMNS: u32 = 4;
const MAX_ROWS: u32 = SLOTS as u32 / COLUMNS;

/// The white line along the top of the bar, in font pixels.
const TOP_LINE: u32 = 141;
/// The frame's left edge stands this far left of where the top line starts (its corner is cut);
/// the right edge as far right of where it ends, less one.
const CORNER: u32 = 3;
/// The grid's width: the left edge to the right edge.
const WIDTH: u32 = TOP_LINE + 2 * CORNER;
/// The edges start this far below the top line, and with two rows end this far below it.
const EDGE_FROM: u32 = 6;
const EDGE_TWO_ROWS: u32 = 72;
/// Each row added puts the top line this much higher.
const ROW_STEP: u32 = 34;
const COLUMN_STEP: u32 = 35;
/// A slot's square on the grid, from the left edge and the top line, and its side.
const FIRST_SLOT: (u32, u32) = (6, 6);
pub const SLOT_SIZE: u32 = 30;
/// Where a slot's count starts, from the slot's corner.
const COUNT_AT: (u32, u32) = (0, 20);
/// Font pixels that sizes are looked for between: under 1 is a window smaller than 768 high.
const SCALES: (f32, f32) = (0.9, 4.2);
/// White as drawn, and as a video or a JPEG gives it back.
const WHITE: u8 = 170;

/// What the bar shows.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickSlots {
    /// The slots holding something, in slot order.
    pub slots: Vec<QuickSlot>,
    /// How many rows the bar has.
    pub rows: u32,
    /// The bar in the window.
    pub panel: Rect,
    /// Window pixels to a font pixel.
    pub scale: f32,
}

/// One slot holding something.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickSlot {
    /// See [`SLOTS`].
    pub index: u32,
    /// The count it shows, `None` with none (a skill, an emote) or one not read for sure.
    pub count: Option<u32>,
    /// A count was seen but read two ways.
    pub count_unsure: bool,
    /// Its square, one pixel to a font pixel: for naming the item by its picture.
    #[serde(skip)]
    pub picture: SlotPicture,
}

/// A slot's square on the grid, each font pixel's colour, and which are covered by the count or
/// the key's name rather than the item.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SlotPicture {
    pub pixels: Vec<[u8; 3]>,
    pub hidden: Vec<bool>,
}

impl QuickSlots {
    /// The count on each slot by its number.
    pub fn counts(&self) -> [Option<u32>; SLOTS] {
        let mut counts = [None; SLOTS];
        for slot in &self.slots {
            counts[slot.index as usize] = slot.count;
        }
        counts
    }
}

/// Blocks a slot's picture is cut into each way for its [`Look`].
const LOOK_BLOCKS: u32 = 6;
const LOOK_BLOCK: u32 = SLOT_SIZE / LOOK_BLOCKS;
/// Of a block's pixels, how many must be the item's (not under the count or the key name) for
/// its colour to count.
const LOOK_SHOWN: usize = 8;
/// Two looks this close (mean difference per channel, out of 255) are the same item.
pub const SAME_LOOK: f32 = 14.0;

/// What an item on a slot looks like, roughly: each block's mean colour, `None` where the count or
/// the key name covers it. Enough to tell one item from another as it moves between slots, and
/// to match against item pictures.
#[derive(Debug, Clone, Default, PartialEq, Serialize, serde::Deserialize)]
pub struct Look(pub Vec<Option<[u8; 3]>>);

impl SlotPicture {
    pub fn look(&self) -> Look {
        let mut blocks = Vec::with_capacity((LOOK_BLOCKS * LOOK_BLOCKS) as usize);
        for by in 0..LOOK_BLOCKS {
            for bx in 0..LOOK_BLOCKS {
                let (mut sum, mut n) = ([0u32; 3], 0usize);
                for y in by * LOOK_BLOCK..(by + 1) * LOOK_BLOCK {
                    for x in bx * LOOK_BLOCK..(bx + 1) * LOOK_BLOCK {
                        let i = (y * SLOT_SIZE + x) as usize;
                        if self.hidden.get(i).copied().unwrap_or(true) {
                            continue;
                        }
                        let Some(p) = self.pixels.get(i) else { continue };
                        for (s, c) in sum.iter_mut().zip(p) {
                            *s += u32::from(*c);
                        }
                        n += 1;
                    }
                }
                blocks.push((n >= LOOK_SHOWN).then(|| sum.map(|s| (s / n as u32) as u8)));
            }
        }
        Look(blocks)
    }

    /// As base64, for the website's worker to hand it on: the pixels' colours, then which are hidden.
    pub fn encode(&self) -> String {
        use base64::Engine;
        let mut bytes: Vec<u8> = self.pixels.iter().flatten().copied().collect();
        bytes.extend(self.hidden.iter().map(|&h| u8::from(h)));
        base64::engine::general_purpose::STANDARD.encode(bytes)
    }

    /// Back from [`SlotPicture::encode`]; `None` when it isn't one.
    pub fn decode(text: &str) -> Option<Self> {
        use base64::Engine;
        let cells = (SLOT_SIZE * SLOT_SIZE) as usize;
        let bytes = base64::engine::general_purpose::STANDARD.decode(text).ok()?;
        if bytes.len() != cells * 4 {
            return None;
        }
        let (colours, hidden) = bytes.split_at(cells * 3);
        Some(Self { pixels: colours.chunks(3).map(|c| [c[0], c[1], c[2]]).collect(), hidden: hidden.iter().map(|&h| h != 0).collect() })
    }
}

/// A picture scoring above this (see [`picture_scores`]) isn't what the slot shows. Tried on real
/// bars at three UI sizes: the item's own picture scored 2–20, the next best 24 and up.
const NAMED_WITHIN: f32 = 25.0;
/// Pictures scoring this close to the best are drawn alike: any of them could be it.
const ALIKE_WITHIN: f32 = 1.5;
/// The best must beat every picture not drawn alike by this much, or it's a guess.
const CLEAR_BY: f32 = 12.0;

/// The items a slot's picture is, best first (more than one when they are drawn alike), or `None`
/// when no picture fits clearly enough to say.
pub fn name_picture(picture: &SlotPicture, pictures: &[(u32, &image::RgbaImage)]) -> Option<Vec<u32>> {
    let scores = picture_scores(picture, pictures);
    let &(best, _) = scores.first()?;
    if best > NAMED_WITHIN {
        return None;
    }
    let alike: Vec<u32> = scores.iter().take_while(|(s, _)| *s <= best + ALIKE_WITHIN).map(|&(_, id)| id).collect();
    let next = scores.get(alike.len()).map(|&(s, _)| s);
    next.is_none_or(|next| next >= best + CLEAR_BY).then_some(alike)
}

/// How far each item picture is from what a slot shows, closest first, as (mean difference per
/// channel, item). Each picture is laid where it fits best, comparing only its own pixels (the
/// slot's ground differs from bar to bar) where the count and key name don't cover them.
pub fn picture_scores(picture: &SlotPicture, pictures: &[(u32, &image::RgbaImage)]) -> Vec<(f32, u32)> {
    const SHIFT: i32 = 4;
    let mut scored: Vec<(f32, u32)> = pictures
        .iter()
        .filter_map(|&(id, icon)| {
            let solid: Vec<(i32, i32, [u8; 3])> = icon
                .enumerate_pixels()
                .filter(|(_, _, p)| p.0[3] >= 200)
                .map(|(x, y, p)| (x as i32, y as i32, [p.0[0], p.0[1], p.0[2]]))
                .collect();
            if solid.len() < 40 {
                return None;
            }
            let (w, h) = (icon.width() as i32, icon.height() as i32);
            let side = SLOT_SIZE as i32;
            let mut best: Option<f32> = None;
            for dx in -SHIFT..=(side - w + SHIFT).max(-SHIFT) {
                for dy in -SHIFT..=(side - h + SHIFT).max(-SHIFT) {
                    let (mut total, mut n) = (0u32, 0usize);
                    for &(x, y, p) in &solid {
                        let (sx, sy) = (x + dx, y + dy);
                        if sx < 0 || sy < 0 || sx >= side || sy >= side {
                            continue;
                        }
                        let i = (sy * side + sx) as usize;
                        if picture.hidden[i] {
                            continue;
                        }
                        total += picture.pixels[i].iter().zip(p).map(|(a, b)| u32::from(a.abs_diff(b))).sum::<u32>();
                        n += 1;
                    }
                    // Most of the picture must be seen, or a corner of it could fit anywhere.
                    if n * 3 < solid.len() {
                        continue;
                    }
                    let score = total as f32 / (3 * n) as f32;
                    best = Some(best.map_or(score, |b: f32| b.min(score)));
                }
            }
            best.map(|b| (b, id))
        })
        .collect();
    scored.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    scored
}

impl Look {
    /// The mean difference per channel over the blocks both show, or `None` when they share too
    /// few to say.
    pub fn distance(&self, other: &Look) -> Option<f32> {
        let (mut total, mut n) = (0u32, 0u32);
        for (a, b) in self.0.iter().zip(&other.0) {
            let (Some(a), Some(b)) = (a, b) else { continue };
            total += a.iter().zip(b).map(|(a, b)| u32::from(a.abs_diff(*b))).sum::<u32>();
            n += 3;
        }
        (n >= 3 * 12).then(|| total as f32 / n as f32)
    }

    pub fn same(&self, other: &Look) -> bool {
        self.distance(other).is_some_and(|d| d <= SAME_LOOK)
    }
}

/// The slot numbered `index`'s row from the top on a bar of `rows`, and its column.
fn place(index: u32, rows: u32) -> Option<(u32, u32)> {
    let (from_bottom, column) = match index / COLUMNS {
        0 => (1, index % COLUMNS),
        1 => (0, index % COLUMNS),
        n => (n, index % COLUMNS),
    };
    (from_bottom < rows).then(|| (rows - 1 - from_bottom, column))
}

/// Reads the bar, or `None` when it can't be found.
pub fn read(frame: &Frame) -> Option<QuickSlots> {
    candidates(frame).into_iter().find_map(|(start, top, length)| read_at(frame, start, top, length))
}

/// Light runs as long as the top line at some size, low in the window: where each starts, its
/// row, and its length. Lowest first, where the game keeps the bar.
fn candidates(frame: &Frame) -> Vec<(u32, u32, u32)> {
    let (width, height) = (frame.width(), frame.height());
    let (shortest, longest) = ((TOP_LINE as f32 * SCALES.0) as u32, (TOP_LINE as f32 * SCALES.1) as u32 + 4);
    let light = |x: u32, y: u32| line_pixel(frame, x, y);
    let mut found = Vec::new();
    for y in (height / 3..height.saturating_sub(2)).rev() {
        let mut x = width / 4;
        while x < width {
            if !light(x, y) {
                x += 1;
                continue;
            }
            let start = x;
            // A video's blocks can dull a pixel of it: one gap doesn't end it.
            let mut end = x;
            while x < width && (light(x, y) || (x + 1 < width && light(x + 1, y))) {
                if light(x, y) {
                    end = x + 1;
                }
                x += 1;
            }
            let length = end - start;
            // A line drawn over two window rows shows on both: the upper is the one.
            if (shortest..=longest).contains(&length) && !(y > 0 && run_at(frame, start, y - 1, length)) {
                found.push((start, y, length));
            }
        }
    }
    found
}

/// Whether the row above holds the same run, give or take a pixel at its ends.
fn run_at(frame: &Frame, start: u32, y: u32, length: u32) -> bool {
    let light = |x: u32| x < frame.width() && line_pixel(frame, x, y);
    let lit = (start + 1..start + length.saturating_sub(1)).filter(|&x| light(x)).count() as u32;
    lit * 10 >= length.saturating_sub(2) * 9
}

/// Whether `(x, y)` could be the top line's: light, with the bar's dark a pixel or two below
/// (blur or a video's scaling greys the line, but not that step).
fn line_pixel(frame: &Frame, x: u32, y: u32) -> bool {
    // Straight into the picture's bytes: this is asked of most pixels in the lower frame.
    let raw = frame.as_raw();
    let at = (y as usize * frame.width() as usize + x as usize) * 4;
    let low = |at: usize| raw[at].min(raw[at + 1]).min(raw[at + 2]);
    let here = low(at);
    if here < WHITE {
        return false;
    }
    let row = frame.width() as usize * 4;
    u16::from(low(at + row).min(low(at + 2 * row))) + 50 <= u16::from(here)
}

/// A font pixel at `(gx, gy)` of a grid whose left edge's top corner is at `(x, y)`, `scale`
/// window pixels to a font pixel: its middle, sampled.
fn at(frame: &Frame, (x, y, scale): (f32, f32, f32), gx: f32, gy: f32) -> [u8; 3] {
    let p = sample(frame, x + (gx + 0.5) * scale, y + (gy + 0.5) * scale).0;
    [p[0], p[1], p[2]]
}

fn brightness(p: [u8; 3]) -> u32 {
    p.iter().map(|&c| u32::from(c)).sum()
}

/// How far the edges run down the grid at `place`, in font pixels: as far as both stay white.
fn edge_length(frame: &Frame, place: (f32, f32, f32)) -> u32 {
    let white = |gx: u32, gy: u32| at(frame, place, gx as f32, gy as f32).iter().all(|&c| c >= WHITE + 5);
    let limit = ((frame.height() as f32 - place.1) / place.2) as u32;
    let mut gy = EDGE_FROM;
    // A pixel or two lost to a cursor or a video's noise doesn't end it.
    let mut misses = 0;
    while gy < limit.min(EDGE_TWO_ROWS + ROW_STEP * (MAX_ROWS - 2) + 4) {
        if white(0, gy) && white(WIDTH - 1, gy) {
            misses = 0;
        } else {
            misses += 1;
            if misses > 2 {
                return gy - misses;
            }
        }
        gy += 1;
    }
    gy - misses
}

/// How white the frame comes out on the grid at `place`: its top line and both edges down to
/// the two rows' end, less the dark just inside them.
fn whiteness(frame: &Frame, place: (f32, f32, f32)) -> i64 {
    let b = |gx: u32, gy: u32| i64::from(brightness(at(frame, place, gx as f32, gy as f32)));
    let line: i64 = (CORNER + 1..CORNER + TOP_LINE - 1).map(|gx| b(gx, 0) - b(gx, 1) / 2).sum();
    let edges: i64 = (EDGE_FROM + 2..EDGE_TWO_ROWS - 4).map(|gy| b(0, gy) + b(WIDTH - 1, gy) - b(1, gy) / 2 - b(WIDTH - 2, gy) / 2).sum();
    line + edges
}

/// Whether a white edge runs down from the top line's left end, as the bar's does: a quick look
/// at the size the run suggests, before the search for the exact size and place. Most light runs
/// of the right length in a lit scene are no bar, and the search is dear. The edge is lenient to
/// a pixel or two of blur and to a size a little off, and to a few rows lost to a video.
fn has_left_edge(frame: &Frame, start: u32, top: u32, scale: f32) -> bool {
    let x0 = start as f32 - CORNER as f32 * scale + 0.5 * scale;
    let tolerance = 1.25 * scale + 1.0;
    let (from, to) = ((x0 - tolerance).floor().max(0.0) as u32, ((x0 + tolerance).ceil() as u32).min(frame.width().saturating_sub(1)));
    let (mut rows, mut hits) = (0u32, 0u32);
    for gy in (EDGE_FROM + 2..EDGE_TWO_ROWS - 4).step_by(4) {
        let y = (top as f32 + (gy as f32 + 0.5) * scale) as u32;
        if y >= frame.height() {
            return false;
        }
        rows += 1;
        hits += u32::from((from..=to).any(|x| frame.get_pixel(x, y).0[..3].iter().all(|&c| c >= WHITE + 5)));
    }
    hits * 10 >= rows * 7
}

fn read_at(frame: &Frame, start: u32, top: u32, length: u32) -> Option<QuickSlots> {
    // The run is the line give or take a pixel of blur at each end.
    let rough = length as f32 / TOP_LINE as f32;
    if !has_left_edge(frame, start, top, rough) {
        return None;
    }
    let fits = |scale: f32| {
        let (x, y) = (start as f32 - CORNER as f32 * scale, top as f32);
        x >= 0.0 && x + WIDTH as f32 * scale <= frame.width() as f32 && y + (EDGE_TWO_ROWS as f32 + 4.0) * scale <= frame.height() as f32
    };
    // The size first, by the edges (sampled at whole pixels the right edge finds it best), then
    // where the grid lines up.
    let mut best: Option<(i64, (f32, f32, f32))> = None;
    for step in -12..=12 {
        let scale = rough * (1.0 + step as f32 * 0.0025);
        if !fits(scale) {
            continue;
        }
        for dx in -4..=4 {
            for dy in -2..=2 {
                let place = (start as f32 - CORNER as f32 * scale + dx as f32 * 0.25 * scale.min(2.0), top as f32 + dy as f32 * 0.25 * scale.min(2.0), scale);
                let score = whiteness(frame, place);
                if best.is_none_or(|(s, _)| score > s) {
                    best = Some((score, place));
                }
            }
        }
    }
    let (_, place) = best?;
    // The frame must be there: the line and both edges white, and dark within.
    let white = |gx: u32, gy: u32| at(frame, place, gx as f32, gy as f32).iter().all(|&c| c >= WHITE + 5);
    let line = (CORNER + 1..CORNER + TOP_LINE - 1).filter(|&gx| white(gx, 0)).count() as u32;
    if line * 10 < (TOP_LINE - 2) * 9 {
        return None;
    }
    let length = edge_length(frame, place);
    if length + 6 < EDGE_TWO_ROWS {
        return None;
    }
    let added = (length as f32 - EDGE_TWO_ROWS as f32) / ROW_STEP as f32;
    let rows = 2 + added.round().max(0.0) as u32;
    if (added - added.round()).abs() > 0.25 || rows > MAX_ROWS {
        return None;
    }
    let height = EDGE_TWO_ROWS + 2 + (rows - 2) * ROW_STEP;
    // Between the slots the bar is dark grey: a white window it isn't.
    let dark = |gx: u32, gy: u32| brightness(at(frame, place, gx as f32, gy as f32)) < 3 * 150;
    // Each gap between columns, and between rows, at a slot's middle.
    let mut gaps = (0, 0);
    for row in 0..rows {
        for column in 0..COLUMNS {
            let (x0, y0) = (FIRST_SLOT.0 + column * COLUMN_STEP, FIRST_SLOT.1 + row * ROW_STEP);
            let beside = (column + 1 < COLUMNS).then(|| dark(x0 + SLOT_SIZE + 1, y0 + SLOT_SIZE / 2));
            let below = (row + 1 < rows).then(|| dark(x0 + SLOT_SIZE / 2, y0 + SLOT_SIZE + 1));
            for gap in [beside, below].into_iter().flatten() {
                gaps = (gaps.0 + u32::from(gap), gaps.1 + 1);
            }
        }
    }
    if gaps.0 * 4 < gaps.1 * 3 {
        return None;
    }

    let grid = Frame::from_fn(WIDTH, height, |gx, gy| {
        let [r, g, b] = at(frame, place, gx as f32, gy as f32);
        image::Rgba([r, g, b, 255])
    });
    let mut slots = Vec::new();
    for index in 0..(rows * COLUMNS) {
        let Some((row, column)) = place_on(index, rows) else { continue };
        let (x0, y0) = (FIRST_SLOT.0 + column * COLUMN_STEP, FIRST_SLOT.1 + row * ROW_STEP);
        // Sharp digits fit the strict look, and the loose one must agree. A blurred window's
        // (a UI Size between whole steps, the game's smoothing) may fit only the loose look:
        // that's taken when no other digit comes close.
        let (strict, loose) = (count_in(frame, place, (x0, y0), false), count_in(frame, place, (x0, y0), true));
        let (count, unsure) = match (strict, loose) {
            (Some(s), l) => (Some(s), l.map(|l| l.value) != Some(s.value)),
            (None, Some(l)) => (Some(l), l.margin < 4 * WHOLE),
            (None, None) => (None, false),
        };
        let mut picture = SlotPicture::default();
        for y in 0..SLOT_SIZE {
            for x in 0..SLOT_SIZE {
                let px = grid.get_pixel(x0 + x, y0 + y).0;
                picture.pixels.push([px[0], px[1], px[2]]);
                let near_count = count.is_some_and(|c| {
                    x0 + x + 1 > c.left && x0 + x < c.right + 1 && y + 2 > COUNT_AT.1 && y < COUNT_AT.1 + counts::DIGIT_ROWS + 1
                });
                picture.hidden.push(near_count || key_name(x, y));
            }
        }
        if count.is_none() && empty(&picture) {
            continue;
        }
        slots.push(QuickSlot {
            index,
            count: count.filter(|_| !unsure).map(|c| c.value),
            count_unsure: count.is_some() && unsure,
            picture,
        });
    }
    slots.sort_by_key(|s| s.index);
    let (x, y, scale) = place;
    let panel = Rect::new(x, y, WIDTH as f32 * scale, height as f32 * scale);
    Some(QuickSlots { slots, rows, panel, scale })
}

/// The count in the slot whose top left is at `(x0, y0)` of the grid at `place`. A scaled or
/// blurred window draws the digits' font pixels off the grid's middles by up to half a pixel, so
/// it's read at a few shifts and the best fit kept. `loose` takes paler ink and greyer outlines,
/// and more of them wrong.
fn count_in(frame: &Frame, (x, y, scale): (f32, f32, f32), (x0, y0): (u32, u32), loose: bool) -> Option<SlotCount> {
    const MARGIN: (u32, u32) = (2, 3);
    let fit = if loose { Fit { ink: 140, outline: 110, errors: 5 * WHOLE } } else { Fit { ink: 180, outline: 70, errors: 2 * WHOLE } };
    let mut best: Option<SlotCount> = None;
    for sx in -2..=2 {
        for sy in -2..=2 {
            let (ox, oy) = (x + sx as f32 * 0.25 * scale, y + sy as f32 * 0.25 * scale);
            let (left, top) = (x0 + COUNT_AT.0 - MARGIN.0, y0 + COUNT_AT.1 - MARGIN.1);
            let patch = Frame::from_fn(SLOT_SIZE - COUNT_AT.0 + 2 * MARGIN.0, counts::DIGIT_ROWS + 2 * MARGIN.1 + 2, |px, py| {
                let p = at(frame, (ox, oy, scale), (left + px) as f32, (top + py) as f32);
                // The ink is white or pale blue: halfway between its dullest channel and its
                // brightest (an orange or a red isn't light that way). The outline is black, so
                // its brightest.
                let (low, high) = (p.iter().copied().min().unwrap_or(0), p.iter().copied().max().unwrap_or(0));
                image::Rgba([((u16::from(low) + u16::from(high)) / 2) as u8, high, 0, 255])
            });
            let Some(read) = read_count(&patch, MARGIN.0, MARGIN.1, patch.width() - MARGIN.0, fit) else { continue };
            let better = best.is_none_or(|b| (read.digits, std::cmp::Reverse(read.missed)) > (b.digits, std::cmp::Reverse(b.missed)));
            if better {
                best = Some(SlotCount { left: read.left + left, right: read.right + left, ..read });
            }
        }
    }
    best
}

/// A pixel wholly wrong, in the units misses are counted in: a pixel part way wrong counts part.
const WHOLE: u32 = 16;

/// What a count's pixels must be: ink no duller than `ink`, outline no brighter than `outline`
/// (each eased over a ramp rather than cut), and how many pixels' worth may miss.
#[derive(Clone, Copy)]
struct Fit {
    ink: u8,
    outline: u8,
    errors: u32,
}

/// The count digits' ink, as the game draws them one pixel to a font pixel: each is outlined in
/// black all round, along the rows and columns.
const DIGITS: [[&str; 9]; 10] = [
    [".####.", "#....#", "#....#", "#....#", "#....#", "#....#", "#....#", "#....#", ".####."],
    ["..#", "###", "..#", "..#", "..#", "..#", "..#", "..#", "..#"],
    [".####.", "#....#", ".....#", ".....#", "....#.", "..##..", ".#....", "#.....", "######"],
    [".####.", "#....#", ".....#", ".....#", "..###.", ".....#", ".....#", "#....#", ".####."],
    ["....#.", "...##.", "..#.#.", ".#..#.", "#...#.", "######", "....#.", "....#.", "....#."],
    ["######", "#.....", "#.....", "#####.", ".....#", ".....#", ".....#", "#....#", ".####."],
    ["..###.", ".#....", "#.....", "#####.", "#....#", "#....#", "#....#", "#....#", ".####."],
    ["######", ".....#", "....#.", "....#.", "...#..", "...#..", "..#...", "..#...", ".#...."],
    [".####.", "#....#", "#....#", "#....#", ".####.", "#....#", "#....#", "#....#", ".####."],
    [".####.", "#....#", "#....#", "#....#", "#....#", ".#####", ".....#", ".....#", ".####."],
];

/// A count read from a slot: its value and the grid columns it covers, outline included.
#[derive(Debug, Clone, Copy, PartialEq)]
struct SlotCount {
    value: u32,
    left: u32,
    right: u32,
    digits: u32,
    missed: u32,
    /// How much worse the nearest other digit fits, at the closest call.
    margin: u32,
}

/// How far the patch at `(x, y)` is from digit `d`, in `WHOLE`s of a pixel: its ink must be
/// light and its outline dark; what lies beyond (the slot's ground, as white as the ink in
/// places) isn't asked about.
fn misses(patch: &Frame, d: usize, x: i32, y: i32, fit: Fit) -> u32 {
    const RAMP: i32 = 40;
    let off = |by: i32| (by.clamp(0, RAMP) as u32 * WHOLE).div_ceil(RAMP as u32);
    let rows = &DIGITS[d];
    let width = rows[0].len() as i32;
    let ink = |fx: i32, fy: i32| fx >= 0 && fy >= 0 && fx < width && fy < 9 && rows[fy as usize].as_bytes()[fx as usize] == b'#';
    let mut missed = 0;
    for fy in -1..10 {
        for fx in -1..=width {
            let inked = ink(fx, fy);
            if !inked && ![(1, 0), (-1, 0), (0, 1), (0, -1)].iter().any(|&(dx, dy)| ink(fx + dx, fy + dy)) {
                continue;
            }
            let (gx, gy) = (x + fx, y + fy);
            if gx < 0 || gy < 0 || gx as u32 >= patch.width() || gy as u32 >= patch.height() {
                missed += WHOLE;
                continue;
            }
            let [light, brightest, ..] = patch.get_pixel(gx as u32, gy as u32).0;
            missed += if inked { off(i32::from(fit.ink) - i32::from(light)) } else { off(i32::from(brightest) - i32::from(fit.outline)) };
        }
    }
    missed
}

/// The count whose first digit's ink starts near `(x, y)` of a patch, reading digits to the
/// right until `end`: each the one shape that fits within the fit's errors, fitting better than
/// any other. `None` with no digit there, or one that can't be told.
fn read_count(patch: &Frame, x: u32, y: u32, end: u32, fit: Fit) -> Option<SlotCount> {
    let best = |from: &mut dyn Iterator<Item = i32>| -> Option<(usize, i32, i32, u32, u32)> {
        let mut tried: Vec<(u32, usize, i32, i32)> = Vec::new();
        for gx in from {
            for dy in -1..=1 {
                for d in 0..10 {
                    tried.push((misses(patch, d, gx, y as i32 + dy, fit), d, gx, dy));
                }
            }
        }
        tried.sort();
        let &(m, d, gx, _) = tried.first()?;
        // A rival digit as close (an 8 against a 6 or a 9) leaves it unknown.
        let rival = tried.iter().find(|t| t.1 != d && (t.2 - gx).abs() <= 1).map_or(u32::MAX, |t| t.0);
        (m <= fit.errors && rival > m + WHOLE / 2).then_some((d, gx, gx + DIGITS[d][0].len() as i32, m, rival - m))
    };
    let mut value = 0u32;
    let mut digits = 0u32;
    let mut missed = 0;
    let mut margin = u32::MAX;
    let (mut left, mut right) = (0, 0);
    let mut next = x as i32;
    loop {
        let start = if digits == 0 { next - 2..=next + 1 } else { next - 1..=next + 2 };
        let Some((d, gx, after, m, by)) = best(&mut start.into_iter()) else { break };
        if after > end as i32 + 1 {
            break;
        }
        if digits == 0 {
            left = gx;
        }
        right = after;
        value = value * 10 + d as u32;
        digits += 1;
        missed += m;
        margin = margin.min(by);
        next = after;
        if digits == 5 {
            break;
        }
    }
    (digits > 0).then(|| SlotCount { value, left: (left - 1).max(0) as u32, right: (right + 1) as u32, digits, missed, margin })
}

fn place_on(index: u32, rows: u32) -> Option<(u32, u32)> {
    place(index, rows)
}

/// Where a slot's key name is written, in its top left corner.
fn key_name(x: u32, y: u32) -> bool {
    x < 24 && y < 10
}

/// A slot's ground is near white, with the key's name in pale grey: a slot holding nothing shows
/// nothing else.
fn empty(picture: &SlotPicture) -> bool {
    let marked = picture
        .pixels
        .iter()
        .zip(&picture.hidden)
        .filter(|(p, hidden)| !**hidden && p.iter().min().is_some_and(|&c| c < 180))
        .count();
    marked < 12
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    /// A hand-made item picture: a disc of `colour` with a lighter band across it.
    fn icon(colour: [u8; 3]) -> image::RgbaImage {
        image::RgbaImage::from_fn(24, 24, |x, y| {
            let (dx, dy) = (x as i32 - 12, y as i32 - 12);
            if dx * dx + dy * dy > 100 {
                Rgba([0, 0, 0, 0])
            } else if (10..13).contains(&y) {
                Rgba([colour[0].saturating_add(90), colour[1].saturating_add(90), colour[2].saturating_add(90), 255])
            } else {
                Rgba([colour[0], colour[1], colour[2], 255])
            }
        })
    }

    /// A slot showing `item` at `(x, y)` on a busy ground, its bottom rows under a count.
    fn slot_showing(item: &image::RgbaImage, x: u32, y: u32) -> SlotPicture {
        let side = SLOT_SIZE;
        let mut pixels: Vec<[u8; 3]> = (0..side * side).map(|i| if (i / side + i % side).is_multiple_of(2) { [60, 70, 90] } else { [90, 80, 60] }).collect();
        for (ix, iy, p) in item.enumerate_pixels() {
            if p.0[3] >= 200 && ix + x < side && iy + y < side {
                pixels[((iy + y) * side + ix + x) as usize] = [p.0[0], p.0[1], p.0[2]];
            }
        }
        let hidden = (0..side * side).map(|i| i / side >= side - 7).collect();
        SlotPicture { pixels, hidden }
    }

    #[test]
    fn a_slot_is_named_by_the_picture_that_fits_it_clearly() {
        let (red, blue, green) = (icon([200, 30, 30]), icon([30, 40, 200]), icon([40, 180, 40]));
        let shown = slot_showing(&red, 4, 3);
        assert_eq!(SlotPicture::decode(&shown.encode()), Some(shown.clone()), "survives the trip from the worker");
        assert_eq!(name_picture(&shown, &[(2, &blue), (1, &red), (3, &green)]), Some(vec![1]));
        // Drawn alike: either could be it.
        assert_eq!(name_picture(&shown, &[(2, &blue), (1, &red), (5, &red)]), Some(vec![1, 5]));
        // Nothing like it.
        assert_eq!(name_picture(&shown, &[(2, &blue), (3, &green)]), None);
        // Two near enough to be either is a guess, not a name.
        let reddish = icon([215, 45, 30]);
        assert_eq!(name_picture(&shown, &[(1, &red), (6, &reddish)]), None);
    }

    /// A made-up bar on a plain ground: the white top line and edges, dark grey between pale
    /// slots, and the counts given, `cell` window pixels to a font pixel, `rows` rows.
    fn bar(width: u32, height: u32, at: (u32, u32), cell: u32, rows: u32, counts: &[(u32, &str)]) -> Frame {
        let mut frame = Frame::from_pixel(width, height, Rgba([150, 120, 80, 255]));
        let (start, top) = at;
        let left = start - CORNER * cell;
        let bottom = top + (EDGE_TWO_ROWS + 2 + (rows - 2) * ROW_STEP) * cell;
        let fill = |frame: &mut Frame, x0: u32, y0: u32, x1: u32, y1: u32, c: [u8; 3]| {
            for y in y0..y1 {
                for x in x0..x1 {
                    frame.put_pixel(x, y, Rgba([c[0], c[1], c[2], 255]));
                }
            }
        };
        fill(&mut frame, left + cell, top + cell, left + (WIDTH - 1) * cell, bottom, [82, 88, 96]);
        fill(&mut frame, start, top, start + TOP_LINE * cell, top + cell, [255; 3]);
        fill(&mut frame, left, top + EDGE_FROM * cell, left + cell, top + EDGE_TWO_ROWS * cell + (rows - 2) * ROW_STEP * cell, [255; 3]);
        let right = left + (WIDTH - 1) * cell;
        fill(&mut frame, right, top + EDGE_FROM * cell, right + cell, top + EDGE_TWO_ROWS * cell + (rows - 2) * ROW_STEP * cell, [255; 3]);
        for index in 0..rows * COLUMNS {
            let (row, column) = place(index, rows).unwrap();
            let (x0, y0) = (left + (FIRST_SLOT.0 + column * COLUMN_STEP) * cell, top + (FIRST_SLOT.1 + row * ROW_STEP) * cell);
            fill(&mut frame, x0, y0, x0 + SLOT_SIZE * cell, y0 + SLOT_SIZE * cell, [240, 240, 242]);
        }
        for &(index, text) in counts {
            let (row, column) = place(index, rows).unwrap();
            let x = left + (FIRST_SLOT.0 + column * COLUMN_STEP + COUNT_AT.0) * cell;
            let y = top + (FIRST_SLOT.1 + row * ROW_STEP + COUNT_AT.1) * cell;
            draw(&mut frame, text, x, y, cell);
        }
        frame
    }

    /// A count as the game draws it: each digit's ink white, outlined in black, the next digit
    /// one outline apart.
    fn draw(frame: &mut Frame, text: &str, x: u32, y: u32, cell: u32) {
        let mut left = x;
        for c in text.chars() {
            let rows = DIGITS[c.to_digit(10).unwrap() as usize];
            let width = rows[0].len() as i32;
            let ink = |fx: i32, fy: i32| fx >= 0 && fy >= 0 && fx < width && fy < 9 && rows[fy as usize].as_bytes()[fx as usize] == b'#';
            for fy in -1..10i32 {
                for fx in -1..=width {
                    let colour = if ink(fx, fy) {
                        Rgba([255 - fy as u8 * 10, 255 - fy as u8 * 6, 255, 255])
                    } else if [(1, 0), (-1, 0), (0, 1), (0, -1)].iter().any(|&(dx, dy)| ink(fx + dx, fy + dy)) {
                        Rgba([0, 0, 0, 255])
                    } else {
                        continue;
                    };
                    for py in 0..cell {
                        for px in 0..cell {
                            frame.put_pixel((left as i32 + fx * cell as i32) as u32 + px, (y as i32 + fy * cell as i32) as u32 + py, colour);
                        }
                    }
                }
            }
            left += (width as u32 + 1) * cell;
        }
    }

    #[test]
    fn reads_each_slots_count_and_leaves_the_rest_empty() {
        let frame = bar(1280, 720, (900, 560), 1, 2, &[(1, "3"), (2, "32"), (5, "161"), (6, "156")]);
        let slots = read(&frame).expect("bar found");
        assert_eq!(slots.counts()[..8], [None, Some(3), Some(32), None, None, Some(161), Some(156), None]);
        assert_eq!(slots.rows, 2);
    }

    #[test]
    fn the_bar_is_found_at_twice_the_size_too() {
        let frame = bar(2560, 1440, (1790, 1152), 2, 2, &[(5, "160"), (6, "155")]);
        let slots = read(&frame).expect("bar found");
        assert_eq!(slots.counts()[5..7], [Some(160), Some(155)]);
        assert!((slots.panel.x - 1784.0).abs() <= 1.0, "{:?}", slots.panel);
    }

    #[test]
    fn a_row_added_above_keeps_the_first_two_numbered_as_before() {
        let frame = bar(2560, 1440, (1790, 1084), 2, 3, &[(9, "231"), (11, "20"), (6, "126")]);
        let slots = read(&frame).expect("bar found");
        assert_eq!(slots.rows, 3);
        let counts = slots.counts();
        assert_eq!((counts[9], counts[11], counts[6], counts[5]), (Some(231), Some(20), Some(126), None));
    }

    #[test]
    fn no_bar_no_reading() {
        assert_eq!(read(&Frame::from_pixel(800, 600, Rgba([255, 255, 255, 255]))), None);
    }

    /// The bar in saved frames beside the repository (`test-screenshots`, never committed), and
    /// the same frames made worse the way a screen share makes them. Prints what it reads.
    #[test]
    #[ignore = "needs local frames"]
    fn local_frames() {
        let root = std::env::var("LEAFLINE_FRAMES").unwrap_or_else(|_| "../../test-screenshots".into());
        let list = std::env::var("LEAFLINE_FRAME_LIST").unwrap_or_default();
        let mut looks: Vec<(String, Look)> = Vec::new();
        // Item pictures to name the slots by, from a local folder of `<id>.png` (never committed).
        let icons: Vec<(u32, image::RgbaImage)> = std::env::var("QS_ICONS")
            .ok()
            .and_then(|dir| std::fs::read_dir(dir).ok())
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let id = e.path().file_stem()?.to_str()?.parse().ok()?;
                Some((id, image::open(e.path()).ok()?.to_rgba8()))
            })
            .collect();
        let icon_refs: Vec<(u32, &image::RgbaImage)> = icons.iter().map(|(id, i)| (*id, i)).collect();
        for path in list.split(';').filter(|p| !p.is_empty()) {
            let path = std::path::Path::new(&root).join(path);
            let Ok(image) = image::open(&path) else {
                println!("{}: can't open", path.display());
                continue;
            };
            let frame = image.to_rgba8();
            let read = read(&frame);
            let name = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            for slot in read.iter().flat_map(|q| &q.slots) {
                looks.push((format!("{name}#{}:{:?}", slot.index, slot.count), slot.picture.look()));
                if !icon_refs.is_empty() {
                    let top: Vec<String> = picture_scores(&slot.picture, &icon_refs).iter().take(3).map(|(s, id)| format!("{id}={s:.1}")).collect();
                    println!("{name}#{} {:?}: {}", slot.index, slot.count, top.join(" "));
                }
                if std::env::var("QS_GROUND").is_ok() {
                    let px = |x: u32, y: u32| slot.picture.pixels[(y * SLOT_SIZE + x) as usize];
                    println!("{name}#{} ground {:?} {:?} {:?} {:?}", slot.index, px(29, 12), px(27, 2), px(1, 15), px(15, 29));
                    for y in 0..SLOT_SIZE {
                        let row: String = (0..SLOT_SIZE)
                            .map(|x| {
                                let p = px(x, y);
                                if slot.picture.hidden[(y * SLOT_SIZE + x) as usize] { 'h' } else if p.iter().all(|&c| c > 200) { '.' } else { '#' }
                            })
                            .collect();
                        println!("  {row}");
                    }
                }
            }
            println!(
                "{}: {:?}",
                path.display(),
                read.map(|q| (q.rows, q.scale, q.panel, q.slots.iter().map(|s| (s.index, s.count, s.count_unsure)).collect::<Vec<_>>()))
            );
        }
        for (i, (a, la)) in looks.iter().enumerate() {
            let near: Vec<String> = looks
                .iter()
                .enumerate()
                .filter(|(j, _)| *j != i)
                .filter_map(|(_, (b, lb))| la.distance(lb).map(|d| (b, d)))
                .filter(|(_, d)| *d < 40.0)
                .map(|(b, d)| format!("{b}={d:.0}"))
                .collect();
            println!("{a}: {}", near.join(" "));
        }
    }
}
