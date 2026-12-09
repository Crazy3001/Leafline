//! Where the player's own yellow dot sits on the expanded minimap, as a share of the map picture
//! (0 to 1 across and down), for the heat map of where the player trained. Only the player's own
//! dot is looked for: other players' red dots, NPCs' green pills and portals are left alone, and
//! nothing here notes who else is on the map. The position stays on the player's PC.
//!
//! The picture is found below the minimap's blue name band, inside its white border. The dot is a
//! flat yellow sprite, core (255, 221, 68) and ring (255, 238, 34), about six canvas pixels across,
//! where the WORLD button is ten tall.

use image::Rgba;
use serde::Serialize;

use super::map;
use crate::vision::{Frame, Rect, color};

/// The player's dot is about this many WORLD button heights across.
const DOT_SIZE: f32 = 0.7;
/// Share of the pixels just round the dot that its near-black outline darkens: 0.62 on real
/// frames, against at most 0.28 for yellow scenery such as mushroom roofs.
const OUTLINED: f32 = 0.45;

/// The player's dot on the minimap.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MinimapDot {
    /// The dot's centre as a share of the map picture's width and height, 0 to 1.
    pub x: f32,
    pub y: f32,
    /// The map picture inside its white border, in frame pixels.
    pub picture: Rect,
}

/// The player's dot in `frame`, while the minimap is expanded and the dot is in view.
pub fn read(frame: &Frame) -> Option<MinimapDot> {
    let (band, button) = map::expanded_band_and_button(frame)?;
    let picture = picture_box(frame, band, button)?;
    let dot = find_dot(frame, picture, button)?;
    Some(MinimapDot {
        x: ((dot.center_x() - picture.x) / picture.w).clamp(0.0, 1.0),
        y: ((dot.center_y() - picture.y) / picture.h).clamp(0.0, 1.0),
        picture,
    })
}

/// The map picture: the inside of the white border below the name `band`. Found from the white
/// row at the border's top, which runs the picture's whole width, then each side's white columns.
fn picture_box(frame: &Frame, band: Rect, button: f32) -> Option<Rect> {
    let (fw, fh) = (frame.width() as i64, frame.height() as i64);
    let white = |x: i64, y: i64| {
        x >= 0 && y >= 0 && x < fw && y < fh && is_border_white(frame.get_pixel(x as u32, y as u32))
    };
    let cx = band.center_x() as i64;
    let start = band.bottom() as i64;
    let reach = (2.0 * button).ceil() as i64;
    // The border's top: the first white rows below the band.
    let border_top = (start..start + reach).find(|&y| (cx - 2..=cx + 2).all(|x| white(x, y)))?;
    let top = (border_top..border_top + reach).find(|&y| !white(cx, y))?;
    // The border's rows run white from its left to its right; the widest, as an NPC's or portal's
    // mark at the picture's top edge can bleed into the row next to it.
    let run = |y: i64| {
        let (mut l, mut r) = (cx, cx);
        while white(l - 1, y) {
            l -= 1;
        }
        while white(r + 1, y) {
            r += 1;
        }
        (l, r)
    };
    let (left_edge, right_edge) = (border_top..top).map(run).max_by_key(|(l, r)| r - l)?;
    // Inside the picture, each side's border is the white run met coming in from outside (the
    // window's frame line or the grey below the band may come before it).
    let probe = top + (button / 2.0) as i64;
    let inward = |from: i64, step: i64| {
        let mut x = from;
        while x != cx && !white(x, probe) {
            x += step;
        }
        while x != cx && white(x, probe) {
            x += step;
        }
        x
    };
    let (left, right) = (inward(left_edge, 1), inward(right_edge, -1));
    // The bottom border is the first row white across the picture's whole width (the window's
    // light grey frame below it is nearly as bright, so the border's own run can't be followed).
    let width = (right - left + 1).max(1);
    let row_white =
        |y: i64| (left..=right).filter(|&x| white(x, y)).count() as i64 * 20 >= width * 19;
    let bottom = (top + 1..fh).find(|&y| row_white(y))?;
    let picture = Rect::from_edges(left as f32, top as f32, (right + 1) as f32, bottom as f32);
    (picture.w >= 3.0 * button && picture.h >= 2.0 * button).then_some(picture)
}

/// The player's dot inside `picture`: a block of the dot's yellow near its size, the closest to
/// it when the picture holds other yellow.
fn find_dot(frame: &Frame, picture: Rect, button: f32) -> Option<Rect> {
    let size = DOT_SIZE * button;
    color::find_blocks(frame, picture, 1, is_dot_yellow)
        .into_iter()
        .filter(|b| {
            (0.35 * size..=1.7 * size).contains(&b.w) && (0.35 * size..=1.7 * size).contains(&b.h)
        })
        .filter(|b| (0.6..=1.6).contains(&(b.w / b.h)))
        .filter(|b| outline_share(frame, *b) >= OUTLINED)
        .min_by(|a, b| {
            let off = |r: &Rect| (r.w - size).abs() + (r.h - size).abs();
            off(a).total_cmp(&off(b))
        })
}

/// How much of the ring of pixels just outside `block` is near black, as the dot's outline is.
fn outline_share(frame: &Frame, block: Rect) -> f32 {
    let (x0, y0) = (block.x as i64 - 1, block.y as i64 - 1);
    let (x1, y1) = (block.right() as i64, block.bottom() as i64);
    let (fw, fh) = (frame.width() as i64, frame.height() as i64);
    let ring = (y0..=y1)
        .flat_map(|y| (x0..=x1).map(move |x| (x, y)))
        .filter(|&(x, y)| x == x0 || x == x1 || y == y0 || y == y1)
        .filter(|&(x, y)| x >= 0 && y >= 0 && x < fw && y < fh);
    let (mut dark, mut all) = (0u32, 0u32);
    for (x, y) in ring {
        all += 1;
        if frame.get_pixel(x as u32, y as u32).0[..3]
            .iter()
            .all(|&c| c < 90)
        {
            dark += 1;
        }
    }
    if all == 0 {
        0.0
    } else {
        dark as f32 / all as f32
    }
}

/// The border round the map picture, (255, 255, 255), a little softer through a window share.
fn is_border_white(px: &Rgba<u8>) -> bool {
    px.0[..3].iter().all(|&c| c >= 225)
}

/// The dot's core (255, 221, 68) and ring (255, 238, 34), and what a window share makes of them.
/// Other players' red (240, 0, 0) and NPCs' green fail it.
fn is_dot_yellow(px: &Rgba<u8>) -> bool {
    let [r, g, b, _] = px.0;
    r >= 220 && g >= 190 && b <= 130 && r.saturating_sub(b) >= 110
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::RgbaImage;

    const BUTTON: f32 = 20.0;

    /// A made-up minimap: a blue band, a white border, a dark picture with dots drawn on it.
    fn minimap() -> (RgbaImage, Rect) {
        let mut frame = RgbaImage::from_pixel(400, 420, Rgba([40, 50, 60, 255]));
        let fill = |f: &mut RgbaImage, x0: u32, y0: u32, x1: u32, y1: u32, c: [u8; 3]| {
            for y in y0..y1 {
                for x in x0..x1 {
                    f.put_pixel(x, y, Rgba([c[0], c[1], c[2], 255]));
                }
            }
        };
        fill(&mut frame, 60, 40, 352, 132, [153, 187, 204]);
        fill(&mut frame, 6, 140, 360, 372, [255, 255, 255]);
        fill(&mut frame, 12, 144, 354, 368, [30, 40, 70]);
        (frame, Rect::from_edges(60.0, 40.0, 352.0, 132.0))
    }

    fn dot(frame: &mut RgbaImage, cx: u32, cy: u32, colour: [u8; 3]) {
        for y in cy - 6..cy + 6 {
            for x in cx - 6..cx + 6 {
                let edge = x == cx - 6 || x == cx + 5 || y == cy - 6 || y == cy + 5;
                let c = if edge { [51, 51, 51] } else { colour };
                frame.put_pixel(x, y, Rgba([c[0], c[1], c[2], 255]));
            }
        }
    }

    #[test]
    fn finds_the_picture_inside_its_border() {
        let (frame, band) = minimap();
        let picture = picture_box(&frame, band, BUTTON).expect("picture");
        assert_eq!(
            (picture.x, picture.y, picture.right(), picture.bottom()),
            (12.0, 144.0, 354.0, 368.0)
        );
    }

    #[test]
    fn finds_the_yellow_dot_and_not_the_red() {
        let (mut frame, band) = minimap();
        dot(&mut frame, 67, 340, [240, 0, 0]);
        dot(&mut frame, 205, 243, [255, 221, 68]);
        let picture = picture_box(&frame, band, BUTTON).unwrap();
        let found = find_dot(&frame, picture, BUTTON).expect("dot");
        assert!(
            (found.center_x() - 205.0).abs() <= 1.0 && (found.center_y() - 243.0).abs() <= 1.0,
            "{found:?}"
        );
    }

    #[test]
    fn no_dot_with_only_others_on_the_map() {
        let (mut frame, band) = minimap();
        dot(&mut frame, 67, 340, [240, 0, 0]);
        dot(&mut frame, 120, 200, [60, 200, 60]);
        let picture = picture_box(&frame, band, BUTTON).unwrap();
        assert!(find_dot(&frame, picture, BUTTON).is_none());
    }

    #[test]
    fn yellow_scenery_without_an_outline_is_no_dot() {
        let (mut frame, band) = minimap();
        for y in 200..210 {
            for x in 100..112 {
                frame.put_pixel(x, y, Rgba([245, 200, 50, 255]));
            }
        }
        for y in 200..212 {
            for x in 98..114 {
                if !(100..112).contains(&x) || !(200..210).contains(&y) {
                    frame.put_pixel(x, y, Rgba([150, 100, 40, 255]));
                }
            }
        }
        let picture = picture_box(&frame, band, BUTTON).unwrap();
        assert!(find_dot(&frame, picture, BUTTON).is_none());
    }

    #[test]
    fn a_big_yellow_patch_is_no_dot() {
        let (mut frame, band) = minimap();
        for y in 200..260 {
            for x in 100..200 {
                frame.put_pixel(x, y, Rgba([250, 220, 60, 255]));
            }
        }
        let picture = picture_box(&frame, band, BUTTON).unwrap();
        assert!(find_dot(&frame, picture, BUTTON).is_none());
    }
}
