//! Where each of the game's windows that shows stands while the live loop reads it, for the pages'
//! "Reading your …" note and read marks, as the website's reader gives them
//! (`leafline-capture`'s `LiveReader::window_views`): `reading` (keep it still), `done` or `stuck`
//! (given up until it changes). Sent to every window only when it changes; nothing leaves the PC.

use std::collections::BTreeMap;

use tauri::{AppHandle, Emitter};

/// Emitted to every window with the views, a map of window to state; empty once nothing shows.
pub const WINDOW_VIEWS_EVENT: &str = "window-views";

pub type View = Option<&'static str>;

/// The state of a window read once it has shown the same twice: `open` it shows, `read` the view
/// showing was given to be read, `got` that read gave something.
pub fn of(open: bool, read: bool, got: bool) -> View {
    match (open, read, got) {
        (false, _, _) => None,
        (true, false, _) => Some("reading"),
        (true, true, true) => Some("done"),
        (true, true, false) => Some("stuck"),
    }
}

/// The views as last sent.
#[derive(Default)]
pub struct WindowViews {
    windows: BTreeMap<String, &'static str>,
    item: View,
    sent: Option<BTreeMap<String, &'static str>>,
}

impl WindowViews {
    /// The windows' views from a full read: the Quest window, a bag tab (`bag:<tab>`), the Stat
    /// and Skill windows (`stats`) and Character Info (`look`).
    pub fn set_windows(&mut self, views: impl IntoIterator<Item = (String, View)>) {
        self.windows = views.into_iter().filter_map(|(window, view)| Some((window, view?))).collect();
    }

    /// The tooltip the mouse rests on, looked at between full reads too.
    pub fn set_item(&mut self, view: View) {
        self.item = view;
    }

    /// Sends the views when they changed.
    pub fn publish(&mut self, app: &AppHandle) {
        let mut all = self.windows.clone();
        if let Some(item) = self.item {
            all.insert("item".into(), item);
        }
        if self.sent.as_ref() != Some(&all) {
            let _ = app.emit(WINDOW_VIEWS_EVENT, &all);
            self.sent = Some(all);
        }
    }

    /// Nothing shows: the game closed or reading stopped.
    pub fn clear(&mut self, app: &AppHandle) {
        self.windows.clear();
        self.item = None;
        self.publish(app);
    }
}
