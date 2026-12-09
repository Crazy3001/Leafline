//! The current map's name, from the minimap's header.
//!
//! The minimap is found by its orange WORLD button, which looks the same wherever the window
//! is dragged and however wide the map's name makes it. Everything else is placed relative to
//! the button, in units of its height. The minimap has two states:
//!
//! - **Expanded**: a light blue band under the `MINI MAP` title bar holds the map's emblem and
//!   two lines of white, outlined text, the street (`Victoria Road`) above the map (`Henesys`).
//! - **Collapsed**: a grey title bar reads `Victoria Road : Henesys` in black.

use image::{Rgba, imageops};
use serde::Serialize;

use crate::error::Result;
use crate::vision::glyphs::{Mask, ink_columns};
use crate::vision::{Frame, Line, Ocr, Rect, Word, color, group_lines, preprocess};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapReading {
    /// The street or area above the map's name, such as `Victoria Road`, when it was read.
    pub street: Option<String>,
    pub name: String,
    /// Read from the collapsed minimap's one-line title rather than the expanded header.
    pub collapsed: bool,
    /// The text area that was read.
    pub rect: Rect,
    /// Which map this is, when the header alone can't say and the live loop worked it out.
    pub twin: Option<u32>,
}

impl MapReading {
    /// `Victoria Road : Henesys`, as the collapsed minimap writes it.
    pub fn label(&self) -> String {
        match &self.street {
            Some(street) => format!("{street} : {}", self.name),
            None => self.name.clone(),
        }
    }
}

/// The WORLD button's size in its own heights, measured on Classic's minimap (34 x 10 canvas
/// pixels), with some slack for other UI sizes.
const BUTTON_ASPECT: std::ops::RangeInclusive<f32> = 2.9..=4.0;
/// Below this share of orange pixels a block is not the button. Its white lettering takes up
/// about a third, and more at 1.41x (1080p, Default Ratio), where the letters blend into the
/// orange around them: 0.47 there.
const BUTTON_FILL: f32 = 0.4;
/// How far left of the button a header can reach, in button heights. Wide enough for any
/// name that fits on screen at 2x UI.
const MAX_WIDTH: f32 = 60.0;
/// A row of the name band is at least this share of band blue, even through the name's letters
/// (0.15 at worst under `Mushroom Town - West Entrance`); the frame below it has none.
const BAND_ROW: f32 = 0.1;
/// Rows that fail `BAND_ROW` for less than this many button heights are still inside the band.
const BAND_GAP: f32 = 0.75;
/// How much darker a capture can be than the game's own colours, when the game window is dimmed
/// (the button reads (185, 128, 14) rather than (221, 153, 17)).
const DIMMED: f32 = 0.84;

pub fn read(frame: &Frame, ocr: &Ocr) -> Result<Option<MapReading>> {
    if !world_buttons(frame, is_button_orange).is_empty() {
        if let Some(reading) = read_with(frame, ocr, is_button_orange)? {
            return Ok(Some(reading));
        }
    } else {
        // A dimmed game window has every colour about 16% darker, so no button matches; look
        // again with the brightness put back.
        let lifted = Frame::from_fn(frame.width(), frame.height(), |x, y| {
            let p = frame.get_pixel(x, y);
            let lift = |c: u8| (c as f32 / DIMMED).round().min(255.0) as u8;
            Rgba([lift(p.0[0]), lift(p.0[1]), lift(p.0[2]), 255])
        });
        if !world_buttons(&lifted, is_button_orange).is_empty() {
            return read_with(&lifted, ocr, is_button_orange);
        }
    }
    // A window shared to a browser: the button's colour, though not its brightness, has bled
    // into its white letters, so the plain test finds no button, or only part of one, which
    // places the title bar wrong. Last, so a frame the plain test reads is read as before.
    read_with(frame, ocr, is_button_orange_through_video)
}

fn read_with(frame: &Frame, ocr: &Ocr, is_orange: fn(&Rgba<u8>) -> bool) -> Result<Option<MapReading>> {
    for button in world_buttons(frame, is_orange) {
        if let Some(band) = expanded_band(frame, button) {
            if let Some(reading) = read_expanded(frame, ocr, band)? {
                return Ok(Some(reading));
            }
        } else if let Some(bar) = collapsed_bar(frame, button)
            && let Some(reading) = read_collapsed(frame, ocr, bar)?
        {
            return Ok(Some(reading));
        }
    }
    Ok(None)
}

/// The minimap title's text as glyphs, for reading it by the game's own letter shapes: each line
/// of the expanded header (street, then name) or the collapsed bar's one line, as the blank
/// columns before each glyph and its ink.
#[derive(Debug, Clone)]
pub struct TitleGlyphs {
    pub collapsed: bool,
    /// The WORLD button's height in pixels, the title's scale.
    pub button: f32,
    pub lines: Vec<Vec<(u32, Mask)>>,
}

/// The minimap title's glyphs, found the way [`read`] finds the title.
pub fn title_glyphs(frame: &Frame) -> Option<TitleGlyphs> {
    for is_orange in [is_button_orange as fn(&Rgba<u8>) -> bool, is_button_orange_through_video] {
        for button in world_buttons(frame, is_orange) {
            if let Some(band) = expanded_band(frame, button) {
                let lines = glyph_lines(frame, band, |p| preprocess::luminance(p) >= 200);
                if !lines.is_empty() {
                    return Some(TitleGlyphs { collapsed: false, button: button.h, lines });
                }
            } else if let Some(bar) = collapsed_bar(frame, button) {
                let lines = glyph_lines(frame, bar, |p| preprocess::luminance(p) <= 90);
                if !lines.is_empty() {
                    return Some(TitleGlyphs { collapsed: true, button: button.h, lines });
                }
            }
        }
    }
    None
}

/// The lines of text in `rect` (runs of rows with ink), each cut into glyphs at blank columns.
fn glyph_lines(frame: &Frame, rect: Rect, is_text: impl Fn(&Rgba<u8>) -> bool) -> Vec<Vec<(u32, Mask)>> {
    let (x0, y0, w, h) = rect.to_pixels(frame.width(), frame.height());
    let inked_row = |y: u32| (x0..x0 + w).any(|x| is_text(frame.get_pixel(x, y)));
    let mut rows: Vec<(u32, u32)> = Vec::new();
    let mut start = None;
    for y in y0..=y0 + h {
        match (y < y0 + h && inked_row(y), start) {
            (true, None) => start = Some(y),
            (false, Some(top)) => {
                rows.push((top, y));
                start = None;
            }
            _ => {}
        }
    }
    // Specks a pixel or two tall aren't lines of text.
    let tallest = rows.iter().map(|(t, b)| b - t).max().unwrap_or(0);
    rows.retain(|(t, b)| (b - t) * 2 >= tallest);
    rows.into_iter()
        .map(|(top, bottom)| {
            let line = Rect::from_edges(x0 as f32, top as f32, (x0 + w) as f32, bottom as f32);
            let mut previous = x0;
            ink_columns(frame, line, &is_text)
                .into_iter()
                .map(|(left, right)| {
                    let gap = left - previous;
                    previous = right;
                    (gap, Mask::new(frame, (left, right), (top, bottom), &is_text))
                })
                .collect()
        })
        .collect()
}

/// Where the minimap's title is, found as [`read`] finds it, and whether it is the collapsed
/// bar's one line: for readers other than Windows OCR.
pub fn title_area(frame: &Frame) -> Option<(Rect, bool)> {
    for is_orange in [is_button_orange as fn(&Rgba<u8>) -> bool, is_button_orange_through_video] {
        for button in world_buttons(frame, is_orange) {
            if let Some(band) = expanded_band(frame, button) {
                return Some((band, false));
            } else if let Some(bar) = collapsed_bar(frame, button) {
                return Some((bar, true));
            }
        }
    }
    None
}

/// The expanded minimap's name band and the WORLD button's height, for readers that look below
/// it at the map picture. `None` while the minimap is collapsed or not on screen.
pub fn expanded_band_and_button(frame: &Frame) -> Option<(Rect, f32)> {
    for is_orange in [
        is_button_orange as fn(&Rgba<u8>) -> bool,
        is_button_orange_through_video,
    ] {
        for button in world_buttons(frame, is_orange) {
            if let Some(band) = expanded_band(frame, button) {
                return Some((band, button.h));
            }
        }
    }
    None
}

/// Orange blocks shaped like the WORLD button, largest first.
fn world_buttons(frame: &Frame, is_orange: fn(&Rgba<u8>) -> bool) -> Vec<Rect> {
    let whole = Rect::new(0.0, 0.0, frame.width() as f32, frame.height() as f32);
    let min_height = frame.height() as f32 * 0.006;
    let mut buttons: Vec<Rect> = color::find_blocks(frame, whole, 2, is_orange)
        .into_iter()
        .filter(|b| b.h >= min_height && BUTTON_ASPECT.contains(&(b.w / b.h)))
        .filter(|b| share(frame, *b, is_orange) >= BUTTON_FILL)
        .collect();
    buttons.sort_by(|a, b| (b.w * b.h).total_cmp(&(a.w * a.h)));
    buttons
}

/// The expanded minimap's blue name band: its rows are found below the button, its left edge
/// where the blue gives way to the emblem (or the frame, for maps without one).
fn expanded_band(frame: &Frame, button: Rect) -> Option<Rect> {
    let h = button.h;
    let (top, bottom) = band_rows(frame, button, 1.0 * h, 8.0 * h)?;
    if bottom - top < 2.5 * h {
        return None;
    }
    let rows = Rect::from_edges(0.0, top, 0.0, bottom);
    let left = run_left(frame, rows, button.x, button.x - MAX_WIDTH * h, 0.0, 0.25, is_panel_blue)?;
    Some(Rect::from_edges(left, top, button.right(), bottom))
}

/// The collapsed minimap's grey title bar, up to the minimise and maximise buttons left of WORLD.
fn collapsed_bar(frame: &Frame, button: Rect) -> Option<Rect> {
    let h = button.h;
    let probe = Rect::from_edges(button.x - 6.0 * h, button.y, button.x - 3.0 * h, button.bottom());
    if share(frame, probe, is_bar_grey) < 0.35 {
        return None;
    }
    let (top, bottom) = (button.y - 0.4 * h, button.bottom() + 0.4 * h);
    let right = button.x - 2.9 * h;
    let rows = Rect::from_edges(0.0, top, 0.0, bottom);
    // Words leave short gaps of bare grey columns between them.
    let left = run_left(frame, rows, right, button.x - MAX_WIDTH * h, h, 0.2, is_bar_grey)?;
    Some(Rect::from_edges(left, top, right, bottom))
}

fn read_expanded(frame: &Frame, ocr: &Ocr, band: Rect) -> Result<Option<MapReading>> {
    // The letters are white blended into the blue at their edges; the band itself is about 180
    // and the dark outline about 110, so 200 keeps whole strokes and nothing else.
    let lines = read_text(frame, ocr, band, |p| preprocess::luminance(p) >= 200)?;
    let texts: Vec<String> = lines.iter().map(|l| clean(&l.text)).filter(|t| t.len() >= 2).collect();
    let reading = match texts.as_slice() {
        [] => return Ok(None),
        [name] => MapReading { street: None, name: name.clone(), collapsed: false, rect: band, twin: None },
        [street, rest @ ..] => {
            MapReading { street: Some(street.clone()), name: rest.join(" "), collapsed: false, rect: band, twin: None }
        }
    };
    Ok(Some(reading))
}

fn read_collapsed(frame: &Frame, ocr: &Ocr, bar: Rect) -> Result<Option<MapReading>> {
    let lines = read_text(frame, ocr, bar, |p| preprocess::luminance(p) <= 90)?;
    let text = lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>().join(" ");
    Ok(split_title(&text).map(|(street, name)| MapReading { street, name, collapsed: true, rect: bar, twin: None }))
}

/// OCR of the text `is_text` keeps inside `rect`, read at several sizes and merged word by
/// word. Each size misreads or drops different words (`City` as `Citi/`, a trailing `1>`), so
/// every word takes the reading most passes agree on, and a word only one pass saw is kept.
fn read_text(frame: &Frame, ocr: &Ocr, rect: Rect, is_text: impl Fn(&Rgba<u8>) -> bool) -> Result<Vec<Line>> {
    use imageops::FilterType::{CatmullRom, Nearest, Triangle};
    let mut passes = Vec::new();
    for (scale, filter) in [(3, CatmullRom), (3, Triangle), (2, Triangle), (1, Nearest)] {
        passes.push(ocr.words_in(frame, rect, scale as f32, |crop| {
            let keyed = preprocess::keep(crop, &is_text);
            preprocess::pad(&imageops::resize(&keyed, keyed.width() * scale, keyed.height() * scale, filter), 24)
        })?);
    }
    Ok(group_lines(&merge_passes(&passes)))
}

/// Matches words across OCR passes by where they sit, and gives each place the text most
/// passes read there, the earliest pass breaking ties.
fn merge_passes(passes: &[Vec<Word>]) -> Vec<Word> {
    struct Slot {
        rect: Rect,
        readings: Vec<String>,
    }
    // Passes put the same word up to a line's height apart vertically (`Hidden` at y 65 in one and
    // 53 in another, 20 tall), so words match by how far apart their centres are, not by overlap.
    let same_place = |a: &Rect, b: &Rect| {
        let across = (a.right().min(b.right()) - a.x.max(b.x)).max(0.0);
        let apart = ((a.y + a.h / 2.0) - (b.y + b.h / 2.0)).abs();
        apart <= 0.75 * a.h.min(b.h) && across >= 0.5 * a.w.min(b.w)
    };
    let mut slots: Vec<Slot> = Vec::new();
    // Lone marks are noise, except the colon that splits a collapsed title.
    let meaningful = |w: &&Word| w.text.contains(':') || w.text.chars().any(char::is_alphanumeric);
    for word in passes.iter().flatten().filter(meaningful) {
        match slots.iter_mut().find(|s| same_place(&s.rect, &word.rect)) {
            Some(slot) => slot.readings.push(word.text.clone()),
            None => slots.push(Slot { rect: word.rect, readings: vec![word.text.clone()] }),
        }
    }
    slots
        .into_iter()
        .map(|slot| {
            let votes = |text: &String| slot.readings.iter().filter(|r| *r == text).count();
            let mut best = &slot.readings[0];
            for reading in &slot.readings {
                if votes(reading) > votes(best) {
                    best = reading;
                }
            }
            Word { text: best.clone(), rect: slot.rect }
        })
        .collect()
}

/// Splits a collapsed title such as `Victoria Road : Henesys` at its colon.
fn split_title(text: &str) -> Option<(Option<String>, String)> {
    let (street, name) = match text.split_once(':') {
        Some((street, name)) => (Some(clean(street)).filter(|s| s.len() >= 2), clean(name)),
        None => (None, clean(text)),
    };
    (name.len() >= 2).then_some((street, name))
}

/// Tidies OCR spacing and stray marks at either end, keeping the `<>` some names end with.
fn clean(text: &str) -> String {
    let trimmed = text.trim_matches(|c: char| !c.is_alphanumeric() && !"<>()'".contains(c));
    // OCR tends to pad brackets: `< Area 1 >`.
    trimmed.split_whitespace().collect::<Vec<_>>().join(" ").replace("< ", "<").replace(" >", ">")
}

/// The rows of the name band under `button`, starting within `search` of it and lasting at most
/// `max`. Rows are judged across the button's width because a long name reaches under the
/// button: letters cover most of a row but never all of it, while the frame covers all of it.
fn band_rows(frame: &Frame, button: Rect, search: f32, max: f32) -> Option<(f32, f32)> {
    let height = frame.height();
    let is_band = |y: u32| share(frame, Rect::new(button.x, y as f32, button.w, 1.0), is_panel_blue) >= BAND_ROW;
    let from = button.bottom().max(0.0) as u32;
    let top = (from..(from + search as u32).min(height)).find(|&y| is_band(y))?;
    let limit = (top + max as u32).min(height);
    // The second line's letters can cover nearly a whole row under the button (0.06 on
    // `An Empty House`), so short runs of rows that fail are bridged, not the end of the band.
    let gap = (button.h * BAND_GAP) as u32;
    let mut bottom = top + 1;
    for y in top..limit {
        if is_band(y) {
            bottom = y + 1;
        } else if y - bottom >= gap {
            break;
        }
    }
    Some((top as f32, bottom as f32))
}

/// Walks left from column `start` to find where a run of columns, each with at least
/// `min_share` of `matches` pixels across `rows`, ends. Gaps up to `max_gap` wide are bridged.
fn run_left(
    frame: &Frame,
    rows: Rect,
    start: f32,
    limit: f32,
    max_gap: f32,
    min_share: f32,
    matches: impl Fn(&Rgba<u8>) -> bool,
) -> Option<f32> {
    let (top, bottom) = (rows.y.max(0.0) as u32, (rows.bottom() as u32).min(frame.height()));
    if bottom <= top {
        return None;
    }
    let column = |x: u32| {
        let hits = (top..bottom).filter(|&y| matches(frame.get_pixel(x, y))).count();
        hits as f32 >= min_share * (bottom - top) as f32
    };
    let start = (start.max(0.0) as u32).min(frame.width().checked_sub(1)?);
    let limit = limit.max(0.0) as u32;
    let mut left = None;
    let mut x = start;
    while x >= limit {
        if column(x) {
            left = Some(x);
        } else if left.is_none_or(|l| (l - x) as f32 > max_gap) {
            break;
        }
        if x == 0 {
            break;
        }
        x -= 1;
    }
    left.map(|l| l as f32)
}

/// Share of `rect`'s pixels that `matches` accepts.
fn share(frame: &Frame, rect: Rect, matches: impl Fn(&Rgba<u8>) -> bool) -> f32 {
    let (x, y, w, h) = rect.to_pixels(frame.width(), frame.height());
    if w == 0 || h == 0 {
        return 0.0;
    }
    let hits = (y..y + h)
        .flat_map(|py| (x..x + w).map(move |px| (px, py)))
        .filter(|&(px, py)| matches(frame.get_pixel(px, py)))
        .count();
    hits as f32 / (w * h) as f32
}

fn near(px: &Rgba<u8>, target: [u8; 3], tolerance: u8) -> bool {
    px.0.iter().zip(target).all(|(&c, t)| c.abs_diff(t) <= tolerance)
}

/// The WORLD button's orange, (221, 153, 17) on a clean capture.
fn is_button_orange(px: &Rgba<u8>) -> bool {
    // Usually flat (221, 153, 17); at UI Size Default Ratio the button's gradient shows, down
    // to (215, 139, 0).
    near(px, [221, 153, 17], 16) || near(px, [216, 141, 2], 8)
}

/// The WORLD button's orange in a browser's window share, where only about 60% of its pixels
/// stay within [`is_button_orange`].
fn is_button_orange_through_video(px: &Rgba<u8>) -> bool {
    color::like_through_video(px, [221, 153, 17], 14.0)
}

/// The expanded name band, (153, 187, 204).
fn is_panel_blue(px: &Rgba<u8>) -> bool {
    near(px, [153, 187, 204], 12)
}

/// The collapsed title bar, (221, 221, 221).
fn is_bar_grey(px: &Rgba<u8>) -> bool {
    near(px, [221, 221, 221], 10)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collapsed_titles() {
        assert_eq!(
            split_title("Victoria Road : Kerning City Self-Defence Item Store"),
            Some((Some("Victoria Road".into()), "Kerning City Self-Defence Item Store".into()))
        );
        assert_eq!(split_title("Henesys"), Some((None, "Henesys".into())));
        assert_eq!(split_title(" : "), None);
    }

    #[test]
    fn cleans_spacing_and_brackets() {
        assert_eq!(clean("Line 1  < Area 1 >"), "Line 1 <Area 1>");
        assert_eq!(clean("• Henesys ."), "Henesys");
    }

    #[test]
    fn passes_vote_per_word_and_keep_words_only_one_saw() {
        let word = |text: &str, x: f32| Word { text: text.into(), rect: Rect::new(x, 0.0, 40.0, 16.0) };
        let passes = vec![
            vec![word("Kerning", 0.0), word("City", 50.0)],
            vec![word("Kerning", 1.0), word("Citi/", 51.0)],
            vec![word("Kerninq", 0.0), word("City", 49.0), word("1>", 100.0)],
        ];
        let merged: Vec<String> = merge_passes(&passes).into_iter().map(|w| w.text).collect();
        assert_eq!(merged, ["Kerning", "City", "1>"]);
    }

    #[test]
    fn passes_that_place_words_a_little_apart_still_agree() {
        // Measured on `Hidden Street` / `Pig Park`: the same words sit up to 12 px apart.
        let word = |text: &str, x: f32, y: f32, w: f32| Word { text: text.into(), rect: Rect::new(x, y, w, 20.0) };
        let passes = vec![
            vec![word("Hidden", 101.0, 65.0, 77.0), word("Pig", 102.0, 94.0, 35.0)],
            vec![word("Hidden", 102.0, 53.0, 77.0), word("Pig", 101.0, 81.0, 35.0)],
        ];
        let merged: Vec<String> = merge_passes(&passes).into_iter().map(|w| w.text).collect();
        assert_eq!(merged, ["Hidden", "Pig"]);
    }

    /// A drawn minimap: the WORLD button over a blue band, with no text to read.
    fn minimap(collapsed: bool) -> Frame {
        Frame::from_fn(400, 200, |x, y| {
            let button = (300..368).contains(&x) && (20..40).contains(&y);
            if button {
                Rgba([221, 153, 17, 255])
            } else if collapsed && (0..380).contains(&x) && (12..48).contains(&y) {
                Rgba([221, 221, 221, 255])
            } else if !collapsed && (6..376).contains(&x) && (46..130).contains(&y) {
                Rgba([153, 187, 204, 255])
            } else {
                Rgba([30, 40, 50, 255])
            }
        })
    }

    #[test]
    fn finds_the_expanded_band() {
        let frame = minimap(false);
        let buttons = world_buttons(&frame, is_button_orange);
        assert_eq!(buttons, vec![Rect::new(300.0, 20.0, 68.0, 20.0)]);
        assert_eq!(expanded_band(&frame, buttons[0]), Some(Rect::from_edges(6.0, 46.0, 368.0, 130.0)));
        assert_eq!(collapsed_bar(&frame, buttons[0]), None);
    }

    #[test]
    fn a_long_name_under_the_button_keeps_the_whole_band() {
        let mut frame = minimap(false);
        // Letters reaching under the button: most of each row, as on `Mushroom Town - West Entrance`.
        for y in 88..108 {
            for x in 300..360 {
                frame.put_pixel(x, y, Rgba([255, 255, 255, 255]));
            }
        }
        let button = world_buttons(&frame, is_button_orange)[0];
        assert_eq!(expanded_band(&frame, button), Some(Rect::from_edges(6.0, 46.0, 368.0, 130.0)));
    }

    #[test]
    fn finds_the_collapsed_bar() {
        let frame = minimap(true);
        let button = world_buttons(&frame, is_button_orange)[0];
        assert_eq!(expanded_band(&frame, button), None);
        assert_eq!(collapsed_bar(&frame, button), Some(Rect::from_edges(0.0, 12.0, 242.0, 48.0)));
    }
}
