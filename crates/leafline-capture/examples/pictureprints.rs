//! Tries picture prints (`bag::print`) as a prefilter on saved frames: for each slot, where the
//! item the full comparison names ranks among the prints, and whether naming only the nearest
//! few gives the same answer. Each frame is tried as it is and as a browser's video gives it back.
//! Uses only pictures already in the picture cache; frames stay on this PC.
//!
//!     cargo run --release -p leafline-capture --example pictureprints -- <data folder> <pictures folder> <keep> <frame>...

use std::time::Instant;

use leafline_core::build::catalog::Catalog;
use leafline_core::mapdata::bag;
use leafline_core::mapdata::osms::{Dataset, Records};
use leafline_core::mapdata::pictures::{PictureCache, PictureHttp, PictureIndex};
use leafline_core::readers::inventory;
use leafline_core::vision::Frame;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (folder, pictures, keep, frames) = (&args[0], &args[1], args[2].parse::<usize>().expect("keep"), &args[3..]);
    let mut dataset = Dataset::default();
    let mut skills = Vec::new();
    for file in ["items.json", "skills.json"] {
        match Records::parse(file, &std::fs::read(format!("{folder}/{file}")).expect("a data file")).expect("parse") {
            Records::Items(v) => dataset.items = v,
            Records::Skills(v) => skills = v,
            _ => {}
        }
    }
    let catalog = Catalog::new(skills, dataset.items.clone());
    let index = PictureIndex::new(&dataset);
    let cache = PictureCache::new(pictures.into(), PictureHttp::default());
    let (mut ranks, mut same, mut lost, mut gained, mut slots) = (Vec::new(), 0, 0, 0, 0);
    for path in frames {
        let frame: Frame = image::open(path).expect("a frame").to_rgba8();
        for (how, frame) in [("plain", frame.clone()), ("i420", i420(&frame))] {
            let Some(view) = inventory::read_video(&frame) else { continue };
            let Some(tab) = view.tab else { continue };
            let images: Vec<(u32, image::RgbaImage)> = bag::every(&catalog, tab)
                .into_iter()
                .filter_map(|id| {
                    let url = index.resolve(&format!("/item/{id}"))?;
                    if !cache.has(url) {
                        return None;
                    }
                    Some((id, image::load_from_memory(&cache.get(url).ok()?.bytes).ok()?.to_rgba8()))
                })
                .collect();
            let prints: Vec<(u32, [u8; bag::PRINT_BYTES])> = images.iter().filter_map(|(id, i)| Some((*id, bag::print(i)?))).collect();
            let print_refs: Vec<(u32, &[u8])> = prints.iter().map(|(id, p)| (*id, p.as_slice())).collect();
            let all: Vec<(u32, &image::RgbaImage)> = images.iter().map(|(id, i)| (*id, i)).collect();
            let (mut full_ms, mut pre_ms) = (0.0, 0.0);
            let mut line = String::new();
            for slot in &view.slots {
                let t = Instant::now();
                let truth = bag::name_video(&slot.picture, &all).map(|n| n.ids);
                full_ms += t.elapsed().as_secs_f64() * 1000.0;
                let t = Instant::now();
                let near = bag::nearest(&slot.picture, &print_refs, keep);
                let few: Vec<(u32, &image::RgbaImage)> = all.iter().filter(|(id, _)| near.contains(id)).copied().collect();
                let quick = bag::name_video(&slot.picture, &few).map(|n| n.ids);
                pre_ms += t.elapsed().as_secs_f64() * 1000.0;
                slots += 1;
                let rank = truth.as_ref().map(|ids| {
                    let all_near = bag::nearest(&slot.picture, &print_refs, usize::MAX);
                    all_near.iter().position(|id| ids.contains(id)).unwrap_or(usize::MAX)
                });
                if let Some(r) = rank {
                    ranks.push(r);
                }
                match (&truth, &quick) {
                    (a, b) if a == b => same += 1,
                    (Some(_), None) => lost += 1,
                    (None, Some(_)) => gained += 1,
                    _ => lost += 1,
                }
                line += &format!(
                    "{}:{}{} ",
                    slot.index,
                    rank.map_or("-".into(), |r| r.to_string()),
                    if truth == quick { "" } else { "!" }
                );
            }
            println!(
                "{path} {how}: tab {tab:?}, {} pictures, {} slots; full {full_ms:.0} ms, prefilter+{keep} {pre_ms:.0} ms\n  slot:rank {line}",
                images.len(),
                view.slots.len()
            );
        }
    }
    ranks.sort_unstable();
    let worst = ranks.last().copied();
    let within = |k: usize| ranks.iter().filter(|&&r| r < k).count();
    println!(
        "{slots} slots, {} named by the full comparison; truth within 5: {}, 10: {}, 20: {}, 40: {}; worst rank {worst:?}",
        ranks.len(),
        within(5),
        within(10),
        within(20),
        within(40)
    );
    println!("prefilter vs full: same {same}, lost {lost}, gained {gained}");
}

/// The frame as a browser's video gives it back: BT.601 limited range, colour kept for each
/// square of four pixels and blended back up. Same as `wornhover`'s.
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
