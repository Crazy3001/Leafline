//! Puts a name read wrong back to the character it is, before it can start a new session or leave
//! a character in the records who doesn't exist. Two things give a misread away:
//!
//! - It is a letter or two off a known name. The name's font is small, and at smaller window sizes
//!   OCR reads `Swiftleaf` as `Swiftleat`. A name of the same length differing in at most two
//!   letters is taken as the one meant; a longer or shorter name (`Swiftleaf2`, an alt) is not.
//! - It comes with exactly a known character's level and EXP: something over the name (another
//!   window on a shared screen) leaves the gauges as they were. Two characters never stand on the
//!   same EXP to the point.

use serde::Deserialize;

/// A character as last read.
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct KnownName {
    pub name: String,
    pub level: Option<u32>,
    pub exp_points: Option<u64>,
}

/// A name taken for another's because it came with their EXP, held while it goes on being read.
#[derive(Debug, Clone)]
struct Alias {
    read: String,
    name: String,
}

#[derive(Debug, Clone, Default)]
pub struct NameSnap {
    /// Characters with a record first, then those read in this run.
    known: Vec<KnownName>,
    alias: Option<Alias>,
}

impl NameSnap {
    const MAX_WRONG: usize = 2;
    const MIN_LENGTH: usize = 5;

    /// `known` most recently seen first. Of two recorded names that differ in a letter or two,
    /// one is a misread kept before this, and the later one stands for both.
    pub fn new(known: impl IntoIterator<Item = KnownName>) -> Self {
        let mut snap = Self::default();
        for character in known {
            if snap.closest(&character.name).is_none() {
                snap.known.push(character);
            }
        }
        snap
    }

    /// Corrects `name` as read beside `level` and `points` (EXP into the level).
    pub fn snap(&mut self, name: &mut Option<String>, level: Option<u32>, points: Option<u64>) {
        let Some(read) = name.clone().filter(|read| !read.is_empty()) else { return };
        let found = self.closest(&read).or_else(|| self.same_exp(&read, level, points));
        let Some(at) = found else {
            self.known.push(KnownName { name: read, level, exp_points: points });
            return;
        };
        let character = &mut self.known[at];
        character.level = level.or(character.level);
        character.exp_points = points.or(character.exp_points);
        *name = Some(character.name.clone());
    }

    fn position(&self, name: &str) -> Option<usize> {
        self.known.iter().position(|k| k.name.eq_ignore_ascii_case(name))
    }

    fn closest(&self, read: &str) -> Option<usize> {
        if let Some(at) = self.position(read) {
            return Some(at);
        }
        let read: Vec<char> = read.to_lowercase().chars().collect();
        let wrong = |known: &str| {
            let known: Vec<char> = known.to_lowercase().chars().collect();
            (known.len() == read.len() && read.len() >= Self::MIN_LENGTH)
                .then(|| known.iter().zip(&read).filter(|(a, b)| a != b).count())
                .filter(|&n| n <= Self::MAX_WRONG)
        };
        // The first known name that fits closest, so a recorded name wins over one read today.
        self.known.iter().enumerate().filter_map(|(at, k)| wrong(&k.name).map(|n| (n, at))).min_by_key(|(n, _)| *n).map(|(_, at)| at)
    }

    /// The character `read` stands for by the EXP beside it: one on exactly this level and EXP,
    /// or the one it was last taken for, while the level hasn't dropped or jumped.
    fn same_exp(&mut self, read: &str, level: Option<u32>, points: Option<u64>) -> Option<usize> {
        if let Some(alias) = self.alias.as_ref().filter(|a| a.read == read)
            && let Some(at) = self.position(&alias.name)
            && level.zip(self.known[at].level).is_none_or(|(now, was)| now == was || now == was + 1)
        {
            return Some(at);
        }
        // No EXP into a level is where every character starts, so it tells nothing.
        let (level, points) = (level?, points.filter(|&p| p > 0)?);
        let at = self.known.iter().position(|k| k.level == Some(level) && k.exp_points == Some(points))?;
        self.alias = Some(Alias { read: read.to_string(), name: self.known[at].name.clone() });
        Some(at)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn known(name: &str, level: u32, points: u64) -> KnownName {
        KnownName { name: name.into(), level: Some(level), exp_points: Some(points) }
    }

    fn read(names: &mut NameSnap, read: &str, level: Option<u32>, points: Option<u64>) -> String {
        let mut name = Some(read.to_string());
        names.snap(&mut name, level, points);
        name.unwrap()
    }

    #[test]
    fn a_name_read_a_letter_wrong_is_the_character_it_resembles() {
        let mut names = NameSnap::new([known("PebbleThief", 20, 500)]);
        let mut snap = |text: &str| read(&mut names, text, None, None);
        assert_eq!(snap("PebbleThiet"), "PebbleThief", "seen live at 1366x768");
        assert_eq!(snap("pebbleThief"), "PebbleThief");
        assert_eq!(snap("PebbleThief2"), "PebbleThief2", "a longer name is an alt");
        assert_eq!(snap("MossWarden"), "MossWarden");
        assert_eq!(snap("MossWardon"), "MossWarden", "names read this run count too");
        assert_eq!(snap("Pebb"), "Pebb", "too short to tell");
    }

    #[test]
    fn a_misread_name_already_recorded_gives_way_to_the_one_seen_since() {
        let mut names = NameSnap::new([known("PebbleThief", 20, 500), known("PebbleThiet", 20, 400)]);
        assert_eq!(read(&mut names, "PebbleThiet", None, None), "PebbleThief");
    }

    #[test]
    fn another_name_on_a_characters_exact_exp_is_that_character_misread() {
        let mut names = NameSnap::new([known("PebbleThief", 35, 76_746)]);
        assert_eq!(read(&mut names, "oss", Some(35), Some(76_746)), "PebbleThief");
        assert_eq!(read(&mut names, "oss", Some(35), Some(77_000)), "PebbleThief", "still covered as the EXP moves");
        assert_eq!(read(&mut names, "MossWarden", Some(1), Some(10)), "MossWarden", "a real switch");
        assert_eq!(read(&mut names, "oss", Some(1), Some(20)), "oss", "not at another level");
    }

    #[test]
    fn two_new_characters_with_no_exp_stay_two() {
        let mut names = NameSnap::new([known("PebbleThief", 1, 0)]);
        assert_eq!(read(&mut names, "MossWarden", Some(1), Some(0)), "MossWarden");
    }
}
