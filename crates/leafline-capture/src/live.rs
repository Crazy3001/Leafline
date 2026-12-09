//! The website's live reading: a shared game window's frames read by the program's own readers
//! and fed to the program's own session tracker, as `src-tauri`'s live loop does. Only what reads
//! without Windows OCR runs here: level and EXP from the HUD's digits, mesos from the game's digit
//! shapes, the character's name and job and the Quest Helper's objectives by the game's fonts, and
//! once the page hands over ocrs's model and the reference data, the map from the minimap title
//! (see `title`) and the Quest Helper's titles (see `words`). Frames come in as RGBA bytes from the
//! page's worker and never leave it.

use serde::Serialize;
use serde_json::Value;

use leafline_core::build::catalog::Catalog;
use leafline_core::loot::Pickup;
use leafline_core::mapdata::QuestTitles;
use leafline_core::mapdata::loot::name_item;
use leafline_core::mapdata::atlas::Atlas;
use leafline_core::mapdata::layout::{self, Layouts};

/// The name [`LiveReader::set_data`] takes Leafline's map layout file (`client/maps.json`) by.
pub const LAYOUTS_FILE: &str = "layouts.json";
use leafline_core::mapdata::osms::{Dataset, Records};
use leafline_core::pipeline::{self, Analysis};
use leafline_core::readers::pickup::{self, PickupReader};
use leafline_core::readers::ui;
use leafline_core::session::{Sample, SessionSummary, SessionTracker, TrackerConfig};
use leafline_core::sight::{Reader, Sight};
use leafline_core::vision::{Frame, Ocr};

use std::sync::Arc;

use leafline_core::readers::tooltip::hover::{HOLD, same_cards as same_items, same_places};
use leafline_core::readers::tooltip::{self, ItemTooltip, NameLines};
use leafline_core::vision::Rect;

use leafline_core::pipeline::CharacterScan;
use leafline_core::readers::charinfo::{self, SeenLook};
use leafline_core::readers::{character, inventory, questlog};
use leafline_core::readers::questlog::QuestLogReading;
use leafline_core::readers::equipment::{self, EquipTab, EquipWindow, WornSlot};
use leafline_core::service::bag::SeenBag;
use leafline_core::service::worn::{self as worn_service, SeenWorn};
use leafline_core::build::plan::Piece;

use crate::engine::OcrsEngine;
use crate::identity::IdentityReader;
use leafline_core::names::{KnownName, NameSnap};
use crate::items::{ReadName, TooltipReader};
use crate::ocr::Recogniser;
use crate::title::{self, Settled, TitleReader};
use crate::words::DarkText;

/// Live frames are plentiful, so a reading must agree twice before it counts, as in the program.
const CONFIRMATIONS: usize = 2;
/// Seconds without the Quest window before it counts as closed, and the next opening as a fresh
/// look.
const QUEST_WINDOW_CLOSED_AFTER: f64 = 5.0;
/// After a way of reading the Quest window, the next waits this many times as long as the last took,
/// and after a whole read, this many.
const QUEST_STEP_HOLD: f64 = 1.0;
const QUEST_READ_HOLD: f64 = 3.0;
/// Reads in a row with no inventory found before the tab kept for hovered items is let go.
const SHOWN_MISSES: u32 = 3;
/// Views handed over that a hovered item can still be put on, the website keeping as many per tab.
const HANDED_KEPT: usize = 8;


/// What one frame gave: the readings for the page to show, and the session so far.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveRead {
    pub analysis: Analysis,
    pub session: SessionSummary,
    /// The HUD was found in the frame.
    pub hud: bool,
    /// How long reading took, in milliseconds.
    pub ms: f32,
    /// What the HUD shows of the character, for the records to remember between visits (shown
    /// only, never fed back into a rate).
    pub seen: Option<leafline_core::userdata::characters::SeenCharacter>,
    /// What each reader has read since reading started, and what was left out.
    pub sight: Sight,
}

/// What the game's windows gave since this was last asked, for the page to keep: each is read once
/// its window has shown the same at two reads in a row (held still, not being dragged or
/// scrolled), and again only when what it shows changes.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowReads {
    /// The Character Stat and Skill windows, with the name and level from the HUD.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub character: Option<CharacterScan>,
    /// The Item Inventory's open tab, for sell or keep.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bag: Option<SeenBag>,
    /// An item hovered in the inventory tab last read: this very copy, on its slot.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slot: Option<SlotTooltip>,
    /// The Quest window, for the character's quest log.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub quest_log: Option<QuestLogSeen>,
    /// The character's look from the Character Info window, only ever when it named the HUD's
    /// own character.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub look: Option<SeenLook>,
    /// The Equipment window's Equip tab: what each slot shows.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub worn: Option<SeenWorn>,
    /// A worn item hovered in the Equipment window: this very copy, as its tooltip shows it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub worn_item: Option<WornRead>,
}

impl WindowReads {
    pub fn is_empty(&self) -> bool {
        self.character.is_none()
            && self.bag.is_none()
            && self.slot.is_none()
            && self.quest_log.is_none()
            && self.look.is_none()
            && self.worn.is_none()
            && self.worn_item.is_none()
    }
}

/// A worn piece read from its tooltip, and whose.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WornRead {
    pub slot: WornSlot,
    pub piece: Piece,
    pub character: Option<String>,
}

/// Follows the Equipment window: its last read, how many reads in a row showed it the same, and
/// what was last handed over.
#[derive(Default)]
struct WornWatch {
    last: Option<EquipWindow>,
    same: u32,
    handed: Option<EquipWindow>,
}

impl WornWatch {
    /// Where the window stands for the page: closed (empty), `reading` or `done`.
    fn view(&self) -> &'static str {
        match (&self.last, &self.handed) {
            (None, _) => "",
            (Some(last), Some(handed)) if same_worn(last, handed) => "done",
            _ => "reading",
        }
    }

    /// The window to hand over, once it has shown the same twice and differs from the last handed.
    fn settled(&mut self, now: Option<EquipWindow>) -> Option<EquipWindow> {
        let now = now.filter(|w| w.tab == EquipTab::Equip);
        // Opened again, it is handed over again: the character or the build may have changed.
        if now.is_none() {
            self.handed = None;
        }
        match (&self.last, &now) {
            (Some(last), Some(now)) if same_worn(last, now) => self.same += 1,
            _ => self.same = 0,
        }
        self.last = now;
        let window = self.last.as_ref().filter(|_| self.same >= 1)?;
        if self.handed.as_ref().is_some_and(|handed| same_worn(handed, window)) {
            return None;
        }
        self.handed = Some(window.clone());
        Some(window.clone())
    }
}

/// Two reads of the window show the same: every slot filled or empty alike, and its picture alike
/// within a video's noise.
fn same_worn(a: &EquipWindow, b: &EquipWindow) -> bool {
    a.slots.len() == b.slots.len()
        && a.slots.iter().zip(&b.slots).all(|(x, y)| {
            x.slot == y.slot
                && x.empty() == y.empty()
                && {
                    let total: u32 = x.picture.pixels.iter().zip(&y.picture.pixels)
                        .map(|(p, q)| p.iter().zip(q).map(|(a, b)| u32::from(a.abs_diff(*b))).sum::<u32>())
                        .sum();
                    total as f32 / (x.picture.pixels.len().max(1) * 3) as f32 <= 6.0
                }
        })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotTooltip {
    /// The view handed over that the slot is in, when it is one of them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub read_id: Option<u64>,
    /// Where the slot is: the page puts the copy on its view of this tab and scroll, whichever
    /// read it came from, or on the next one there.
    pub tab: Option<inventory::Tab>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scroll: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub character: Option<String>,
    pub slot: u32,
    pub item: ItemTooltip,
    /// The item the name means in the data: the slot's picture may stand for several.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<u32>,
    /// What the data says of that item, for when the slot's picture was matched to another.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub facts: Option<SlotFacts>,
}

/// What the item data says of a hovered item: enough to stand in for a wrong picture match.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotFacts {
    pub name: String,
    pub price: Option<i64>,
    pub untradable: bool,
    pub quest: bool,
    pub scroll: bool,
}

impl SlotFacts {
    fn of(record: &leafline_core::mapdata::osms::ItemRecord) -> Self {
        Self {
            name: record.name.clone(),
            price: record.price,
            untradable: record.untradable,
            quest: record.quest_item,
            scroll: record.kind == leafline_core::mapdata::osms::ItemKind::Scroll,
        }
    }
}

/// One read of the Quest window, and whose.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestLogSeen {
    pub name: String,
    pub reading: QuestLogReading,
    /// The window was shut since the last read: its tabs start afresh.
    pub fresh: bool,
}

/// The player's switches for the windows read when open.
#[derive(Debug, Clone, Copy)]
struct WindowChoice {
    character: bool,
    bag: bool,
    quest_log: bool,
    look: bool,
    worn: bool,
}

/// What follows the windows from one read to the next.
#[derive(Default)]
struct Windows {
    /// It isn't settled yet which character the game shows: nothing of the windows is kept.
    unsettled: bool,
    character: character::Watch,
    /// The inventory tab last seen, and the one last handed over.
    bag: inventory::TabWatch,
    /// The tab last read, with its read id: a hovered item is put on its slot.
    shown: Option<(u64, inventory::Inventory)>,
    /// Reads in a row since then that found no inventory.
    shown_missed: u32,
    /// The views last handed over, newest first, with their read ids: kept after `shown` is let go.
    handed: Vec<(u64, inventory::Inventory)>,
    /// `shown` was let go because the tab was scrolled: the next clean read is handed over at
    /// once, since the player hovers on straight after and it would rarely read the same twice.
    scrolled: bool,
    /// `shown` was read under a tooltip right after a scroll, so a hover held on straight away
    /// has a view to land on; not handed over until a clean read, which then keeps its read id.
    provisional: bool,
    /// When the tab was last followed (a full read or a look).
    followed_at: f64,
    quest_log: questlog::Watch,
    /// Since when the Quest window hasn't shown.
    quest_closed: Option<f64>,
    quest_fresh: bool,
    /// When the Quest window was last read, and until when it isn't read again (see `quest_took`).
    quest_read_at: f64,
    quest_hold_until: f64,
    /// A read of the Quest window under way, a way of reading per picture, and whether one ran in
    /// the call now being timed.
    quest_job: Option<questlog::ListJob>,
    quest_stepped: bool,
    /// Whether the view now marked as read gave a reading, and where the window stands for the
    /// page (see `quest_view`).
    quest_got: bool,
    quest_view: &'static str,
    /// The same for the open inventory tab, the stat and skill windows (with whether their last
    /// read gave anything) and the Character Info window.
    bag_view: Option<(inventory::Tab, &'static str)>,
    character_got: bool,
    character_view: &'static str,
    look_view: &'static str,
    /// The last name the HUD read, kept through reads that miss it: the Quest window is kept under it.
    quest_name: Option<String>,
    look: charinfo::LookWatch,
    worn: WornWatch,
    /// The character on the HUD at the last full read, for a worn item's tooltip.
    who: (Option<String>, Option<u32>),
    /// The UI's size at the last full read, when the HUD was found.
    scale: Option<f32>,
    reads: WindowReads,
}

/// The slot a tooltip stands over, with the read id of the view it is in: the view kept, else the
/// newest of those handed over that is still where it was, scrolled as it was. The kept one is let
/// go now and then (a read that came out otherwise) and comes back only once the tab reads the
/// same twice clear of tooltips, which hovering from item to item rarely gives.
///
/// With none of them where the window stands now (the tab not settled yet, the cursor never still
/// long enough), the window is read as it shows under the tooltip: its tab, and its scroll from the
/// thumb or, with the tooltip over the thumb, from a kept view of the tab at the same place.
fn hovered_in(windows: &Windows, frame: &Frame, drawn: &NameLines, plain: bool) -> Option<Placed> {
    let kept = || windows.shown.iter().chain(&windows.handed);
    kept()
        .find_map(|(id, bag)| {
            Some(Placed { read_id: Some(*id), slot: inventory::hovered_slot(frame, bag, drawn, plain)?, tab: bag.tab, scroll: bag.scroll })
        })
        .or_else(|| {
            // Every view of the window known, the last read first even if it hasn't settled.
            let known = || windows.bag.seen().into_iter().chain(kept().map(|(_, bag)| bag));
            let mut now = inventory::read_video(frame)
                .filter(|view| view.tab.is_some())
                .or_else(|| known().find_map(|bag| inventory::read_video_where(frame, bag.window)))?;
            if now.scroll.is_none() {
                let near = |a: f32, b: f32| (a - b).abs() <= 8.0;
                now.scroll = known()
                    .filter(|bag| bag.scroll.is_some())
                    .find(|bag| bag.tab == now.tab && near(bag.window.x, now.window.x) && near(bag.window.y, now.window.y))?
                    .scroll;
            }
            now.scroll?;
            Some(Placed { read_id: None, slot: inventory::hovered_slot(frame, &now, drawn, plain)?, tab: now.tab, scroll: now.scroll })
        })
}

/// Where a hovered item stands: its slot, in which tab at which scroll, and the view handed over
/// it was found in, if any.
struct Placed {
    read_id: Option<u64>,
    slot: u32,
    tab: Option<inventory::Tab>,
    scroll: Option<u32>,
}

/// A hovered item read but not yet put on a slot: no view of the window could be found when it
/// was read. Tried again at each look while the tooltip stays.
struct Unplaced {
    item: ItemTooltip,
    id: Option<u32>,
    facts: Option<SlotFacts>,
    drawn: NameLines,
    plain: bool,
}

/// Seconds between following the bag on looks.
const FOLLOW_BAG_EVERY: f64 = 0.45;

/// Looks given to reading a held tooltip's stats.
const STATS_TRIES: u32 = 8;

/// Looks given to placing a hover before it is left as read only: an item tooltip over another
/// window (the Equipment window, a shop) never stands over a bag slot.
const PLACE_TRIES: u32 = 8;

/// Puts the first of the hover's items still to place that stands over a bag slot on it.
fn place(hover: &mut Hover, windows: &mut Windows, frame: &Frame) {
    if hover.unplaced.is_empty() || hover.place_tries >= PLACE_TRIES {
        return;
    }
    hover.place_tries += 1;
    let found = hover.unplaced.iter().enumerate().find_map(|(i, item)| Some((i, hovered_in(windows, frame, &item.drawn, item.plain)?)));
    if let Some((i, placed)) = found {
        windows.reads.slot = Some(hover.unplaced[i].on(placed, windows.who.0.clone()));
        hover.unplaced.clear();
    }
}

impl Unplaced {
    fn on(&self, placed: Placed, character: Option<String>) -> SlotTooltip {
        SlotTooltip {
            read_id: placed.read_id,
            tab: placed.tab,
            scroll: placed.scroll,
            character,
            slot: placed.slot,
            item: self.item.clone(),
            id: self.id,
            facts: self.facts.clone(),
        }
    }
}

pub struct LiveReader {
    ocr: Ocr,
    /// ocrs as an OCR engine, for the readers that take words from a picture (skill names, the
    /// Quest window).
    text: Option<Ocr>,
    choice: WindowChoice,
    windows: Windows,
    /// ocrs, once the page has handed over its model; until then no text is read (the map, the
    /// character's name and job).
    recogniser: Option<Arc<Recogniser>>,
    /// Item tooltips' names, settled against the item data.
    tooltips: TooltipReader,
    /// The player's switch: read a tooltip the mouse rests on.
    item_tooltips: bool,
    /// The item tooltips last read, shown until others are; whether they changed since asked.
    items: Vec<ItemTooltip>,
    items_changed: bool,
    /// Where tooltips stood at the last looks, and since when, so a held hover is read once.
    hover: Option<Hover>,
    title: TitleReader,
    identity: IdentityReader,
    /// The characters the records know, to put a misread name right.
    names: NameSnap,
    /// The Quest Helper's titles and header.
    words: DarkText,
    /// The reference data handed over so far (maps, quests, items, monsters), and the atlas made
    /// of it that minimap and quest titles are settled against.
    dataset: Dataset,
    atlas: Option<Atlas>,
    /// Every map's layout from Leafline's data, for what each minimap covers. Empty until handed
    /// over, and then the dot places no heat.
    layouts: Layouts,
    /// The Quest Helper's quests held steady from one reading to the next, as the program does.
    quests: QuestTitles,
    /// The Pickup Log, read on every full read and looked at between them; the items it names
    /// are matched against the item data once the page hands it over.
    pickups: PickupReader,
    catalog: Option<Catalog>,
    /// The UI size the HUD was last drawn at, which the log's font follows.
    ui_scale: Option<f32>,
    /// The player's switch: count the Pickup Log.
    pickup_log: bool,
    tracker: SessionTracker,
    idle_after: f64,
    held: bool,
    /// "What Leafline sees", kept as it reads.
    sight: Sight,
}

fn config(idle_after: f64) -> TrackerConfig {
    TrackerConfig { confirmations: CONFIRMATIONS, idle_after, ..TrackerConfig::default() }
}

impl LiveReader {
    /// `idle_after`: seconds without EXP before the clock pauses (the player's setting).
    pub fn new(idle_after: f64) -> Self {
        Self::with(SessionTracker::new(config(idle_after)), idle_after)
    }

    /// Carries on with a session saved by [`LiveReader::snapshot`]; `None` if it can't be read.
    pub fn restore(idle_after: f64, saved: Value) -> Option<Self> {
        let tracker = SessionTracker::restore(config(idle_after), saved)?;
        Some(Self::with(tracker, idle_after))
    }

    fn with(tracker: SessionTracker, idle_after: f64) -> Self {
        Self {
            ocr: Ocr::none(),
            text: None,
            choice: WindowChoice { character: true, bag: true, quest_log: true, look: true, worn: true },
            windows: Windows::default(),
            recogniser: None,
            tooltips: TooltipReader::default(),
            item_tooltips: true,
            items: Vec::new(),
            items_changed: false,
            hover: None,
            title: TitleReader::default(),
            identity: IdentityReader::default(),
            names: NameSnap::default(),
            words: DarkText::default(),
            dataset: Dataset::default(),
            atlas: None,
            layouts: Layouts::default(),
            quests: QuestTitles::default(),
            pickups: PickupReader::default(),
            catalog: None,
            ui_scale: None,
            pickup_log: true,
            tracker,
            idle_after,
            held: false,
            sight: Sight::new(leafline_core::clock::now_f64()),
        }
    }

    /// ocrs's text recognition model, for the minimap title and the HUD's name and job.
    pub fn set_text_model(&mut self, recognition: Vec<u8>) -> Result<(), String> {
        let recogniser = Arc::new(Recogniser::new(recognition)?);
        self.text = Some(Ocr::with(Box::new(OcrsEngine::new(recogniser.clone()))));
        self.recogniser = Some(recogniser);
        Ok(())
    }

    /// One of the reference data files (OSMS `maps.json`, `quests.json`, `items.json` or
    /// `monsters.json`), to settle titles against. Maps are needed for the minimap; quests (with
    /// items and monsters) steady the Quest Helper's titles. Also Leafline's layout file as [`LAYOUTS_FILE`],
    /// which places the minimap dot in game pixels for heat.
    pub fn set_data(&mut self, file: &str, json: &[u8]) -> Result<(), String> {
        if file == LAYOUTS_FILE {
            let rows = layout::parse(json).map_err(|e| e.to_string())?;
            self.layouts = rows.into_iter().map(|l| (l.map, l)).collect();
            return Ok(());
        }
        if !["maps.json", "quests.json", "items.json", "monsters.json"].contains(&file) {
            return Err(format!("not a data file the reader uses: {file}"));
        }
        match Records::parse(file, json).map_err(|e| e.to_string())? {
            Records::Maps(maps) => self.dataset.maps = maps,
            Records::Quests(quests) => self.dataset.quests = quests,
            Records::Items(items) => {
                self.catalog = Some(Catalog::new(Vec::new(), items.clone()));
                self.dataset.items = items;
            }
            Records::Monsters(monsters) => self.dataset.monsters = monsters,
            _ => {}
        }
        self.atlas = Some(Atlas::new(self.dataset.clone()));
        Ok(())
    }

    /// The characters the records know, as JSON (a list of `names::KnownName`), the one seen
    /// last first.
    pub fn set_known(&mut self, json: &str) {
        if let Ok(known) = serde_json::from_str::<Vec<KnownName>>(json) {
            self.names = NameSnap::new(known);
        }
    }

    /// The tracker's whole state, to carry on after the page is closed or reloaded.
    pub fn snapshot(&self) -> Value {
        serde_json::to_value(&self.tracker).unwrap_or(Value::Null)
    }

    pub fn set_idle_after(&mut self, seconds: f64) {
        self.idle_after = seconds;
        self.tracker.set_idle_after(seconds);
    }

    /// Stops or restarts tracking by hand; frames are still read.
    pub fn set_held(&mut self, held: bool) {
        self.held = held;
        self.tracker.set_held(held);
    }

    /// Starts a new session.
    pub fn reset(&mut self) {
        self.quests = QuestTitles::default();
        self.pickups.reset();
        self.windows.shown = None;
        self.windows.handed.clear();
        self.windows.bag = inventory::TabWatch::default();
        self.tracker = SessionTracker::new(config(self.idle_after));
        self.tracker.set_held(self.held);
    }

    /// Goes back to a session saved by [`LiveReader::snapshot`], in place of the one running
    /// (Undo after New, or Continue after a break began a new one). The time between is not
    /// counted. False, with nothing changed, if `saved` can't be read.
    pub fn resume(&mut self, saved: Value) -> bool {
        let Some(mut tracker) = SessionTracker::restore(config(self.idle_after), saved) else { return false };
        tracker.set_held(self.held);
        self.reset();
        self.tracker = tracker;
        true
    }

    pub fn summary(&self) -> SessionSummary {
        self.tracker.summary()
    }

    /// Reads `frame`, taken at `at` Unix seconds. `other` is set when it shows another character
    /// than the session's, which then starts afresh (the caller saves the old one first, from the
    /// summary it had).
    /// What the readers make of `frame`, without the session: the program's readers that need no
    /// OCR, then the parts read by ocrs. `None` when the frame can't be read at all.
    pub fn analyze(&mut self, frame: &Frame) -> Option<(Analysis, Option<Settled>)> {
        let mut analysis = pipeline::analyze_live(frame, &self.ocr).ok()?;
        if let Some(layout) = &analysis.hud_layout {
            self.ui_scale = Some(ui::hud_scale(frame, layout));
        }
        let Some(recogniser) = self.recogniser.as_deref() else { return Some((analysis, None)) };
        if let (Some(hud), Some(layout)) = (analysis.hud.as_mut(), analysis.hud_layout.as_ref()) {
            let identity = self.identity.read(recogniser, frame, layout);
            hud.job = identity.job;
            hud.name = identity.name;
        }
        if analysis.quest.is_none() {
            let words = &mut self.words;
            analysis.quest = pipeline::read_quests_drawn(frame, analysis.hud_layout.as_ref(), &mut |picture, area| {
                words.read(recogniser, picture, area)
            });
        }
        if analysis.quest_done.is_none()
            && let Some(text) = self.text.as_ref()
        {
            analysis.quest_done = leafline_core::readers::questdone::read(frame, text).ok().flatten();
        }
        let mut settled = None;
        if analysis.map.is_none()
            && let Some(atlas) = self.atlas.as_ref()
            && let Some(raw) = self.title.read(recogniser, frame)
            && let Some((area, _)) = leafline_core::readers::map::title_area(frame)
        {
            settled = title::settle(atlas, &raw, area);
        }
        if let Some(found) = &settled {
            analysis.map = Some(found.reading.clone());
        }
        Some((analysis, settled))
    }

    /// Reads `frame`, taken at `at` Unix seconds. `other` is set when it shows another character
    /// than the session's, which then starts afresh (the caller saves the old one first, from the
    /// summary it had).
    pub fn read(&mut self, frame: &Frame, at: f64) -> Option<(LiveRead, bool)> {
        let started = leafline_core::clock::Instant::now();
        let (mut analysis, settled) = self.analyze(frame)?;
        if let Some(hud) = analysis.hud.as_mut() {
            self.names.snap(&mut hud.name, hud.level, hud.exp.map(|exp| exp.points));
        }
        if let Some(atlas) = self.atlas.as_ref().filter(|_| !self.dataset.quests.is_empty()) {
            self.quests.hold(atlas, &mut analysis.quest);
        }
        let mut sample = Sample::from_analysis(at, &analysis);
        if let Some(found) = settled {
            sample.minimap = self.layouts.get(&found.id).and_then(|l| l.minimap);
            sample.town = found.town;
            sample.kill_exp = found.kill_exp;
        }
        let mut other = false;
        if !self.held {
            if self.tracker.is_other_character(&sample) {
                other = true;
                self.reset();
            }
            self.tracker.push(&sample);
        }
        // While it isn't settled whose game this is (the first readings, or a switch of
        // character), the windows wait: what they show would be kept under a name.
        let read_name = analysis.hud.as_ref().and_then(|h| h.name.as_deref());
        let settled_name = self.tracker.summary().name;
        self.windows.unsettled = !self.held
            && (self.tracker.in_doubt()
                || read_name.is_some_and(|read| !settled_name.is_some_and(|name| name.eq_ignore_ascii_case(read))));
        // Known before the look, which follows the bag: a tab already open at the first read
        // would otherwise be kept with no one's name, and never shown.
        if let Some(hud) = analysis.hud.as_ref().filter(|hud| hud.name.is_some()) {
            self.windows.who = (hud.name.clone(), hud.level);
        }
        self.look(frame, at);
        if !self.windows.unsettled {
            self.follow_windows(frame, &analysis, at);
        }
        analysis.tooltips.clone_from(&self.items);
        let hud = analysis.hud.is_some();
        let ms = started.elapsed().as_secs_f32() * 1000.0;
        let session = self.tracker.summary();
        let seen = leafline_core::service::records::seen_of(&session);
        let smoothed = self.ui_scale.is_some_and(|s| (s - s.round()).abs() > 0.02);
        // The browser can't say whether HDR is on for the game's display; the page adds what it can.
        self.sight.picture(at, frame, &analysis, false, smoothed);
        if !self.held {
            self.sight.session(at, &session, &analysis);
        }
        let sight = self.sight.clone();
        Some((LiveRead { analysis, session, hud, ms, seen, sight }, other))
    }
}

impl LiveReader {
    /// Looks at the Pickup Log alone in `frame`, taken at `at` Unix seconds, as the program does
    /// four times a second between full reads: a line stays readable for only a second or two.
    /// Returns whether a line arrived. The website has no OCR for the lines its font can't finish;
    /// their unknown glyphs stand as gaps that item names fill in.
    pub fn look(&mut self, frame: &Frame, at: f64) -> bool {
        let tooltips = self.hover(frame, at);
        // The open tab is followed between full reads too, so it settles in half a second, not
        // four: reading the window is cheap next to a full read.
        if self.choice.bag && !self.windows.unsettled && at - self.windows.followed_at >= FOLLOW_BAG_EVERY {
            let shown = tooltips.unwrap_or_else(|| !tooltip::name_lines(frame).is_empty());
            self.follow_bag(frame, at, shown);
        }
        if !self.windows.unsettled {
            self.follow_quest_window(frame, at);
        }
        if !self.pickup_log {
            return false;
        }
        let read = self.pickups.read(at, frame, self.ui_scale, &self.ocr);
        if read.layout.is_some() {
            self.tracker.watching_loot();
            self.sight.saw(Reader::PickupLog, at);
        }
        if read.arrivals.is_empty() {
            return false;
        }
        let lines: Vec<Pickup> = read.arrivals.iter().map(|a| as_pickup(self.catalog.as_ref(), a)).collect();
        self.tracker.push_pickups(&lines, at);
        true
    }

    /// The player's switch: count the Pickup Log.
    pub fn set_pickup_log(&mut self, on: bool) {
        self.pickup_log = on;
    }

    /// The player's switch: read a tooltip the mouse rests on. Off forgets the last items.
    pub fn set_item_tooltips(&mut self, on: bool) {
        self.item_tooltips = on;
        if !on {
            self.hover = None;
            self.items_changed = !self.items.is_empty();
            self.items.clear();
        }
    }

    /// The item tooltips last read, if they changed since this was last asked.
    pub fn take_items(&mut self) -> Option<Vec<ItemTooltip>> {
        std::mem::take(&mut self.items_changed).then(|| self.items.clone())
    }

    /// Reads the tooltips in `frame` once they have stood in the same place for [`HOLD`] seconds:
    /// the mouse resting on an item, not passing over it. Each resting place is read once, and
    /// what it names stays until another is read: a tooltip that doesn't settle on an item
    /// leaves the last card as it was. The names go out first; the stats, slower to read, at the
    /// next look while the tooltips are still there.
    /// Gives back whether tooltips showed, when it looked.
    fn hover(&mut self, frame: &Frame, at: f64) -> Option<bool> {
        if !self.item_tooltips || self.recogniser.is_none() || self.catalog.is_none() {
            return None;
        }
        let found = tooltip::name_lines(frame);
        if found.is_empty() {
            self.hover = None;
            return Some(false);
        }
        self.hover_more(frame, at, found);
        Some(true)
    }

    fn hover_more(&mut self, frame: &Frame, at: f64, found: Vec<NameLines>) {
        let places: Vec<Rect> = found.iter().map(|n| n.bullet).collect();
        let (Some(recogniser), Some(catalog)) = (self.recogniser.as_deref(), self.catalog.as_ref()) else { return };
        let hover = match &mut self.hover {
            Some(hover) if same_places(&hover.places, &places) => hover,
            _ => {
                self.hover = Some(Hover { places, since: at, read: false, got: false, stats_for: Vec::new(), stats_tries: 0, unplaced: Vec::new(), place_tries: 0 });
                return;
            }
        };
        let fresh = !hover.read;
        if fresh {
            if at - hover.since < HOLD {
                return;
            }
            hover.read = true;
            let named = self.tooltips.named(recogniser, catalog, frame, found);
            if named.is_empty() {
                return;
            }
            hover.got = true;
            // A new copy of the same item may differ, so its card starts again from the name.
            let items: Vec<ItemTooltip> = named.iter().map(|(item, _)| item.clone()).collect();
            // An item with no stats (a scroll, a potion) is read whole by its name: the hovered one
            // goes on its slot now, which tells apart items drawn alike.
            // Any of the tooltips may be the hovered one: the one standing over a bag slot is.
            let plain: Vec<Unplaced> = named
                .iter()
                .filter(|(item, _)| item.plain)
                .filter_map(|(item, drawn)| {
                    let found = catalog.item_like(&item.name, None)?;
                    Some(Unplaced { item: item.clone(), id: Some(found.id), facts: Some(SlotFacts::of(found)), drawn: drawn.clone(), plain: true })
                })
                .collect();
            hover.unplaced = plain;
            hover.place_tries = 0;
            place(hover, &mut self.windows, frame);
            hover.stats_for = named.into_iter().filter(|(item, _)| !item.plain).map(|(_, drawn)| drawn).collect();
            self.items_changed |= !same_items(&items, &self.items);
            self.items = items;
        } else {
            place(hover, &mut self.windows, frame);
        }
        // Gear's stats are read in the same look as its name, so its slot gets its mark a look
        // sooner; each tooltip with none read yet (still being drawn, or a blurred frame of the
        // video) is tried again at the next looks while it stays. Each on its own: the worn piece
        // beside the hovered one often reads first.
        let Some(hover) = self.hover.as_mut() else { return };
        if hover.stats_for.is_empty() {
            return;
        }
        let pending = std::mem::take(&mut hover.stats_for);
        hover.stats_tries += 1;
        // Each pending name with its item, as shown now (they are matched by where they stand).
        let at = |drawn: &NameLines| drawn.bullet.x - 4.0 * drawn.unit;
        let mut pairs: Vec<(ItemTooltip, NameLines)> = pending
            .into_iter()
            .filter_map(|drawn| Some((self.items.iter().find(|t| (t.panel.x - at(&drawn)).abs() < 1.0)?.clone(), drawn)))
            .collect();
        self.tooltips.fill_stats(recogniser, catalog, frame, &mut pairs);
        // Gear shows the worn piece beside the hovered one, often with its name at the same
        // height, so the hovered one is whichever stands over a bag slot, not the first read.
        let read = |item: &ItemTooltip| !item.stats.is_empty() || item.remaining_enhancements.is_some();
        let unread: Vec<NameLines> = pairs.iter().filter(|(item, _)| !read(item)).map(|(_, drawn)| drawn.clone()).collect();
        let gear: Vec<Unplaced> = pairs
            .iter()
            .filter(|(item, _)| read(item))
            .map(|(item, drawn)| {
                let found = catalog.item_like(&item.name, None);
                Unplaced { item: item.clone(), id: found.map(|found| found.id), facts: found.map(SlotFacts::of), drawn: drawn.clone(), plain: false }
            })
            .collect();
        if let Some(hover) = self.hover.as_mut() {
            if hover.stats_tries < STATS_TRIES {
                hover.stats_for = unread;
            }
            // With nothing newly read, what is still waiting for a slot goes on waiting.
            if !gear.is_empty() {
                hover.unplaced = gear;
                hover.place_tries = 0;
                place(hover, &mut self.windows, frame);
            }
        }
        if self.choice.worn
            && let Some(window) = &self.windows.worn.last
            && let Some((item, drawn)) = pairs.first()
            && self.items.first().is_some_and(|first| first.panel.x == item.panel.x)
            && (!item.stats.is_empty() || item.remaining_enhancements.is_some())
            && let Some(slot) = catalog.item_like(&item.name, self.windows.who.1).and_then(|i| WornSlot::of_data(&i.slot))
            && hovered_worn_slot(frame, window, drawn, slot)
            && let Some(piece) = worn_service::piece_of(catalog, slot, item, self.windows.who.1)
        {
            self.windows.reads.worn_item = Some(WornRead { slot, piece, character: self.windows.who.0.clone() });
        }
        let mut items = self.items.clone();
        for (read, _) in pairs {
            if let Some(item) = items.iter_mut().find(|t| t.panel.x == read.panel.x) {
                *item = read;
            }
        }
        if !same_items(&items, &self.items) {
            self.items = items;
            self.items_changed = true;
        }
    }

    /// The item tooltips in `frame` whose names settle on one item in the data: nothing until
    /// the page has handed over ocrs's model and `items.json`.
    pub fn read_items(&mut self, frame: &Frame) -> Vec<ItemTooltip> {
        let (Some(recogniser), Some(catalog)) = (self.recogniser.as_deref(), self.catalog.as_ref()) else { return Vec::new() };
        self.tooltips.read(recogniser, catalog, frame)
    }

    /// The tooltips' names in `frame` as read, before settling (for measuring).
    pub fn read_item_names(&mut self, frame: &Frame) -> Vec<ReadName> {
        let Some(recogniser) = self.recogniser.as_deref() else { return Vec::new() };
        self.tooltips.read_names(recogniser, frame)
    }
}

impl LiveReader {
    /// The player's switches: update the build from the Character Stat and Skill windows; check
    /// the inventory tab that's open (sell or keep); keep the quest log from the Quest window.
    pub fn set_windows(&mut self, character: bool, bag: bool, quest_log: bool, look: bool, worn: bool) {
        self.choice = WindowChoice { character, bag, quest_log, look, worn };
        if !worn {
            self.windows.worn = WornWatch::default();
        }
        if !bag {
            self.windows.bag = inventory::TabWatch::default();
            self.windows.shown = None;
            self.windows.handed.clear();
        }
        if !look {
            self.windows.look = charinfo::LookWatch::default();
        }
    }

    /// Reads a window afresh ("Read again"): `bag`, `worn` or `quests`. What shows next is
    /// handed over even when it is what was read before.
    pub fn read_again(&mut self, window: &str) {
        match window {
            "bag" => {
                self.windows.shown = None;
                self.windows.provisional = false;
                self.windows.handed.clear();
                self.windows.bag = inventory::TabWatch::default();
            }
            "worn" => self.windows.worn = WornWatch::default(),
            "quests" => {
                self.windows.quest_log = Default::default();
                self.windows.quest_fresh = true;
            }
            _ => {}
        }
    }

    /// The call just made took `ms`. If it read some of the Quest window, the next reading of it
    /// waits a while, longer once a read is done than between its steps, so the other readers
    /// keep their turn: reading it is slow in a browser.
    pub fn quest_took(&mut self, ms: f64) {
        if !std::mem::take(&mut self.windows.quest_stepped) {
            return;
        }
        let factor = if self.windows.quest_job.is_some() { QUEST_STEP_HOLD } else { QUEST_READ_HOLD };
        self.windows.quest_hold_until = self.windows.quest_read_at + ms.clamp(0.0, 60_000.0) * factor / 1000.0;
    }

    /// Where each of the game's windows that shows stands, for the page to say, as a list of the
    /// window (`quests`, `bag:<tab>`, `equip`, `stats`, `look`) and `reading` (not yet got: keep
    /// it still), `done` (read) or `stuck` (given up until it changes). A tooltip the mouse rests
    /// on is listed too, as `item`.
    pub fn window_views(&self) -> Vec<(String, &'static str)> {
        // A tooltip that names nothing (a skill's, say) isn't spoken of once tried.
        let item = self.hover.as_ref().and_then(|hover| match (hover.read, hover.got) {
            (false, _) => Some("reading"),
            (true, false) => None,
            (true, true) if !hover.stats_for.is_empty() => Some("reading"),
            (true, true) => Some("done"),
        });
        let item = item.map(|view| ("item".to_string(), view));
        let w = &self.windows;
        if w.unsettled {
            return item.into_iter().collect();
        }
        let bag = w.bag_view.filter(|_| self.choice.bag).and_then(|(tab, view)| {
            let tab = serde_json::to_value(tab).ok()?;
            Some((format!("bag:{}", tab.as_str()?), view))
        });
        [
            ("quests", self.choice.quest_log, w.quest_view),
            ("equip", self.choice.worn, w.worn.view()),
            ("stats", self.choice.character, w.character_view),
            ("look", self.choice.look, w.look_view),
        ]
        .into_iter()
        .filter(|(_, on, view)| *on && !view.is_empty())
        .map(|(window, _, view)| (window.to_string(), view))
        .chain(bag)
        .chain(item)
        .collect()
    }

    /// What the windows gave since this was last asked; `None` with nothing new.
    pub fn take_windows(&mut self) -> Option<WindowReads> {
        let mut reads = std::mem::take(&mut self.windows.reads);
        if self.windows.unsettled {
            reads.slot = None;
            reads.worn_item = None;
        }
        (!reads.is_empty()).then_some(reads)
    }

    /// Follows the game's windows on a full read, as the program's live loop does: each is read
    /// once it has shown the same twice in a row, and again only when that changes.
    fn follow_windows(&mut self, frame: &Frame, analysis: &Analysis, at: f64) {
        let hud = analysis.hud.as_ref();
        let name = hud.and_then(|h| h.name.clone());
        let level = hud.and_then(|h| h.level);
        let scale = analysis.hud_layout.as_ref().map(|layout| ui::hud_scale(frame, layout));
        self.windows.who = (name.clone(), level);
        if name.is_some() {
            self.windows.quest_name.clone_from(&name);
        }
        // A tooltip hides slots and may be one of the window's own: the window is read when none shows.
        let tooltip_shown = (self.choice.bag || self.choice.worn) && !tooltip::name_lines(frame).is_empty();
        if self.choice.worn && !tooltip_shown
            && let Some(window) = self.windows.worn.settled(equipment::read(frame))
        {
            let mut seen = SeenWorn::new(&window, name.clone(), level);
            seen.read_id = Some((at * 1000.0) as u64);
            self.windows.reads.worn = Some(seen);
            self.sight.saw(Reader::EquipWindow, at);
        }
        if self.choice.character
            && let Some(layout) = &analysis.hud_layout
        {
            let glance = character::glance(frame, layout, level);
            // A window can't be matched to a build without the player's name.
            if self.windows.character.settled(glance) {
                self.windows.character_got = false;
                if name.is_some()
                    && let Some(windows) = self.read_character_windows(frame, Some(layout))
                {
                    self.windows.reads.character = Some(CharacterScan { name: name.clone(), level, windows });
                    self.windows.character_got = true;
                    self.sight.saw(Reader::CharacterWindows, at);
                }
            }
            self.windows.character_view = match (self.windows.character.open(), self.windows.character.is_read()) {
                (false, _) => "",
                (true, false) => "reading",
                (true, true) if self.windows.character_got => "done",
                (true, true) => "stuck",
            };
        }
        if self.choice.bag {
            self.follow_bag(frame, at, tooltip_shown);
        }
        if self.choice.look {
            // Only the player's own window is cut out (the name under the picture must be the
            // HUD's); another player's gives nothing, and nothing of it is kept.
            let portrait = name.as_deref().and_then(|own| charinfo::read(frame, analysis.hud_layout.as_ref(), own, self.text.as_ref()));
            let shows = portrait.is_some();
            if let Some(kept) = self.windows.look.follow(portrait)
                && let Some(seen) = name.as_deref().and_then(|own| kept.seen(own))
            {
                self.windows.reads.look = Some(seen);
                self.sight.saw(Reader::CharacterLook, at);
            }
            self.windows.look_view = match (shows, self.windows.look.kept()) {
                (false, _) => "",
                (true, true) => "done",
                (true, false) => "reading",
            };
        }
        self.windows.scale = scale;
        self.follow_quest_window(frame, at);
    }

    /// Follows the Quest window, on full reads and between them: read once it has shown the same
    /// twice in a row. Whose it is, and the UI's size, are as the last full read had them.
    fn follow_quest_window(&mut self, frame: &Frame, at: f64) {
        if !self.choice.quest_log || self.text.is_none() {
            return;
        }
        let scale = self.windows.scale;
        let glance = questlog::glance(frame, scale);
        if glance.is_none() {
            let since = *self.windows.quest_closed.get_or_insert(at);
            if at - since >= QUEST_WINDOW_CLOSED_AFTER {
                self.windows.quest_fresh = true;
            }
        } else {
            self.windows.quest_closed = None;
        }
        self.read_quest_window_now(frame, glance.clone(), at);
        self.windows.quest_view = match &glance {
            None => "",
            Some(_) if !self.windows.quest_log.holds(&glance) || self.windows.quest_job.is_some() => "reading",
            Some(_) if self.windows.quest_got => "done",
            Some(_) => "stuck",
        };
    }

    /// Reads on with the Quest window as `glance` shows it, when it is time to.
    fn read_quest_window_now(&mut self, frame: &Frame, glance: Option<questlog::Glance>, at: f64) {
        let scale = self.windows.scale;
        if at < self.windows.quest_hold_until {
            return;
        }
        // A read under way goes on with the next picture of the same view; otherwise a view that
        // has held still is begun.
        let continuing = self.windows.quest_job.is_some() && self.windows.quest_log.holds(&glance);
        if !continuing {
            self.windows.quest_job = None;
            if !self.windows.quest_log.settled(glance) {
                return;
            }
            self.windows.quest_got = false;
        }
        self.windows.quest_read_at = at;
        // Without a name nothing could be kept, so the view isn't marked as read.
        let Some(name) = self.windows.quest_name.clone() else {
            self.windows.quest_job = None;
            self.windows.quest_log.retry();
            return;
        };
        self.windows.quest_stepped = true;
        match self.read_quest_step(frame, scale) {
            Some(questlog::Step::Done(reading)) => {
                self.windows.quest_got = true;
                let fresh = std::mem::take(&mut self.windows.quest_fresh);
                self.windows.reads.quest_log = Some(QuestLogSeen { name, reading, fresh });
                self.sight.saw(Reader::QuestWindow, at);
            }
            Some(questlog::Step::More) => {}
            Some(questlog::Step::Closed) | None => {
                self.windows.quest_job = None;
                self.windows.quest_log.retry();
            }
        }
    }

    /// Follows the open inventory tab: hands it over once it has read the same twice in a row
    /// clear of tooltips, and keeps the view a hovered item is placed on.
    fn follow_bag(&mut self, frame: &Frame, at: f64, tooltip_shown: bool) {
        self.windows.followed_at = at;
        // Scrolled with the cursor resting on an item: no read is free of its tooltip until it
        // moves, so the tab is read under the tooltip for the hover alone.
        if self.choice.bag
            && tooltip_shown
            && (self.windows.scrolled && self.windows.shown.is_none() || self.windows.shown.is_some())
            && let Some(view) = inventory::read_video(frame).filter(|view| view.tab.is_some() && view.scroll.is_some())
        {
            let moved = |kept: &inventory::Inventory| {
                kept.tab == view.tab && view.scroll.zip(kept.scroll).is_some_and(|(now, then)| now.abs_diff(then) > 3)
            };
            if self.windows.shown.as_ref().is_none_or(|(_, kept)| moved(kept)) {
                self.windows.shown = Some(((at * 1000.0) as u64, view));
                self.windows.provisional = true;
                self.windows.scrolled = false;
                self.windows.bag = inventory::TabWatch::default();
            }
        }
        if self.choice.bag && !tooltip_shown {
            let view = inventory::read_video(frame);
            // The kept view stays while the cursor moves over its slots (a picture changed, the
            // slots and scroll as they were); hovers between two items would lose it otherwise.
            // A few frames the window can't be read from (the cursor or a fading tooltip over it)
            // don't lose it either: only another view, or the window gone for a while, does.
            if let Some((_, kept)) = self.windows.shown.as_mut() {
                match view.as_ref() {
                    Some(view) if inventory::same_view(kept, view) => {
                        kept.window = view.window;
                        kept.scroll = view.scroll.or(kept.scroll);
                        self.windows.shown_missed = 0;
                    }
                    None if self.windows.shown_missed < SHOWN_MISSES => self.windows.shown_missed += 1,
                    seen => {
                        self.windows.scrolled = seen.is_some_and(|view| {
                            view.tab == kept.tab && view.scroll.zip(kept.scroll).is_some_and(|(now, then)| now.abs_diff(then) > 3)
                        });
                        self.windows.shown = None;
                        self.windows.provisional = false;
                        self.windows.shown_missed = 0;
                        self.windows.bag = inventory::TabWatch::default();
                    }
                }
            }
            // Lost and then seen again as it was (the cursor kept moving, so it never read the
            // same twice to settle): the view handed over for it is the one shown.
            if self.windows.shown.is_none()
                && let Some(view) = view.as_ref()
                && let Some((read_id, last)) = self.windows.handed.iter().find(|(_, last)| inventory::same_view(last, view))
            {
                let mut kept = last.clone();
                kept.window = view.window;
                self.windows.shown = Some((*read_id, kept));
                self.windows.scrolled = false;
            }
            let open = view.as_ref().and_then(|view| view.tab);
            let at_once = self.windows.scrolled && self.windows.shown.is_none();
            let settled = self.windows.bag.settled(view.clone());
            let seen = settled.or_else(|| view.filter(|view| at_once && view.tab.is_some() && view.scroll.is_some()));
            if let Some(seen) = seen {
                self.windows.scrolled = false;
                // The view a hover already landed on keeps its id, so the hover goes on it.
                let read_id = match &self.windows.shown {
                    Some((id, kept)) if self.windows.provisional && inventory::same_view(kept, &seen) => *id,
                    _ => (at * 1000.0) as u64,
                };
                self.windows.provisional = false;
                let mut bag = SeenBag::new(&seen, self.windows.who.0.clone(), self.windows.who.1);
                bag.read_id = Some(read_id);
                self.windows.reads.bag = Some(bag);
                self.sight.saw(Reader::Inventory, at);
                if seen.tab.is_some() {
                    self.windows.shown = Some((read_id, seen.clone()));
                    self.windows.handed.retain(|(_, last)| !inventory::same_view(last, &seen));
                    self.windows.handed.insert(0, (read_id, seen.clone()));
                    self.windows.handed.truncate(HANDED_KEPT);
                }
                self.windows.bag.checked(seen);
            }
            // A picture the window couldn't be read from leaves it as it stood while it is kept.
            self.windows.bag_view = match (&self.windows.shown, open) {
                (Some((_, kept)), _) if !self.windows.provisional => kept.tab.map(|tab| (tab, "done")),
                (_, open) => open.map(|tab| (tab, "reading")),
            };
        }
    }

    /// The Character Stat and Skill windows in `frame`, skill names read by ocrs; `None` with
    /// neither open (or before the page has handed over ocrs's model).
    pub fn read_character_windows(&self, frame: &Frame, layout: Option<&leafline_core::readers::hud::HudLayout>) -> Option<character::CharacterReading> {
        let text = self.text.as_ref()?;
        let windows = character::read(frame, layout, text).ok()?;
        (windows.stats.is_some() || windows.skills.is_some() || windows.detail.is_some()).then_some(windows)
    }

    /// The Quest window in `frame`, read whole by ocrs (the measuring examples'); `None` with it
    /// closed (or before the page has handed over ocrs's model).
    pub fn read_quest_window(&self, frame: &Frame, scale: Option<f32>) -> Option<QuestLogReading> {
        let sure = |title: &str, cut: bool| self.atlas.as_ref().is_some_and(|atlas| atlas.quest_title_sure(title, cut));
        questlog::read_list_only(frame, scale, self.text.as_ref()?, &sure).ok().flatten()
    }

    /// A way of reading the Quest window in `frame` by ocrs, the last of them giving the reading
    /// (`Step::Done`); `None` before the page has handed over ocrs's model or if reading failed.
    fn read_quest_step(&mut self, frame: &Frame, scale: Option<f32>) -> Option<questlog::Step> {
        let sure = |title: &str, cut: bool| self.atlas.as_ref().is_some_and(|atlas| atlas.quest_title_sure(title, cut));
        let mut job = self.windows.quest_job.take();
        let step = questlog::read_list_step(frame, scale, self.text.as_ref()?, &sure, &mut job).ok();
        self.windows.quest_job = job;
        step
    }
}

/// How far, in game pixels, the pointer worked out from a tooltip may lie from the slot.
const WORN_REACH: u32 = 16;

/// Whether a tooltip is of what's worn in `slot`, the item's own kind of slot: the cursor, a
/// fixed way from the tooltip's name bullet, is on or by it. The working out is rough (a pointer
/// held with its tip at a slot's edge lands outside it), so the item says which slot and the
/// place only that the hover is the window's. A tooltip pushed in by the frame's edge doesn't say.
fn hovered_worn_slot(frame: &Frame, window: &EquipWindow, name: &NameLines, slot: WornSlot) -> bool {
    let unit = window.unit as f32;
    if (name.unit - unit).abs() > 0.45
        || name.bullet.x + 239.0 * unit >= frame.width() as f32
        || tooltip::stat_lines(frame, name).last().is_some_and(|line| line.bottom() + 18.0 * unit >= frame.height() as f32)
    {
        return false;
    }
    window.near(slot, name.bullet.x + name.bullet.w / 2.0 - 18.0 * unit, name.bullet.center_y() - 40.0 * unit, WORN_REACH)
}

/// Tooltips found at the last looks: where (their bullets), since when, and whether read.
struct Hover {
    places: Vec<Rect>,
    since: f64,
    read: bool,
    /// Whether the read named an item.
    got: bool,
    /// The equipment names read whose stats are still to be read, and the looks spent on them.
    stats_for: Vec<NameLines>,
    stats_tries: u32,
    /// Items read that no view could place yet, and the looks spent trying.
    unplaced: Vec<Unplaced>,
    place_tries: u32,
}

/// A settled log line as the session counts it, as the program's live loop takes it
/// (`src-tauri/src/app/live.rs`).
fn as_pickup(catalog: Option<&Catalog>, arrival: &pickup::Arrival) -> Pickup {
    let Some(line) = &arrival.line else { return Pickup::Unread };
    match &line.gain {
        pickup::Gain::Mesos { amount } => Pickup::Mesos(*amount),
        pickup::Gain::Exp { amount } => Pickup::Exp { amount: *amount, party: line.party },
        pickup::Gain::PartyBonus { amount } => Pickup::PartyBonus(*amount),
        pickup::Gain::Item { name, quantity, tab, cut_short } => match catalog.and_then(|c| name_item(c, name, *tab, *cut_short)) {
            Some(item) => Pickup::Item { id: Some(item.id), name: item.name.clone(), count: *quantity },
            None => Pickup::Item { id: None, name: name.clone(), count: *quantity },
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use leafline_core::capturetest::pattern::{self, WindowInfo};

    #[test]
    fn a_frame_with_no_hud_reads_and_tracks_nothing() {
        let frame = pattern::draw(WindowInfo { width: 1280, height: 720, scale_milli: 1000 });
        let mut live = LiveReader::new(15.0);
        let (read, other) = live.read(&frame, 1_000.0).expect("read");
        assert!(!read.hud && !other);
        assert_eq!(read.session.exp_gained, 0);
    }

    #[test]
    fn a_snapshot_carries_the_session_on() {
        let live = LiveReader::new(15.0);
        let saved = live.snapshot();
        assert!(LiveReader::restore(20.0, saved).is_some());
        assert!(LiveReader::restore(20.0, Value::String("nonsense".into())).is_none());
    }

    #[test]
    fn resuming_goes_back_to_the_saved_session() {
        let mut live = LiveReader::new(15.0);
        live.tracker.push_pickups(&[leafline_core::loot::Pickup::Mesos(50)], 0.0);
        let saved = live.snapshot();
        live.reset();
        assert_eq!(live.summary().loot.mesos, 0);
        assert!(live.resume(saved));
        assert_eq!(live.summary().loot.mesos, 50);
        assert!(!live.resume(Value::String("nonsense".into())));
        assert_eq!(live.summary().loot.mesos, 50, "a bad snapshot changes nothing");
    }
}
