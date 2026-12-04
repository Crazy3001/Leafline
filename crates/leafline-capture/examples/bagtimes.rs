//! Times each step of the website's inventory reading on saved frames: the full read, the window
//! read, finding tooltips, and naming the slots by picture with the likely and every candidates.
//! Frames stay on this PC; nothing is written but standard output.
//!
//!     cargo run --release -p leafline-capture --example bagtimes -- <data folder> <pictures folder> <onnx> <frame>...
//!
//! With `BAGTIMES_PRINTS=<print file>` it also times look further with picture prints.

use std::collections::BTreeSet;
use std::time::Instant;

use leafline_capture::live::LiveReader;
use leafline_core::build::catalog::Catalog;
use leafline_core::mapdata::atlas::Atlas;
use leafline_core::mapdata::bag;
use leafline_core::mapdata::osms::{Dataset, Records};
use leafline_core::mapdata::pictures::{PictureCache, PictureHttp, PictureIndex};
use leafline_core::mapdata::prints;
use leafline_core::readers::{inventory, tooltip};
use leafline_core::service::bag::PRINT_KEEP;
use leafline_core::vision::Frame;

fn ms(t: Instant) -> f64 {
    t.elapsed().as_secs_f64() * 1000.0
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (folder, pictures, model, frames) = (&args[0], &args[1], &args[2], &args[3..]);
    let mut dataset = Dataset::default();
    let mut skills = Vec::new();
    for file in ["maps.json", "quests.json", "items.json", "monsters.json", "skills.json"] {
        let bytes = std::fs::read(format!("{folder}/{file}")).expect("a data file");
        match Records::parse(file, &bytes).expect("parse") {
            Records::Maps(v) => dataset.maps = v,
            Records::Quests(v) => dataset.quests = v,
            Records::Items(v) => dataset.items = v,
            Records::Monsters(v) => dataset.monsters = v,
            Records::Skills(v) => skills = v,
            _ => {}
        }
    }
    let catalog = Catalog::new(skills, dataset.items.clone());
    let index = PictureIndex::new(&dataset);
    let atlas = Atlas::new(dataset.clone());
    let cache = PictureCache::new(pictures.into(), PictureHttp::default());
    let mut live = LiveReader::new(15.0);
    live.set_text_model(std::fs::read(model).expect("model")).expect("load the model");
    for file in ["maps.json", "items.json", "quests.json", "monsters.json"] {
        live.set_data(file, &std::fs::read(format!("{folder}/{file}")).unwrap()).unwrap();
    }
    live.set_item_tooltips(true);
    live.set_windows(false, true, false, false, false);
    let prints = std::env::var("BAGTIMES_PRINTS").ok().map(|f| prints::parse(&std::fs::read(f).expect("print file")).expect("prints"));
    let mut at = 1000.0;
    // BAGTIMES_WHERE=1: read each later frame's window where the first frame found it.
    if std::env::var("BAGTIMES_WHERE").is_ok() {
        let first = inventory::read_video(&image::open(&frames[0]).expect("a frame").to_rgba8()).expect("a window");
        for path in &frames[1..] {
            let frame: Frame = image::open(path).expect("a frame").to_rgba8();
            let t = Instant::now();
            let found = inventory::read_video_where(&frame, first.window);
            println!("{path}: where {:.1} ms: {:?}", ms(t), found.map(|v| (v.tab, v.scroll, v.slots.len())));
        }
        return;
    }
    for path in frames {
        let frame: Frame = image::open(path).expect("a frame").to_rgba8();
        let t = Instant::now();
        let read = live.read(&frame, at);
        let full = ms(t);
        at += 2.0;
        let t = Instant::now();
        live.look(&frame, at);
        let look = ms(t);
        let t = Instant::now();
        let names = tooltip::name_lines(&frame);
        let lines = ms(t);
        let t = Instant::now();
        let view = inventory::read_video(&frame);
        let window = ms(t);
        println!(
            "{path}: full read {full:.0} ms (reported {:?}), look {look:.0} ms, name_lines {lines:.1} ms ({} found), read_video {window:.1} ms ({:?} slots, tab {:?}, scroll {:?})",
            read.as_ref().map(|(r, _)| r.ms.round()),
            names.len(),
            view.as_ref().map(|v| v.slots.len()),
            view.as_ref().and_then(|v| v.tab),
            view.as_ref().and_then(|v| v.scroll)
        );
        let Some(view) = view else { continue };
        let Some(tab) = view.tab else { continue };
        let url = |id: u32| index.resolve(&format!("/item/{id}")).map(str::to_string);
        let level = read.as_ref().and_then(|(r, _)| r.analysis.hud.as_ref()).and_then(|h| h.level).or(Some(35));
        let likely: BTreeSet<u32> = bag::likely(&atlas, &catalog, &[], level, tab, &[]).into_iter().collect();
        let every = bag::every(&catalog, tab);
        let cached = every.iter().filter(|&&id| url(id).is_some_and(|u| cache.has(&u))).count();
        for (what, ids) in [("likely", likely.iter().copied().collect::<Vec<_>>()), ("every", every.clone())] {
            let t = Instant::now();
            let images: Vec<(u32, image::RgbaImage)> = ids
                .iter()
                .filter_map(|&id| {
                    let picture = cache.get(&url(id)?).ok()?;
                    Some((id, image::load_from_memory(&picture.bytes).ok()?.to_rgba8()))
                })
                .collect();
            let load = ms(t);
            let candidates: Vec<(u32, &image::RgbaImage)> = images.iter().map(|(id, i)| (*id, i)).collect();
            let t = Instant::now();
            let named: Vec<_> = view.slots.iter().map(|s| (s.index, bag::name_video(&s.picture, &candidates).map(|n| n.ids))).collect();
            let name = ms(t);
            let unknown: Vec<u32> = named.iter().filter(|(_, n)| n.is_none()).map(|(i, _)| *i).collect();
            println!(
                "  {what}: {} ids, {} pictures loaded in {load:.0} ms, named {} slots in {name:.0} ms ({:.1} ms a slot), unnamed {unknown:?} (cache holds {cached} of {})",
                ids.len(),
                images.len(),
                view.slots.len(),
                name / view.slots.len().max(1) as f64,
                every.len()
            );
            if what == "likely" {
                for (i, n) in &named {
                    let names: Vec<&str> = n.iter().flatten().filter_map(|id| catalog.item(*id)).map(|r| r.name.as_str()).collect();
                    print!("{i}:{names:?} ");
                }
                println!();
            }
        }
        // BAGTIMES_PRINTS=<print file>: look further as it runs with prints. The slots the likely
        // items leave unnamed are cut to their nearest prints (`service::bag::PRINT_KEEP`), and
        // only those pictures are loaded and compared.
        let Some(prints) = &prints else { continue };
        let likely_pictures: Vec<(u32, image::RgbaImage)> = likely
            .iter()
            .filter_map(|&id| Some((id, image::load_from_memory(&cache.get(&url(id)?).ok()?.bytes).ok()?.to_rgba8())))
            .collect();
        let likely_refs: Vec<(u32, &image::RgbaImage)> = likely_pictures.iter().map(|(id, i)| (*id, i)).collect();
        let t = Instant::now();
        let tab_prints: Vec<(u32, &[u8])> = every.iter().filter_map(|id| Some((*id, prints.get(id)?.as_slice()))).collect();
        let unknown: Vec<_> = view.slots.iter().filter(|s| bag::name_video(&s.picture, &likely_refs).is_none()).collect();
        let mut wanted = BTreeSet::new();
        for slot in &unknown {
            wanted.extend(bag::nearest(&slot.picture, &tab_prints, PRINT_KEEP));
        }
        wanted.extend(every.iter().filter(|id| !prints.contains_key(id)));
        let pick = ms(t);
        let images: Vec<(u32, image::RgbaImage)> = wanted
            .iter()
            .filter_map(|&id| Some((id, image::load_from_memory(&cache.get(&url(id)?).ok()?.bytes).ok()?.to_rgba8())))
            .collect();
        let t = Instant::now();
        let mut named = 0;
        for slot in &unknown {
            let near: BTreeSet<u32> = bag::nearest(&slot.picture, &tab_prints, PRINT_KEEP).into_iter().collect();
            let few: Vec<(u32, &image::RgbaImage)> = images.iter().filter(|(id, _)| near.contains(id) || !prints.contains_key(id)).map(|(id, i)| (*id, i)).collect();
            named += usize::from(bag::name_video(&slot.picture, &few).is_some());
        }
        println!(
            "  prints: {} unknown slots, {} pictures wanted ({:.1} a slot), picked in {pick:.0} ms, named {named} of them in {:.0} ms",
            unknown.len(),
            wanted.len(),
            wanted.len() as f64 / unknown.len().max(1) as f64,
            ms(t)
        );
    }
}
