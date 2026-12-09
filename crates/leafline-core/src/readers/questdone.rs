//! The game's "Quest Complete!" notice: a red box over the bottom bar, its tail on the quest
//! button, that shows for a few seconds once a quest's goals are met. It names the quest on its
//! first line, cut short with `...` when long, and says `Quest Complete!` on its second. It means
//! the quest is ready to hand in, not handed in: it showed for a talk-only quest seconds after it
//! was accepted (2026-12-08 screenshots). It is game UI, not chat.
//!
//! The box is found by its colour: a nearly solid red fill (scenery shows faintly through it)
//! with white text. Red elsewhere on screen (monsters, signs, the HP bar) is too small, too thin
//! or too broken up, and the second line has to read `Quest Complete!` besides.

use image::{Rgba, imageops};
use serde::Serialize;

use crate::error::Result;
use crate::readers::text::similarity;
use crate::vision::{Frame, Ocr, Rect, color, preprocess};

/// The notice is drawn over the bottom of the window, above the chat bar.
const SEARCH_TOP: f32 = 0.5;
/// Its fill's height as a part of the window's: 0.045 at 1440p with UI Size Ideal Ratio.
const MIN_HEIGHT: f32 = 0.025;
const MAX_HEIGHT: f32 = 0.09;
/// Red runs this long (in window heights) make up the fill; the text breaks it into shorter ones
/// only on its left, so the runs right of the text still tie the box together.
const MIN_RUN: f32 = 0.02;
/// The part of the fill's box that is red. The notice measured 0.77 and the most of anything else
/// in 72 screenshots was 0.58.
const MIN_FILL: f32 = 0.66;
/// The text starts right of the lightbulb, about 0.78 of the fill's height in from its left.
const TEXT_LEFT: f32 = 0.6;
/// Lines of text are read enlarged without smoothing.
const SCALE: u32 = 4;

/// What the notice says: the quest's name as drawn, without the dots.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestDone {
    pub title: String,
    /// The game cut the name short.
    pub cut: bool,
}

/// Where the notice's lines of text are, in the window.
#[derive(Debug, Clone, PartialEq)]
pub struct Notice {
    pub lines: Vec<Rect>,
}

/// The notice's red: strong red with little green or blue, as drawn over scenery.
fn is_fill(px: &Rgba<u8>) -> bool {
    let [r, g, b, _] = px.0.map(i16::from);
    r >= 150 && r - g.max(b) >= 100
}

/// Its white text, with the pinkish edges smoothing leaves on red.
pub fn is_text(px: &Rgba<u8>) -> bool {
    let [r, g, b, _] = px.0;
    r >= 200 && g >= 150 && b >= 140
}

/// The notice on screen, if one is.
pub fn find(frame: &Frame) -> Option<Notice> {
    let (width, height) = (frame.width() as f32, frame.height() as f32);
    let below = Rect::new(0.0, height * SEARCH_TOP, width, height * (1.0 - SEARCH_TOP));
    let min_run = (MIN_RUN * height).max(8.0) as u32;
    color::find_blocks(frame, below, min_run, is_fill).into_iter().find_map(|block| notice(frame, block))
}

fn notice(frame: &Frame, block: Rect) -> Option<Notice> {
    let height = frame.height() as f32;
    let (x0, y0, w, h) = block.to_pixels(frame.width(), frame.height());
    if w < 8 || h < 8 {
        return None;
    }
    // The fill's own rows: the tail hangs below them on the right, never at the left edge.
    let edge = x0 + 3;
    let body: Vec<u32> = (y0..y0 + h).filter(|&y| is_fill(frame.get_pixel(edge, y))).collect();
    let (&top, &bottom) = (body.first()?, body.last()?);
    let body_h = bottom + 1 - top;
    let fh = body_h as f32;
    if !(MIN_HEIGHT * height..=MAX_HEIGHT * height).contains(&fh) || (w as f32) < 2.5 * fh || (w as f32) > 9.0 * fh {
        return None;
    }
    let red = (top..=bottom).flat_map(|y| (x0..x0 + w).map(move |x| (x, y))).filter(|&(x, y)| is_fill(frame.get_pixel(x, y))).count();
    if (red as f32) < MIN_FILL * (w * body_h) as f32 {
        return None;
    }
    let left = x0 + (TEXT_LEFT * fh) as u32;
    let right = x0 + w - (0.08 * fh) as u32;
    let inked: Vec<bool> =
        (top + 2..bottom.saturating_sub(1)).map(|y| (left..right).any(|x| is_text(frame.get_pixel(x, y)))).collect();
    let mut lines = Vec::new();
    let mut start = None;
    for (i, &ink) in inked.iter().chain([false].iter()).enumerate() {
        match (ink, start) {
            (true, None) => start = Some(i),
            (false, Some(s)) => {
                if (i - s) as f32 >= 0.12 * fh {
                    let y = (top + 2 + s as u32) as f32;
                    lines.push(Rect::new(left as f32, y - 2.0, (right - left) as f32, (i - s) as f32 + 4.0));
                }
                start = None;
            }
            _ => {}
        }
    }
    (lines.len() >= 2).then_some(Notice { lines })
}

/// A line of the notice keyed to black text on white, enlarged and padded for OCR.
pub fn prepared(crop: &Frame) -> Frame {
    let keyed = preprocess::keep(crop, is_text);
    let (w, h) = (keyed.width() * SCALE, keyed.height() * SCALE);
    preprocess::pad(&imageops::resize(&keyed, w, h, imageops::FilterType::Nearest), 24)
}

/// What the notice's lines say, read in order, as the quest's name; `None` unless the last line
/// reads `Quest Complete!`.
pub fn settle(lines: &[String]) -> Option<QuestDone> {
    let (last, name) = lines.split_last()?;
    let squashed: String = last.chars().filter(char::is_ascii_alphabetic).collect::<String>().to_lowercase();
    if similarity(&squashed, "questcomplete") < 0.75 {
        return None;
    }
    let name = name.iter().map(|l| l.trim()).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" ");
    let trimmed = name.trim_end_matches(['.', '…', ' ', ',']);
    let cut = trimmed.len() < name.len() && name.trim_end().ends_with(['.', '…']);
    let title = trimmed.trim().to_string();
    (title.chars().filter(char::is_ascii_alphanumeric).count() >= 3).then_some(QuestDone { title, cut })
}

/// Reads the notice in `frame` with `ocr`, if one is there.
pub fn read(frame: &Frame, ocr: &Ocr) -> Result<Option<QuestDone>> {
    let Some(notice) = find(frame) else { return Ok(None) };
    let mut lines = Vec::new();
    for line in &notice.lines {
        let words = ocr.words_in(frame, *line, SCALE as f32, prepared)?;
        lines.push(words.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" "));
    }
    Ok(settle(&lines))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(lines: &[&str]) -> Vec<String> {
        lines.iter().map(|l| l.to_string()).collect()
    }

    #[test]
    fn a_cut_name_over_quest_complete() {
        let done = settle(&s(&["A Report for the...", "Quest Complete!"])).unwrap();
        assert_eq!(done, QuestDone { title: "A Report for the".into(), cut: true });
        let whole = settle(&s(&["Mai's First Lesson", "Quest Cornplete!"])).unwrap();
        assert_eq!(whole, QuestDone { title: "Mai's First Lesson".into(), cut: false });
    }

    #[test]
    fn other_red_boxes_say_something_else() {
        assert_eq!(settle(&s(&["A Report for the...", "Level Up!"])), None);
        assert_eq!(settle(&s(&["Quest Complete!"])), None);
        assert_eq!(settle(&s(&["..", "Quest Complete!"])), None);
    }

    /// A made-up notice drawn the way the game draws it: red fill with a white frame, a tail on
    /// the right, and two lines of white blocks for text, over green scenery.
    fn drawn() -> Frame {
        let (w, h) = (1280, 720);
        let mut frame = Frame::from_pixel(w, h, Rgba([30, 90, 40, 255]));
        let (bx, by, bw, bh) = (660, 620, 168, 33);
        for y in by - 1..by + bh + 1 {
            for x in bx - 1..bx + bw + 1 {
                frame.put_pixel(x, y, Rgba([240, 235, 235, 255]));
            }
        }
        for y in by..by + bh {
            for x in bx..bx + bw {
                frame.put_pixel(x, y, Rgba([224, 44, 28, 255]));
            }
        }
        for y in by + bh..by + bh + 5 {
            for x in bx + 130..bx + 136 {
                frame.put_pixel(x, y, Rgba([224, 44, 28, 255]));
            }
        }
        for (top, len) in [(by + 6, 90), (by + 18, 80)] {
            for y in top..top + 8 {
                for x in (bx + 26..bx + 26 + len).filter(|x| x % 4 != 0) {
                    frame.put_pixel(x, y, Rgba([250, 250, 250, 255]));
                }
            }
        }
        frame
    }

    #[test]
    fn finds_the_red_box_and_its_two_lines() {
        let notice = find(&drawn()).unwrap();
        assert_eq!(notice.lines.len(), 2);
        assert!(notice.lines[0].y < notice.lines[1].y);
        assert!(find(&Frame::from_pixel(1280, 720, Rgba([30, 90, 40, 255]))).is_none());
    }

    #[test]
    fn colours() {
        assert!(is_fill(&Rgba([224, 44, 28, 255])) && is_fill(&Rgba([190, 26, 1, 255])));
        assert!(!is_fill(&Rgba([240, 150, 40, 255])) && !is_fill(&Rgba([140, 30, 30, 255])));
        assert!(is_text(&Rgba([255, 211, 205, 255])) && !is_text(&Rgba([224, 44, 28, 255])));
    }
}
