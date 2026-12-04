//! Builds the picture print file (`mapdata::prints`) from the pictures already in Leafline's
//! picture cache: it downloads nothing. Items whose picture isn't cached are left out, and Leafline
//! then treats them as possible for every slot.
//!
//!     cargo run --release -p leafline-capture --example buildprints -- <data folder> <pictures folder> <out file>

use leafline_core::mapdata::bag;
use leafline_core::mapdata::osms::{Dataset, Records};
use leafline_core::mapdata::pictures::{PictureCache, PictureHttp, PictureIndex};
use leafline_core::mapdata::prints::{self, Prints};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (folder, pictures, out) = (&args[0], &args[1], &args[2]);
    let mut dataset = Dataset::default();
    if let Records::Items(items) = Records::parse("items.json", &std::fs::read(format!("{folder}/items.json")).expect("items.json")).expect("parse") {
        dataset.items = items;
    }
    let index = PictureIndex::new(&dataset);
    let cache = PictureCache::new(pictures.into(), PictureHttp::default());
    let (mut built, mut missing, mut blank) = (Prints::new(), 0, 0);
    for item in &dataset.items {
        let Some(url) = index.resolve(&format!("/item/{}", item.id)) else { continue };
        if !cache.has(url) {
            missing += 1;
            continue;
        }
        let Some(picture) = cache.get(url).ok().and_then(|p| image::load_from_memory(&p.bytes).ok()) else { continue };
        match bag::print(&picture.to_rgba8()) {
            Some(print) => {
                built.insert(item.id, print);
            }
            None => blank += 1,
        }
    }
    let bytes = prints::write(&built);
    std::fs::write(out, &bytes).expect("write");
    println!("{} prints, {missing} pictures not cached, {blank} blank; {} KB", built.len(), bytes.len() / 1024);
}
