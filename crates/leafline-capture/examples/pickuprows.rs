//! Prints, for each picture, every Pickup Log row as the website reads it (the game-font glyphs,
//! `?` for one it doesn't know) and as the program does (Windows OCR), to find misreads.
//! Pictures stay on this PC; nothing is written.
//!
//!     cargo run --release -p leafline-capture --example pickuprows -- <picture or folder>... [--save dir]
//!
//! With `--save`, each row's picture is written there as the OCR sees it, for a closer look.

use std::path::PathBuf;

use leafline_core::readers::pickup::{figure, font, look, parse, smooth, view};
use leafline_core::readers::{hud, ui};
use leafline_core::vision::{Frame, Ocr};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let save = args.iter().position(|a| a == "--save").and_then(|i| args.get(i + 1)).map(PathBuf::from);
    let mut paths: Vec<PathBuf> = Vec::new();
    for arg in args.iter().filter(|a| !a.starts_with("--") && Some(PathBuf::from(a.as_str())) != save) {
        let path = PathBuf::from(arg);
        if path.is_dir() {
            let mut inside: Vec<PathBuf> = std::fs::read_dir(&path).unwrap().filter_map(|e| Some(e.ok()?.path())).collect();
            inside.retain(|p| p.extension().is_some_and(|e| ["png", "jpg"].iter().any(|x| e.eq_ignore_ascii_case(x))));
            inside.sort();
            paths.extend(inside);
        } else {
            paths.push(path);
        }
    }
    let ocr = Ocr::new().expect("Windows OCR");
    for path in paths {
        let Ok(image) = image::open(&path) else { continue };
        let frame: Frame = image.to_rgba8();
        let scale = hud::locate(&frame).map(|l| ui::hud_scale(&frame, &l));
        let name = path.file_name().unwrap().to_string_lossy().to_string();
        let redrawn = view(&frame, scale);
        let (pic, full, area) = match &redrawn {
            Some(v) => (v, look::SMOOTHED_FULL, (0, 0, v.width(), v.height())),
            None => {
                let (w, h) = (frame.width() as f32, frame.height() as f32);
                (&frame, look::FULL, ((w * 0.7) as u32, (h * 0.6) as u32, w as u32, (h * 0.92) as u32))
            }
        };
        let Some(layout) = look::locate(pic, full, area) else {
            println!("{name}: scale {scale:?}, no log");
            continue;
        };
        println!("{name}: scale {scale:?}, smoothed {}, {layout:?}", redrawn.is_some());
        let rows = look::rows(pic, &layout);
        for (slot, row) in rows.iter().enumerate() {
            let Some(row) = row else { continue };
            let website = if full == look::SMOOTHED_FULL {
                look::line_strength(pic, &layout, slot).map(|s| {
                    let fig = smooth::figure(&s).and_then(|f| f.line());
                    format!("{:?} | {:?}", smooth::read_line(&s), fig)
                })
            } else {
                look::line_ink(pic, &layout, slot).map(|ink| {
                    let fig = figure::figure(&ink).and_then(|f| f.line());
                    let glyphs = font::read_glyphs(&ink.iter().map(|r| r.iter().rev().copied().collect()).collect::<Vec<Vec<bool>>>());
                    format!("{:?} all-glyphs {glyphs:?} | {:?}", font::read_line(&ink), fig)
                })
            };
            let program = look::line_picture_at(pic, &layout, slot, 3, look::INK_LEVEL).and_then(|p| {
                if let Some(dir) = &save {
                    let _ = p.save(dir.join(format!("{}-{slot}.png", path.file_stem().unwrap().to_string_lossy())));
                }
                let mut words = ocr.words(&p).ok()?;
                words.sort_by(|a, b| a.rect.x.total_cmp(&b.rect.x));
                Some(words.iter().map(|w| w.text.clone()).collect::<Vec<_>>().join(" "))
            });
            let parsed = program.as_deref().and_then(parse::parse);
            println!("  {slot} b{:.2} web {}", row.brightness, website.unwrap_or_default());
            println!("      ocr {program:?} -> {parsed:?}");
        }
    }
}
