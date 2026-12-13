//! What the character wears, from the Equipment window's Equip tab while live reading runs, as the
//! website reads it (`service::worn`, which both share): the tab is read once it has shown the
//! same twice, each filled slot named by its picture, and the build kept in step. An item hovered
//! in the window is read as that very copy, with its own stats. Each check is kept as the
//! character's last (`worn::keep`). Pictures come through the picture cache; nothing read leaves
//! the PC. The player's switch is `live.wornGear`.

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State};

use super::bag::Cache;
use super::host::AppHost;
use super::pictures::PictureState;
use super::report;
use crate::error::Result;
use crate::pipeline::Analysis;
use crate::readers::equipment::{self, EquipWindow, WornSlot, WornWatch, hovered_worn_slot};
use crate::readers::tooltip::{self, ItemTooltip};
use crate::session::SessionSummary;
use crate::vision::Frame;
use leafline_core::service::host::Host;
use leafline_core::service::worn::{self, SeenWorn, WORN_EVENT, WornCheck};

/// One check at a time: a second waits for the first, so each starts from the one before.
#[derive(Default)]
pub struct WornState {
    checking: Mutex<()>,
    /// The Equipment window as last read, for an item hovered in it.
    window: Mutex<Option<EquipWindow>>,
}

/// Follows the Equipment window across live pictures.
#[derive(Default)]
pub struct WornFollow {
    watch: WornWatch,
}

impl WornFollow {
    /// `tooltip_shown`: a tooltip hides slots and may be one of the window's own, so the window
    /// is read only when none shows.
    pub fn follow(&mut self, app: &AppHandle, frame: &Frame, analysis: &Analysis, session: &SessionSummary) {
        if !tooltip::name_lines(frame).is_empty() {
            return;
        }
        let settled = self.watch.settled(equipment::read(frame));
        *app.state::<WornState>().window.lock().expect("worn lock") = self.watch.last().cloned();
        let Some(window) = settled else { return };
        super::live::see(app, crate::sight::Reader::EquipWindow);
        let hud = analysis.hud.as_ref();
        let seen = SeenWorn::new(
            &window,
            hud.and_then(|h| h.name.clone()).or_else(|| session.name.clone()),
            hud.and_then(|h| h.level).or(session.level),
        );
        let handle = app.clone();
        let spawned = std::thread::Builder::new().name("worn-check".into()).spawn(move || check(&handle, &seen));
        if let Err(err) = spawned {
            report::note(format!("Couldn't check what's worn: {err}"));
        }
    }

    /// Where the window stands for the pages' note: `reading` or `done`, nothing while closed.
    pub fn view(&self) -> super::views::View {
        Some(self.watch.view()).filter(|view| !view.is_empty())
    }
}

fn check(app: &AppHandle, seen: &SeenWorn) {
    let state = app.state::<WornState>();
    let _one = state.checking.lock().expect("worn lock");
    let host = AppHost::new(app);
    let pictures = app.state::<PictureState>();
    match worn::check(&host, &Cache(&pictures), seen) {
        Ok(mut check) => {
            if let Ok(Some(previous)) = worn::last(&host, check.character.as_deref()) {
                worn::keep_reads(&previous, &mut check);
            }
            if let Err(err) = worn::keep(&host, &check) {
                report::note(format!("Couldn't keep what's worn: {err}"));
            }
            let _ = app.emit(WORN_EVENT, &check);
        }
        Err(err) => report::note(format!("Couldn't check what's worn: {err}")),
    }
}

/// An item read from a hovered tooltip: when it is one worn in the Equipment window as last read,
/// it is kept as that very copy, with its own stats, and worn in the build.
pub fn hovered(app: &AppHandle, frame: &Frame, items: &[ItemTooltip]) {
    let state = app.state::<WornState>();
    let Some(window) = state.window.lock().expect("worn lock").clone() else { return };
    let host = AppHost::new(app);
    let Some(catalog) = host.map().catalog() else { return };
    let analysis = super::readings::current_analysis(app);
    let session = super::readings::current_session(app);
    let hud = analysis.as_ref().and_then(|a| a.hud.as_ref());
    let character = hud.and_then(|h| h.name.clone()).or_else(|| session.as_ref().and_then(|s| s.name.clone()));
    let level = hud.and_then(|h| h.level).or_else(|| session.as_ref().and_then(|s| s.level));
    let names = tooltip::name_lines(frame);
    let Some(item) = items.first() else { return };
    // The first tooltip is the hovered item's; one shown beside it is the worn copy compared.
    let Some(drawn) = names.iter().min_by(|a, b| (a.bullet.x - item.panel.x).abs().total_cmp(&(b.bullet.x - item.panel.x).abs())) else {
        return;
    };
    if item.stats.is_empty() && item.remaining_enhancements.is_none() {
        return;
    }
    let Some(slot) = catalog.item_like(&item.name, level).and_then(|i| WornSlot::of_data(&i.slot)) else { return };
    if !hovered_worn_slot(frame, &window, drawn, slot) {
        return;
    }
    let Some(piece) = worn::piece_of(&catalog, slot, item, level) else { return };
    let _one = state.checking.lock().expect("worn lock");
    if character.is_some()
        && let Ok(Some(mut check)) = worn::last(&host, character.as_deref())
        && worn::add_read(&mut check, slot, &piece)
    {
        let _ = worn::keep(&host, &check);
        let _ = app.emit(WORN_EVENT, &check);
    }
    if let Err(err) = worn::wear_read(&host, slot, piece, character.as_deref()) {
        report::note(format!("Couldn't wear the hovered item in the build: {err}"));
    }
}

/// The character's last check, for a window that opens after it.
#[tauri::command]
pub fn last_worn(app: AppHandle, _state: State<WornState>, character: Option<String>) -> Result<Option<WornCheck>> {
    worn::last(&AppHost::new(&app), character.as_deref())
}
