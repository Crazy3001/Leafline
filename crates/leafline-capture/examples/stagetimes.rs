//! Times the parts of a full read on saved frames (local, standard output only).
//!
//!     cargo run --release -p leafline-capture --example stagetimes -- <model.onnx> <maps.json> <pictures...>

use std::time::Instant;

use leafline_capture::live::LiveReader;
use leafline_core::readers::{party, quickslot, shop};

fn ms(started: Instant) -> f32 {
    started.elapsed().as_secs_f32() * 1000.0
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut live = LiveReader::new(15.0);
    live.set_text_model(std::fs::read(&args[0]).expect("model")).expect("load the model");
    live.set_data("maps.json", &std::fs::read(&args[1]).expect("maps")).expect("maps");
    println!("{:>10} {:>8} {:>8} {:>8} {:>9} {:>9} {:>9}", "frame", "shop", "party", "quick", "analyze", "read", "look");
    let paths: Vec<String> = match args.get(2).and_then(|a| a.strip_prefix('@')) {
        Some(list) => std::fs::read_to_string(list).expect("list").lines().map(str::to_string).collect(),
        None => args[2..].to_vec(),
    };
    for path in &paths {
        let frame = image::open(path).expect("open").to_rgba8();
        let t = Instant::now();
        let shop_open = shop::is_open(&frame);
        let shop_ms = ms(t);
        let t = Instant::now();
        let party_size = party::size(&frame, None);
        let party_ms = ms(t);
        let t = Instant::now();
        let quick = quickslot::read(&frame);
        let quick_ms = ms(t);
        let t = Instant::now();
        let _ = live.analyze(&frame);
        let analyze_ms = ms(t);
        let t = Instant::now();
        let _ = live.read(&frame, 100.0);
        let read_ms = ms(t);
        let t = Instant::now();
        let _ = live.look(&frame, 101.0);
        let look_ms = ms(t);
        let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
        println!("{name:>10} {shop_ms:8.0} {party_ms:8.0} {quick_ms:8.0} {analyze_ms:9.0} {read_ms:9.0} {look_ms:9.0}");
        if std::env::var("STAGE_VALUES").is_ok() {
            eprintln!("VALUE {name} shop={shop_open} party={party_size} quick={}", serde_json::to_string(&quick).unwrap_or_default());
        }
    }
}

