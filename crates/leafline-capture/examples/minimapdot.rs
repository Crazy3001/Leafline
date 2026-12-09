//! Prints where the player's dot sits on the minimap, and what the scroll bars show, in saved
//! screenshots: `cargo run --example minimapdot -- <frames...>`.

use leafline_core::readers::{inventory, minimap, questlog};
use leafline_core::vision::load;

fn main() {
    for path in std::env::args().skip(1) {
        let Ok(frame) = load(std::path::Path::new(&path)) else {
            println!("{path}: unreadable");
            continue;
        };
        let name = std::path::Path::new(&path).file_name().unwrap().to_string_lossy().into_owned();
        let dot = minimap::read(&frame);
        let bag = inventory::read_video(&frame).map(|i| (i.tab, i.scroll));
        let quests = questlog::glance(&frame, None);
        println!("{name}: dot {dot:?}\n    bag {bag:?}\n    quests {quests:?}");
    }
}
