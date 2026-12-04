//! Builds the picture print file (`mapdata::prints`, published as Leafline-data's
//! `prints/items.json`) from the item pictures in a picture cache. With `--download`, pictures not
//! in the cache are downloaded from OSMS first, one at a time with a pause between them, and kept
//! in the cache so a rebuild downloads only new items. Without it nothing is downloaded, and items
//! whose picture isn't cached are left out (Leafline then treats them as possible for every slot).
//!
//!     cargo run --release -p leafline-capture --example buildprints -- <data folder> <pictures folder> <out file> [--download]

use leafline_core::mapdata::bag;
use leafline_core::mapdata::osms::{Dataset, Records};
use leafline_core::mapdata::pictures::{PictureCache, PictureHttp, PictureIndex};
use leafline_core::mapdata::prints::{self, Prints};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (folder, pictures, out) = (&args[0], &args[1], &args[2]);
    let download = args.get(3).is_some_and(|a| a == "--download");
    let mut dataset = Dataset::default();
    if let Records::Items(items) = Records::parse("items.json", &std::fs::read(format!("{folder}/items.json")).expect("items.json")).expect("parse") {
        dataset.items = items;
    }
    let index = PictureIndex::new(&dataset);
    let cache = PictureCache::new(pictures.into(), PictureHttp::default());
    let (mut built, mut missing, mut blank) = (Prints::new(), 0, 0);
    for item in &dataset.items {
        let Some(url) = index.resolve(&format!("/item/{}", item.id)) else { continue };
        let cached = cache.has(url);
        if !cached && !download {
            missing += 1;
            continue;
        }
        let got = cache.get(url);
        if !cached {
            // Be gentle with OSMS: about three pictures a second.
            std::thread::sleep(std::time::Duration::from_millis(300));
        }
        let Some(picture) = got.ok().and_then(|p| image::load_from_memory(&p.bytes).ok()) else {
            missing += 1;
            continue;
        };
        match bag::print(&picture.to_rgba8()) {
            Some(print) => {
                built.insert(item.id, print);
            }
            None => blank += 1,
        }
    }
    let bytes = prints::write(&built);
    std::fs::write(out, &bytes).expect("write");
    println!("{} prints, {missing} pictures missing, {blank} blank; {} KB", built.len(), bytes.len() / 1024);
}
