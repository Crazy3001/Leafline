//! Times the tooltip finder (`tooltip::name_lines`) that every look runs, on saved frames, and
//! prints what it found so a faster version can be checked against a slower one. Frames stay on
//! this PC; nothing is written but standard output.
//!
//!     cargo run --release -p leafline-capture --example tooltipscan -- <frame or folder>...

use std::path::PathBuf;
use std::time::Instant;

use leafline_core::readers::tooltip;

fn main() {
    let mut paths: Vec<PathBuf> = Vec::new();
    for arg in std::env::args().skip(1) {
        let path = PathBuf::from(arg);
        if path.is_dir() {
            let mut inside: Vec<PathBuf> = std::fs::read_dir(&path)
                .expect("folder")
                .filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| p.extension().is_some_and(|x| matches!(x.to_str(), Some("png" | "jpg" | "jpeg"))))
                .collect();
            inside.sort();
            paths.extend(inside);
        } else {
            paths.push(path);
        }
    }
    let (mut total, mut most) = (0.0f64, 0.0f64);
    for path in &paths {
        let Ok(image) = image::open(path) else { continue };
        let frame = image.to_rgba8();
        let mut best = f64::MAX;
        let mut found = Vec::new();
        for _ in 0..5 {
            let started = Instant::now();
            found = tooltip::name_lines(&frame);
            best = best.min(started.elapsed().as_secs_f64() * 1000.0);
        }
        total += best;
        most = most.max(best);
        let shown: Vec<String> = found
            .iter()
            .map(|n| {
                let lines: Vec<String> = n.lines.iter().map(|l| format!("{:.0},{:.0},{:.0},{:.0}", l.x, l.y, l.w, l.h)).collect();
                format!("[{:.0},{:.0} u{:.2}{} {}]", n.bullet.x, n.bullet.y, n.unit, if n.amber { " amber" } else { "" }, lines.join(" "))
            })
            .collect();
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        println!("{name} {}x{} {best:.1} ms {}", frame.width(), frame.height(), shown.join(" "));
    }
    if !paths.is_empty() {
        println!("{} frames, {:.1} ms a frame on average, {most:.1} ms at most", paths.len(), total / paths.len() as f64);
    }
}
