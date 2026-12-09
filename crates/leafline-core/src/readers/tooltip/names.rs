//! Where each item tooltip's name is, found by the picture alone, for a reader that reads only
//! the name (the website's). Every tooltip, equipment or not, starts with a solid blue bullet and
//! its name in bold, white or (upgraded) amber, with the icon box below; see [`plain`]. A long
//! name wraps onto a second line in the same colour. Some equipment tooltips (an upgraded item's,
//! a worn one's) have no bullet, their name centred above the icon box and the `REQ` block: those
//! are found by the separator rule under them, and vouched for by the stat lines' pluses below.

use image::Rgba;
use serde::Serialize;

use super::plain;
use crate::vision::{Frame, Rect, preprocess};

/// Game pixels, as in the rest of the tooltip.
/// How far right of the bullet the name's first letter may start.
const FIRST_LETTER: f32 = 8.0;
/// A gap this wide ends the name: the spaces between its words are narrower.
const END_GAP: f32 = 8.0;
/// How far the name's letters reach above and below the bullet's middle (descenders included).
const ABOVE: f32 = 7.0;
const BELOW: f32 = 8.0;
/// How wide the name can run.
const MAX_WIDTH: f32 = 420.0;
/// The distance between a wrapped name's lines, and how much it may be off.
const WRAP_PITCH: f32 = 14.0;
const WRAP_SLACK: f32 = 3.0;
/// The smallest UI's scale.
const MIN_UNIT: f32 = 0.95;
/// How tall a line of the name is, from the tallest capital to the lowest descender, in game pixels.
const NAME_HEIGHTS: std::ops::RangeInclusive<f32> = 6.0..=14.0;
/// A wrapped name's second line is at least a word.
const WRAP_WIDTH: f32 = 14.0;
/// The fewest ink pixels, in square game pixels, for a line to count.
const MIN_INK: f32 = 12.0;
/// A centred name over an equipment tooltip: its last line's middle this far above the separator
/// rule (`SEPARATOR_WIDTH` game pixels wide), and where a bullet would be, right of the rule's start.
const CENTRED_ABOVE_RULE: f32 = 111.0;
const BULLET_RIGHT_OF_RULE: f32 = 3.0;
const SEPARATOR_WIDTH: f32 = 224.0;
/// How far a centred line's middle may be off the rule's.
const CENTRE_SLACK: f32 = 12.0;

/// One tooltip's name as drawn.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NameLines {
    /// The bullet before the name.
    pub bullet: Rect,
    /// Screen pixels per game pixel.
    pub unit: f32,
    /// The name's lines, tight around their ink: one, or two when it wraps.
    pub lines: Vec<Rect>,
    /// Drawn in amber: the item has passed at least one scroll.
    pub amber: bool,
}

/// The names of the tooltips in `frame`, top to bottom.
pub fn name_lines(frame: &Frame) -> Vec<NameLines> {
    let mut found: Vec<NameLines> = plain::bullets(frame)
        .into_iter()
        .filter_map(|(bullet, _)| {
            let unit = bullet.w.max(bullet.h) / 5.0;
            // Below the smallest UI: a speck of the same blue somewhere else.
            if unit < MIN_UNIT {
                return None;
            }
            let middle = bullet.center_y();
            let start = bullet.right();
            let (first, amber) = line_at(frame, start, start + FIRST_LETTER * unit, middle, unit, None)?;
            if !name_height(first.h, unit) {
                return None;
            }
            let mut lines = vec![first];
            // A wrapped name goes on in the same colour and size, starting where the first line did.
            let next = middle + WRAP_PITCH * unit;
            let slack = WRAP_SLACK * unit;
            if let Some((second, _)) = line_at(frame, first.x - slack, first.x + slack, next, unit, Some(amber))
                && (second.center_y() - first.center_y() - WRAP_PITCH * unit).abs() <= slack
                && name_height(second.h, unit)
                && second.w >= WRAP_WIDTH * unit
            {
                lines.push(second);
            }
            Some(NameLines { bullet, unit, lines, amber })
        })
        .collect();
    let centred: Vec<NameLines> = super::separator_rules(frame)
        .into_iter()
        .filter_map(|rule| centred_name(frame, rule))
        .filter(|name| !found.iter().any(|other| (other.bullet.x - name.bullet.x).abs() <= 6.0 * name.unit && (other.bullet.y - name.bullet.y).abs() <= 40.0 * name.unit))
        .collect();
    found.extend(centred);
    // Side by side (a worn item's beside the one hovered), left first.
    found.sort_by(|a, b| a.bullet.y.total_cmp(&b.bullet.y).then(a.bullet.x.total_cmp(&b.bullet.x)));
    found
}

/// Game pixels, for the lines under an equipment tooltip's separator (`Type:`, the stats,
/// `Remaining Enhancements:`): each starts with a small orange plus, three game pixels across, in
/// line with the name's bullet.
/// How far below the name's bullet the first line can be, and the last.
const STATS_FROM: f32 = 40.0;
const STATS_TO: f32 = 340.0;
/// How far the plus can sit left or right of the name's bullet.
const STAT_BULLET_LEFT: f32 = 5.0;
const STAT_BULLET_RIGHT: f32 = 8.0;
/// The distance between the lines: 16 at 2x, but 32 screen pixels at 1.6x too (20 game pixels
/// by the bullet's size).
const STAT_PITCH: std::ops::RangeInclusive<f32> = 12.0..=23.0;
/// How far a line's letters reach above and below the plus's middle.
const STAT_ABOVE: f32 = 7.0;
const STAT_BELOW: f32 = 7.0;
/// How far right of the name's bullet the panel's text can reach.
const PANEL_TEXT: f32 = 232.0;
/// A gap this wide ends a line (the spaces in `+56 (52 +4)` are narrower).
const STAT_END_GAP: f32 = 10.0;

/// The lines under the separator of the equipment tooltip whose name is `name`, top to bottom,
/// each tight around its text (the plus left out). Empty when it shows none (a plain item).
pub fn stat_lines(frame: &Frame, name: &NameLines) -> Vec<Rect> {
    let unit = name.unit;
    let b = name.bullet;
    let (width, height) = (frame.width(), frame.height());
    let left = (b.x - STAT_BULLET_LEFT * unit).max(0.0) as u32;
    let right = ((b.x + STAT_BULLET_RIGHT * unit) as u32).min(width);
    let top = ((b.y + STATS_FROM * unit) as u32).min(height);
    let bottom = ((b.y + STATS_TO * unit) as u32).min(height);
    if left >= right || top >= bottom {
        return Vec::new();
    }
    // Runs of rows with the plus's orange, each one plus if it is the size of one.
    let count = |y: u32| (left..right).filter(|&x| is_stat_bullet(frame.get_pixel(x, y))).count();
    let mut runs: Vec<(u32, u32, usize)> = Vec::new();
    for y in top..bottom {
        let n = count(y);
        if n == 0 {
            continue;
        }
        match runs.last_mut() {
            Some(run) if run.1 == y => {
                run.1 = y + 1;
                run.2 += n;
            }
            _ => runs.push((y, y + 1, n)),
        }
    }
    let side = |run: &(u32, u32, usize)| (run.1 - run.0) as f32 / unit;
    let area = |run: &(u32, u32, usize)| run.2 as f32 / (unit * unit);
    let pluses: Vec<f32> = runs
        .iter()
        .filter(|run| (2.0..=4.0).contains(&side(run)) && (3.0..=7.5).contains(&area(run)))
        .map(|run| (run.0 + run.1) as f32 / 2.0)
        .collect();
    // The lines follow each other evenly, so they are the longest even run (the first of equals).
    // Something orange alone above them (the wooden handle in an axe's picture, through video
    // colour) or below them is something else.
    let mut chains: Vec<Vec<f32>> = Vec::new();
    for middle in pluses {
        match chains.last_mut() {
            Some(chain) if chain.last().is_some_and(|&last| STAT_PITCH.contains(&((middle - last) / unit))) => chain.push(middle),
            _ => chains.push(vec![middle]),
        }
    }
    let middles = chains.into_iter().rev().max_by_key(Vec::len).unwrap_or_default();
    let text_right = ((b.x + PANEL_TEXT * unit) as u32).min(width);
    middles.into_iter().filter_map(|middle| stat_line(frame, (left, right), text_right, middle, unit)).collect()
}

/// The text of the line whose plus is at `middle` (somewhere in the columns `zone`), from just
/// right of the plus to the first wide gap, no further right than `right`.
fn stat_line(frame: &Frame, zone: (u32, u32), right: u32, middle: f32, unit: f32) -> Option<Rect> {
    let top = (middle - STAT_ABOVE * unit).max(0.0) as u32;
    let bottom = ((middle + STAT_BELOW * unit) as u32).min(frame.height());
    let plus_row = (middle as u32).saturating_sub(unit as u32)..(middle + unit + 1.0) as u32;
    let plus_end = (zone.0..zone.1).filter(|&x| plus_row.clone().any(|y| is_stat_bullet(frame.get_pixel(x, y)))).max()? + 1;
    let column = |x: u32| (top..bottom).any(|y| is_stat_text(frame.get_pixel(x, y)));
    // The text keeps its own scale at 1.6x (as the pitch does), so this is generous.
    let first = (plus_end..right.min(plus_end + (10.0 * unit) as u32)).find(|&x| column(x))?;
    let gap = (STAT_END_GAP * unit).ceil() as u32;
    let (mut last, mut x) = (first, first);
    while x < right && x - last <= gap {
        if column(x) {
            last = x;
        }
        x += 1;
    }
    let inked_row = |y: u32| (first..=last).any(|x| is_stat_text(frame.get_pixel(x, y)));
    let row_top = (top..bottom).find(|&y| inked_row(y))?;
    let row_bottom = (top..bottom).rev().find(|&y| inked_row(y))? + 1;
    Some(Rect::from_edges(first as f32, row_top as f32, (last + 1) as f32, row_bottom as f32))
}

/// The orange plus before each line, solid (255, 102, 0). The plus is so thin that a browser's
/// video (and a JPEG) blends its colour with the tooltip's blue around it, to (177, 121, 110) at
/// its ends, and keeps it solid only at its middle: so any red well above green, with blue no
/// higher than green, counts (which keeps out the magenta of a loss and the blue around it).
fn is_stat_bullet(px: &Rgba<u8>) -> bool {
    let [r, g, b, _] = px.0.map(i16::from);
    r >= 150 && r >= g + 40 && (50..=150).contains(&g) && b <= g + 5
}

/// The lines' text: a cream label, a white value, a bonus in lavender, and a loss (`-1`) in
/// magenta (255, 0, 102).
pub fn is_stat_text(px: &Rgba<u8>) -> bool {
    let [r, g, b, _] = px.0.map(i16::from);
    let light = preprocess::luminance(px) >= 150 && preprocess::saturation(px) <= 70;
    let lavender = b >= 215 && b >= r + 40 && r >= 130 && g >= 130;
    let magenta = r >= 200 && g <= 70 && (60..=170).contains(&b);
    light || lavender || magenta
}

/// The centred name over the equipment tooltip whose separator is `rule`, with a stand-in bullet
/// where a bulleted tooltip's would be, so it is placed as one; None when the rule has no name and
/// stat lines around it (another window's line).
fn centred_name(frame: &Frame, rule: Rect) -> Option<NameLines> {
    let unit = rule.w / SEPARATOR_WIDTH;
    if unit < MIN_UNIT {
        return None;
    }
    let centred = |middle: f32, colour: Option<bool>| {
        let (line, amber) = centred_line(frame, rule, middle, unit, colour)?;
        let off = (line.center_x() - rule.center_x()).abs();
        (name_height(line.h, unit) && off <= CENTRE_SLACK * unit).then_some((line, amber))
    };
    let last_middle = rule.y - CENTRED_ABOVE_RULE * unit;
    let (last, amber) = centred(last_middle, None)?;
    let mut lines = vec![last];
    if let Some((first, _)) = centred(last.center_y() - WRAP_PITCH * unit, Some(amber))
        && (last.center_y() - first.center_y() - WRAP_PITCH * unit).abs() <= WRAP_SLACK * unit
    {
        lines.insert(0, first);
    }
    let middle = lines[0].center_y();
    let bullet = Rect::new(rule.x + BULLET_RIGHT_OF_RULE * unit, middle - 2.5 * unit, 5.0 * unit, 5.0 * unit);
    let name = NameLines { bullet, unit, lines, amber };
    (!stat_lines(frame, &name).is_empty()).then_some(name)
}

/// The run of name ink around `middle` across `rule` that holds its centre column or comes nearest.
fn centred_line(frame: &Frame, rule: Rect, middle: f32, unit: f32, colour: Option<bool>) -> Option<(Rect, bool)> {
    let height = frame.height() as f32;
    let top = (middle - ABOVE * unit).max(0.0) as u32;
    let bottom = ((middle + BELOW * unit).min(height)) as u32;
    let left = rule.x.max(0.0) as u32;
    let right = (rule.right().min(frame.width() as f32)) as u32;
    if top >= bottom || left >= right {
        return None;
    }
    let ink = |px: &Rgba<u8>| match colour {
        Some(true) => is_amber(px),
        Some(false) => is_white(px),
        None => is_white(px) || is_amber(px),
    };
    let inked = |x: u32| (top..bottom).any(|y| ink(frame.get_pixel(x, y)));
    let gap = (END_GAP * unit).ceil() as u32;
    // Runs of inked columns joined across gaps narrower than a word break's end.
    let mut runs: Vec<(u32, u32)> = Vec::new();
    for x in left..right {
        if !inked(x) {
            continue;
        }
        match runs.last_mut() {
            Some(run) if x - run.1 <= gap => run.1 = x,
            _ => runs.push((x, x)),
        }
    }
    let centre = rule.center_x();
    let distance = |run: &(u32, u32)| ((run.0 as f32 + run.1 as f32) / 2.0 - centre).abs();
    let (first, _) = runs.into_iter().min_by(|a, b| distance(a).total_cmp(&distance(b)))?;
    let first_by = first as f32;
    line_at(frame, first_by, first_by, middle, unit, colour)
}

fn name_height(height: f32, unit: f32) -> bool {
    NAME_HEIGHTS.contains(&(height / unit))
}

/// The line of name text around `middle`, its first ink between `from` and `first_by`, and
/// whether it is amber. With `colour`, only ink of that colour (amber or not) counts.
fn line_at(frame: &Frame, from: f32, first_by: f32, middle: f32, unit: f32, colour: Option<bool>) -> Option<(Rect, bool)> {
    let (width, height) = (frame.width() as f32, frame.height() as f32);
    let top = (middle - ABOVE * unit).max(0.0) as u32;
    let bottom = ((middle + BELOW * unit).min(height)) as u32;
    let left = from.max(0.0) as u32;
    let right = ((from + MAX_WIDTH * unit).min(width)) as u32;
    if top >= bottom || left >= right {
        return None;
    }
    let ink = |px: &Rgba<u8>| match colour {
        Some(true) => is_amber(px),
        Some(false) => is_white(px),
        None => is_white(px) || is_amber(px),
    };
    let column = |x: u32| (top..bottom).filter(|&y| ink(frame.get_pixel(x, y))).count();
    let first = (left..right.min(first_by.max(0.0) as u32 + 1)).find(|&x| column(x) > 0)?;
    let gap = (END_GAP * unit).ceil() as u32;
    let mut last = first;
    let mut x = first;
    while x < right && x - last <= gap {
        if column(x) > 0 {
            last = x;
        }
        x += 1;
    }
    let rows = |last: u32| {
        let inked_row = |y: u32| (first..=last).any(|x| ink(frame.get_pixel(x, y)));
        Some(((top..bottom).find(|&y| inked_row(y))?, (top..bottom).rev().find(|&y| inked_row(y))? + 1))
    };
    let (mut row_top, mut row_bottom) = rows(last)?;
    // A long name fills its panel, with no room before the border: the run carries on into whatever
    // bright is behind, and comes out too tall for a name. Letters stop short of the band's top and
    // bottom rows, so the name ends before the first column that reaches one.
    if (row_bottom - row_top) as f32 > NAME_HEIGHTS.end() * unit {
        let spills = |x: u32| ink(frame.get_pixel(x, top)) || ink(frame.get_pixel(x, bottom - 1));
        let end = (first..=last).find(|&x| spills(x)).unwrap_or(last + 1);
        last = (first..end).rev().find(|&x| column(x) > 0)?;
        (row_top, row_bottom) = rows(last)?;
    }
    let (mut white, mut amber) = (0usize, 0usize);
    for y in row_top..row_bottom {
        for x in first..=last {
            let px = frame.get_pixel(x, y);
            white += usize::from(is_white(px));
            amber += usize::from(is_amber(px));
        }
    }
    if ((white + amber) as f32) < MIN_INK * unit * unit {
        return None;
    }
    let rect = Rect::from_edges(first as f32, row_top as f32, (last + 1) as f32, row_bottom as f32);
    Some((rect, amber > white))
}

/// A name's white, a little soft where video blurs it.
pub fn is_white(px: &Rgba<u8>) -> bool {
    preprocess::luminance(px) >= 190 && preprocess::saturation(px) <= 60
}

/// An upgraded name's amber, solid (255, 170, 0), as loose as video needs.
pub fn is_amber(px: &Rgba<u8>) -> bool {
    let [r, g, b, _] = px.0.map(i16::from);
    r >= 200 && (120..=210).contains(&g) && b <= 90 && r >= g + 40
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A tooltip at 2x: the bullet, a bold white name of `words` blocks after it, and the icon box.
    fn tooltip(words: &[u32], amber: bool) -> Frame {
        const ROWS: [(u32, u32); 10] = [(4, 6), (4, 6), (2, 8), (2, 8), (0, 10), (0, 10), (2, 8), (2, 8), (4, 6), (4, 6)];
        let text = if amber { Rgba([255, 170, 0, 255]) } else { Rgba([255, 255, 255, 255]) };
        // Words start 14 pixels right of the bullet, 8 pixels apart, letters 16 tall.
        let mut spans = Vec::new();
        let mut x = 124;
        for &w in words {
            spans.push((x, x + w));
            x += w + 8;
        }
        Frame::from_fn(600, 400, |x, y| {
            let bullet = (100..110).contains(&y) && {
                let (from, to) = ROWS[(y - 100) as usize];
                (100 + from..100 + to).contains(&x)
            };
            if bullet {
                Rgba([85, 204, 255, 255])
            } else if (97..113).contains(&y) && spans.iter().any(|&(a, b)| (a..b).contains(&x)) && x % 6 != 0 {
                text
            } else if (100..236).contains(&x) && (135..271).contains(&y) {
                Rgba([204, 204, 219, 255])
            } else {
                Rgba([74, 76, 120, 255])
            }
        })
    }

    #[test]
    fn the_name_runs_from_the_bullet_to_its_last_word() {
        let found = name_lines(&tooltip(&[60, 80], false));
        assert_eq!(found.len(), 1);
        let line = found[0].lines[0];
        assert_eq!((line.x, line.right()), (124.0, 272.0));
        assert_eq!((line.y, line.bottom()), (97.0, 113.0));
        assert!(!found[0].amber);
        assert_eq!(found[0].lines.len(), 1);
    }

    #[test]
    fn a_name_that_fills_its_panel_stops_at_the_border() {
        let frame = tooltip(&[60, 80], false);
        // The panel's light border just past the last letter, and a bright wall beyond it.
        let walled = Frame::from_fn(600, 400, |x, y| match x {
            274..=275 => Rgba([185, 197, 221, 255]),
            278.. => Rgba([255, 255, 255, 255]),
            _ => *frame.get_pixel(x, y),
        });
        let line = name_lines(&walled)[0].lines[0];
        assert_eq!((line.x, line.right()), (124.0, 272.0));
        assert_eq!((line.y, line.bottom()), (97.0, 113.0));
    }

    #[test]
    fn an_upgraded_name_is_amber() {
        assert!(name_lines(&tooltip(&[60], true))[0].amber);
    }

    /// An upgraded item's tooltip at 2x with no bullet: an amber name centred over a separator rule
    /// (100 to 548, at y 400), wrapped onto `lines` lines, and the stat lines' pluses under the rule.
    fn centred(lines: u32) -> Frame {
        Frame::from_fn(600, 500, |x, y| {
            if (100..548).contains(&x) && (400..402).contains(&y) {
                return Rgba([255, 255, 255, 255]);
            }
            for line in 0..lines {
                let middle = 178 - 28 * line;
                if (274..374).contains(&x) && (middle - 8..middle + 8).contains(&y) && x % 6 != 0 {
                    return Rgba([255, 170, 0, 255]);
                }
            }
            for line in 0..3 {
                let (dx, dy) = (x as i32 - 109, y as i32 - (412 + line * 32));
                if (2..4).contains(&dx) && (0..6).contains(&dy) || (0..6).contains(&dx) && (2..4).contains(&dy) {
                    return Rgba([255, 102, 0, 255]);
                }
            }
            Rgba([74, 76, 120, 255])
        })
    }

    #[test]
    fn a_centred_name_gets_a_bullet_where_a_bulleted_one_would_be() {
        for lines in 1..=2 {
            let found = name_lines(&centred(lines));
            assert_eq!(found.len(), 1, "{lines} lines");
            assert_eq!(found[0].lines.len(), lines as usize);
            assert!(found[0].amber);
            assert_eq!(found[0].bullet.x, 106.0);
            assert!((found[0].bullet.center_y() - found[0].lines[0].center_y()).abs() <= 1.0);
        }
    }

    #[test]
    fn a_rule_with_no_stats_under_it_is_no_tooltip() {
        let frame = centred(1);
        let plain = Frame::from_fn(600, 500, |x, y| if y > 405 { Rgba([74, 76, 120, 255]) } else { *frame.get_pixel(x, y) });
        assert!(name_lines(&plain).is_empty());
    }

    /// Three stat lines at 2x under a name bullet at (100, 100), each a small orange plus and white
    /// text, the whole drawing moved `shift` pixels right and down.
    fn stats(shift: u32) -> (Frame, NameLines) {
        let frame = Frame::from_fn(400, 300, |x, y| {
            let (x, y) = (x as i32 - shift as i32, y as i32 - shift as i32);
            for line in 0..3 {
                let (px, py) = (101, 180 + line * 32);
                let (dx, dy) = (x - px, y - py);
                let vertical = (2..4).contains(&dx) && (0..6).contains(&dy);
                let across = (0..6).contains(&dx) && (2..4).contains(&dy);
                if vertical || across {
                    return Rgba([255, 102, 0, 255]);
                }
                if (px + 12..px + 60).contains(&x) && (py - 5..py + 11).contains(&y) && x % 5 != 0 {
                    return Rgba([255, 255, 255, 255]);
                }
            }
            Rgba([74, 76, 120, 255])
        });
        let name = NameLines { bullet: Rect::new(100.0 + shift as f32, 100.0 + shift as f32, 10.0, 10.0), unit: 2.0, lines: Vec::new(), amber: false };
        (frame, name)
    }

    /// `frame` as a browser's video gives it back: brightness kept for each pixel, colour (BT.601)
    /// averaged over each square of four and blended back up.
    fn video(frame: &Frame) -> Frame {
        let (w, h) = frame.dimensions();
        let rgb = |x: u32, y: u32| frame.get_pixel(x.min(w - 1), y.min(h - 1)).0.map(f32::from);
        let chroma = |[r, g, b, _]: [f32; 4]| [-0.168_736 * r - 0.331_264 * g + 0.5 * b, 0.5 * r - 0.418_688 * g - 0.081_312 * b];
        let (cw, ch) = (w.div_ceil(2), h.div_ceil(2));
        let block = |cx: u32, cy: u32| {
            let cs = [(0, 0), (1, 0), (0, 1), (1, 1)].map(|(dx, dy)| chroma(rgb(cx.min(cw - 1) * 2 + dx, cy.min(ch - 1) * 2 + dy)));
            [cs.iter().map(|c| c[0]).sum::<f32>() / 4.0, cs.iter().map(|c| c[1]).sum::<f32>() / 4.0]
        };
        Frame::from_fn(w, h, |x, y| {
            let [r, g, b, _] = rgb(x, y);
            let luma = 0.299 * r + 0.587 * g + 0.114 * b;
            let (fx, fy) = (((x as f32 - 0.5) / 2.0).max(0.0), ((y as f32 - 0.5) / 2.0).max(0.0));
            let (x0, y0, tx, ty) = (fx as u32, fy as u32, fx.fract(), fy.fract());
            let mix = |i: usize| {
                let top = block(x0, y0)[i] * (1.0 - tx) + block(x0 + 1, y0)[i] * tx;
                let bottom = block(x0, y0 + 1)[i] * (1.0 - tx) + block(x0 + 1, y0 + 1)[i] * tx;
                top * (1.0 - ty) + bottom * ty
            };
            let (u, v) = (mix(0), mix(1));
            let c = |v: f32| v.round().clamp(0.0, 255.0) as u8;
            Rgba([c(luma + 1.402 * v), c(luma - 0.344_136 * u - 0.714_136 * v), c(luma + 1.772 * u), 255])
        })
    }

    #[test]
    fn the_stat_lines_are_found_by_their_pluses() {
        let (frame, name) = stats(0);
        let lines = stat_lines(&frame, &name);
        assert_eq!(lines.len(), 3);
        assert_eq!((lines[0].x, lines[0].y), (113.0, 175.0));
    }

    /// Something plus-sized and orange in the tooltip's picture doesn't hide the lines below it.
    #[test]
    fn something_orange_above_the_stat_lines_is_passed_over() {
        let (mut frame, mut name) = stats(0);
        name.bullet.y -= 60.0;
        for (dx, dy) in (0..6).flat_map(|x| (0..6).map(move |y| (x, y))) {
            if (2..4).contains(&dx) || (2..4).contains(&dy) {
                frame.put_pixel(100 + dx, 122 + dy, Rgba([255, 102, 0, 255]));
            }
        }
        let lines = stat_lines(&frame, &name);
        assert_eq!(lines.len(), 3);
        assert_eq!((lines[0].x, lines[0].y), (113.0, 175.0));
    }

    /// A browser's video blurs the thin plus's colour, more or less by where the tooltip lands.
    #[test]
    fn the_stat_lines_are_found_through_video_colour() {
        for shift in 0..2 {
            let (frame, name) = stats(shift);
            assert_eq!(stat_lines(&video(&frame), &name).len(), 3, "moved {shift}");
        }
    }
}
