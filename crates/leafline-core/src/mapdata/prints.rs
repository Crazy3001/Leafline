//! Picture prints: for every item, a coarse copy of its picture (`bag::print`), all in one small
//! file in Leafline's data repository, built from the same OSMS pictures Leafline downloads. With
//! it, "Look further" in the inventory finds the few items each unknown slot may be before
//! downloading any picture, then downloads only those. Downloaded whole like the other reference
//! data and checked once a day; nothing about the player goes with the request.

use std::collections::HashMap;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::Deserialize;

use super::bag::{PRINT_BYTES, PRINT_CELL, PRINT_CELLS};
use super::drops::{reason, recent_failure};
use super::fetch::Source;
use super::store::{PRINTS_FAILED, Store};
use crate::error::{Error, Result};

/// Where the print file lives.
pub const PRINTS_URL: &str = "https://raw.githubusercontent.com/Crazy3001/Leafline-data/main/prints/items.json";
/// The only `schema` this reader understands.
const SCHEMA: u32 = 1;
/// Pictures rarely change, so the file is checked at most once a day.
pub const MAX_AGE: i64 = 24 * 60 * 60;

/// Each item's print, by item id.
pub type Prints = HashMap<u32, [u8; PRINT_BYTES]>;

/// Downloads the file if there is no copy or it is over a day old, and says whether it did. A
/// failed download keeps the old copy and is not tried again for a day.
pub fn refresh(store: &mut Store, source: &dyn Source, now: i64) -> Result<bool> {
    let fetched_at = store.prints_fetched_at()?;
    if fetched_at.is_some_and(|at| now - at < MAX_AGE) {
        return Ok(false);
    }
    if let Some(reason) = recent_failure(store, PRINTS_FAILED, now)? {
        return if fetched_at.is_some() { Ok(false) } else { Err(Error::Download(reason)) };
    }
    match source.get(PRINTS_URL).and_then(|body| parse(&body)) {
        Ok(prints) => {
            store.replace_prints(&prints, now)?;
            Ok(true)
        }
        Err(err) => {
            store.set_failure(PRINTS_FAILED, Some((now, &reason(&err))))?;
            if fetched_at.is_none() {
                return Err(err);
            }
            eprintln!("picture print update failed: {err}");
            Ok(false)
        }
    }
}

/// The file: `{"schema": 1, "cells": 8, "cell": 4, "items": {"<id>": "<base64 print>"}}`.
pub fn parse(body: &[u8]) -> Result<Prints> {
    #[derive(Deserialize)]
    struct File {
        schema: u32,
        cells: u32,
        cell: u32,
        items: HashMap<String, String>,
    }
    let unreadable = |why: String| Error::Download(format!("Leafline's picture print file can't be read: {why}"));
    let file: File = serde_json::from_slice(body).map_err(|err| unreadable(err.to_string()))?;
    if file.schema != SCHEMA || file.cells != PRINT_CELLS || file.cell != PRINT_CELL {
        return Err(Error::Download(format!(
            "Leafline's picture print file is in format {}; this version reads format {SCHEMA}. Update Leafline.",
            file.schema
        )));
    }
    let mut prints = Prints::new();
    for (id, print) in file.items {
        let id: u32 = id.parse().map_err(|_| unreadable(format!("item id {id}")))?;
        let bytes = STANDARD.decode(print).map_err(|err| unreadable(err.to_string()))?;
        let print: [u8; PRINT_BYTES] = bytes.try_into().map_err(|_| unreadable(format!("item {id}'s print is the wrong size")))?;
        prints.insert(id, print);
    }
    if prints.is_empty() {
        return Err(unreadable("it lists no items".into()));
    }
    Ok(prints)
}

/// The file `parse` reads, items in id order so a rebuild with nothing new changes nothing.
pub fn write(prints: &Prints) -> Vec<u8> {
    let items: std::collections::BTreeMap<String, String> =
        prints.iter().map(|(id, print)| (format!("{id:08}"), STANDARD.encode(print))).collect();
    let file = serde_json::json!({"schema": SCHEMA, "cells": PRINT_CELLS, "cell": PRINT_CELL, "items": items});
    serde_json::to_vec(&file).expect("prints serialise")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_print_file_is_read_and_a_wrong_one_refused() {
        let print = STANDARD.encode([7u8; PRINT_BYTES]);
        let good = format!(r#"{{"schema":1,"cells":8,"cell":4,"items":{{"1302000":"{print}"}}}}"#);
        let prints = parse(good.as_bytes()).unwrap();
        assert_eq!(prints[&1302000], [7u8; PRINT_BYTES]);
        assert_eq!(parse(&write(&prints)).unwrap(), prints);
        let short = STANDARD.encode([7u8; 10]);
        assert!(parse(format!(r#"{{"schema":1,"cells":8,"cell":4,"items":{{"1":"{short}"}}}}"#).as_bytes()).is_err());
        assert!(parse(format!(r#"{{"schema":2,"cells":8,"cell":4,"items":{{"1":"{print}"}}}}"#).as_bytes()).is_err());
        assert!(parse(br#"{"schema":1,"cells":8,"cell":4,"items":{}}"#).is_err());
    }
}
