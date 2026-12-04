//! Replays a held hover over the Equipment window through the website's live reader, as the page
//! drives it: full reads of the window clear of tooltips, then looks and reads with the tooltip
//! held, and prints what the windows handed over. Frames stay on this PC.
//!
//!     cargo run --release -p leafline-capture --example wornhover -- <data folder> <text-recognition.onnx> <clear frame> <hover frame>
//!
//! The data folder holds OSMS's `items.json`. Frames smaller than 2560 wide are scaled up to it.

use leafline_capture::live::LiveReader;
use leafline_core::vision::Frame;

fn load(path: &str) -> Frame {
    let frame = image::open(path).expect("a frame").to_rgba8();
    if let Some(pad) = std::env::var("WORNHOVER_PAD").ok().and_then(|n| n.parse::<u32>().ok()) {
        // WORNHOVER_PAD=n: the game n pixels from the left of a wider picture, as sharing a whole
        // screen with another monitor to its left gives.
        let mut wide = Frame::from_pixel(frame.width() + pad, frame.height(), image::Rgba([24, 26, 30, 255]));
        image::imageops::overlay(&mut wide, &frame, i64::from(pad), 0);
        return wide;
    }
    if frame.width() >= 2560 {
        return frame;
    }
    let h = (frame.height() as f32 * 2560.0 / frame.width() as f32).round() as u32;
    image::imageops::resize(&frame, 2560, h, image::imageops::FilterType::CatmullRom)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [folder, model, clear, hover] = args.as_slice() else {
        panic!("usage: wornhover <data folder> <text-recognition.onnx> <clear frame> <hover frame>")
    };
    let mut live = LiveReader::new(15.0);
    live.set_text_model(std::fs::read(model).expect("model")).expect("load the model");
    live.set_data("items.json", &std::fs::read(format!("{folder}/items.json")).expect("items")).expect("items");
    live.set_item_tooltips(true);
    let (clear, hover) = (load(clear), load(hover));
    let (clear, hover) = if std::env::var("WORNHOVER_I420").is_ok() { (i420(&clear), i420(&hover)) } else { (clear, hover) };
    let mut at = 1000.0;
    let report = |live: &mut LiveReader, what: &str| {
        if let Some(items) = live.take_items() {
            let cards: Vec<String> = items.iter().map(|t| format!("{} stats {:?} left {:?}", t.name, t.stats.iter().map(|s| (&s.label, s.value)).collect::<Vec<_>>(), t.remaining_enhancements)).collect();
            println!("{what}: items {cards:?}");
        }
        if let Some(reads) = live.take_windows() {
            println!("{what}: windows {}", serde_json::to_string(&reads).unwrap_or_default().chars().take(600).collect::<String>());
        }
    };
    // WORNHOVER_CLEAR=n: how many clear reads come before the hover (0: none).
    let clears: u32 = std::env::var("WORNHOVER_CLEAR").ok().and_then(|n| n.parse().ok()).unwrap_or(3);
    for _ in 0..clears {
        live.read(&clear, at);
        report(&mut live, "clear read");
        at += 1.0;
    }
    for step in 0..8 {
        if step % 4 == 3 {
            live.read(&hover, at);
            report(&mut live, "hover read");
        } else {
            live.look(&hover, at);
            report(&mut live, "hover look");
        }
        at += 0.5;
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
