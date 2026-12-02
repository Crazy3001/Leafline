//! Reads the Equipment window on saved frames and names what each slot holds, for tuning the
//! reader and matcher. Frames stay on this PC; nothing is written but standard output (and the
//! picture cache, which downloads what it lacks).
//!
//!     cargo run --release -p leafline-capture --example equipwindow -- <data folder> <pictures folder> <level> <frame>...
//!
//! The data folder holds OSMS's `items.json` and `skills.json`; the pictures folder is a copy of
//! the program's picture cache. EQUIPWINDOW_I420=1 reads each frame as a browser's video would
//! give it back (BT.601 limited range, colour for each square of four pixels, blended).

use std::collections::HashMap;

use leafline_core::build::catalog::Catalog;
use leafline_core::mapdata::osms::{Dataset, Records};
use leafline_core::mapdata::pictures::{PictureCache, PictureHttp, PictureIndex};
use leafline_core::mapdata::worn;
use leafline_core::readers::equipment;
use leafline_core::vision::Frame;
use serde_json::json;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (folder, pictures, level) = (&args[0], &args[1], args[2].parse::<u32>().ok());
    let mut dataset = Dataset::default();
    let mut skills = Vec::new();
    for file in ["items.json", "skills.json"] {
        let bytes = std::fs::read(format!("{folder}/{file}")).expect("a data file");
        match Records::parse(file, &bytes).expect("parse") {
            Records::Items(v) => dataset.items = v,
            Records::Skills(v) => skills = v,
            _ => {}
        }
    }
    let catalog = Catalog::new(skills, dataset.items.clone());
    let index = PictureIndex::new(&dataset);
    let cache = PictureCache::new(pictures.into(), PictureHttp::default());
    let mut images: HashMap<u32, image::RgbaImage> = HashMap::new();
    for path in &args[3..] {
        let Ok(frame) = image::open(path).map(|i| i.to_rgba8()) else { continue };
        let frame = if std::env::var("EQUIPWINDOW_I420").is_ok() { i420(&frame) } else { frame };
        let started = std::time::Instant::now();
        let read = equipment::read(&frame);
        let ms = started.elapsed().as_millis();
        let Some(window) = read else {
            println!("{}", json!({ "frame": path, "window": null, "ms": ms }));
            continue;
        };
        let bullets: Vec<String> = leafline_core::readers::tooltip::name_lines(&frame)
            .iter()
            .map(|n| {
                let (x, y) = (n.bullet.x + n.bullet.w / 2.0, n.bullet.center_y());
                let u = window.unit as f32;
                format!("bullet {x:.0},{y:.0} = line +{:.1},+{:.1} game px; slot {:?}", (x - window.line.x) / u, (y - window.line.y) / u, window.slot_at(x - 18.0 * u, y - 40.0 * u))
            })
            .collect();
        println!("{}", json!({ "frame": path, "tooltips": bullets }));
        let mut slots = Vec::new();
        for seen in &window.slots {
            if seen.empty() {
                slots.push(json!([format!("{:?}", seen.slot), "empty"]));
                continue;
            }
            let ids = worn::candidates(&catalog, seen.slot, level, &[]);
            for &id in &ids {
                if images.contains_key(&id) {
                    continue;
                }
                let Some(url) = index.resolve(&format!("/item/{id}")) else { continue };
                if let Ok(picture) = cache.get(url)
                    && let Ok(image) = image::load_from_memory(&picture.bytes)
                {
                    images.insert(id, image.to_rgba8());
                }
            }
            let candidates: Vec<(u32, &image::RgbaImage)> = ids.iter().filter_map(|id| Some((*id, images.get(id)?))).collect();
            let scored = worn::scores(&seen.picture, &candidates);
            let named = worn::name(&seen.picture, &candidates);
            let label = |id: u32| catalog.item(id).map_or(id.to_string(), |i| i.name.clone());
            slots.push(json!([
                format!("{:?}", seen.slot),
                named.map(|n| n.ids.iter().map(|&id| label(id)).collect::<Vec<_>>()),
                scored.iter().take(3).map(|(s, id)| format!("{} {s:.1}", label(*id))).collect::<Vec<_>>(),
                candidates.len(),
            ]));
        }
        println!(
            "{}",
            json!({ "frame": path, "unit": window.unit, "line": format!("{:?}", window.line), "tab": format!("{:?}", window.tab), "ms": ms, "slots": slots })
        );
    }
}

/// The frame as a browser's video gives it back: BT.601 limited range, colour kept for each
/// square of four pixels and blended back up.
fn i420(frame: &Frame) -> Frame {
    let (w, h) = frame.dimensions();
    let px = |x: u32, y: u32| {
        let p = frame.get_pixel(x.min(w - 1), y.min(h - 1)).0;
        [f32::from(p[0]), f32::from(p[1]), f32::from(p[2])]
    };
    let luma = |[r, g, b]: [f32; 3]| (16.0 + (65.481 * r + 128.553 * g + 24.966 * b) / 255.0).round();
    let (cw, ch) = (w.div_ceil(2), h.div_ceil(2));
    let mut cb = vec![0.0f32; (cw * ch) as usize];
    let mut cr = vec![0.0f32; (cw * ch) as usize];
    for cy in 0..ch {
        for cx in 0..cw {
            let (mut u, mut v) = (0.0, 0.0);
            for (dx, dy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
                let [r, g, b] = px(cx * 2 + dx, cy * 2 + dy);
                u += 128.0 + (-37.797 * r - 74.203 * g + 112.0 * b) / 255.0;
                v += 128.0 + (112.0 * r - 93.786 * g - 18.214 * b) / 255.0;
            }
            cb[(cy * cw + cx) as usize] = (u / 4.0).round();
            cr[(cy * cw + cx) as usize] = (v / 4.0).round();
        }
    }
    let chroma = |plane: &[f32], x: u32, y: u32| -> f32 {
        let fx = (x as f32 - 0.5) / 2.0;
        let fy = (y as f32 - 0.5) / 2.0;
        let (x0, y0) = (fx.floor().max(0.0) as u32, fy.floor().max(0.0) as u32);
        let (x1, y1) = ((x0 + 1).min(cw - 1), (y0 + 1).min(ch - 1));
        let (tx, ty) = ((fx - x0 as f32).clamp(0.0, 1.0), (fy - y0 as f32).clamp(0.0, 1.0));
        let at = |x: u32, y: u32| plane[(y * cw + x) as usize];
        let top = at(x0, y0) * (1.0 - tx) + at(x1, y0) * tx;
        let bottom = at(x0, y1) * (1.0 - tx) + at(x1, y1) * tx;
        top * (1.0 - ty) + bottom * ty
    };
    Frame::from_fn(w, h, |x, y| {
        let yy = (luma(px(x, y)) - 16.0) * 255.0 / 219.0;
        let (u, v) = ((chroma(&cb, x, y) - 128.0) * 255.0 / 224.0, (chroma(&cr, x, y) - 128.0) * 255.0 / 224.0);
        let r = yy + 1.402 * v;
        let g = yy - 0.344_136 * u - 0.714_136 * v;
        let b = yy + 1.772 * u;
        let c = |v: f32| v.round().clamp(0.0, 255.0) as u8;
        image::Rgba([c(r), c(g), c(b), 255])
    })
}
