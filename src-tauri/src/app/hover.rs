//! Item cards from a held hover, as the website reads them (`leafline-capture`'s
//! `LiveReader::hover`): the live loop shows each picture it takes here, a tooltip that stays in
//! one place for `tooltip::hover::HOLD` seconds is read once, by the same reader as the Read item
//! hotkey, and its card stays until another is read. A tooltip passed over on the way to another
//! item isn't read, and one that names nothing leaves the last card as it was. Tooltips are found
//! by the picture alone (`tooltip::name_lines`), so looking costs no OCR; the read itself runs
//! beside the live loop. The player's switch is `live.itemTooltips`.

use std::sync::Arc;
use std::sync::atomic::{AtomicU8, Ordering};
use std::time::Instant;

use tauri::AppHandle;

use super::live;
use crate::readers::tooltip::{self, hover::{Rest, same_places}};
use crate::vision::{Frame, Rect};

/// Follows the tooltips across live pictures.
pub struct ItemHover {
    rest: Rest,
    /// The latest picture with the tooltips held, read once they have stood still long enough.
    frame: Option<Arc<Frame>>,
    /// Where [`Rest`]'s seconds count from.
    origin: Instant,
    /// Where the tooltips stand, and how the read of them went: [`PENDING`], [`GOT`] or [`NOTHING`].
    held: Vec<Rect>,
    outcome: Option<Arc<AtomicU8>>,
}

/// How the read of a held tooltip went, as the reading thread leaves it.
pub const PENDING: u8 = 0;
pub const GOT: u8 = 1;
pub const NOTHING: u8 = 2;

impl Default for ItemHover {
    fn default() -> Self {
        Self { rest: Rest::default(), frame: None, origin: Instant::now(), held: Vec::new(), outcome: None }
    }
}

impl ItemHover {
    /// One look at the game: `frame` is a new picture, or `None` when the game hasn't drawn a new
    /// one since the last (a tooltip held over a still scene).
    pub fn look(&mut self, app: &AppHandle, frame: Option<&Arc<Frame>>) {
        let at = self.origin.elapsed().as_secs_f64();
        if let Some(frame) = frame {
            let places: Vec<Rect> = tooltip::name_lines(frame).iter().map(|n| n.bullet).collect();
            self.frame = (!places.is_empty()).then(|| frame.clone());
            if !same_places(&self.held, &places) {
                self.outcome = None;
                self.held.clone_from(&places);
            }
            self.rest.seen(places, at);
        }
        if self.rest.due(at)
            && let Some(frame) = self.frame.clone()
        {
            let outcome = Arc::new(AtomicU8::new(PENDING));
            if live::read_hovered(app, frame, outcome.clone()) {
                self.outcome = Some(outcome);
            } else {
                // An item check is already under way: this hover is read at the next look.
                self.rest.again();
            }
        }
    }

    /// Where the tooltip the mouse rests on stands: being read until its card is in, nothing once a
    /// tooltip that names nothing (a skill's, say) has been tried.
    pub fn view(&self) -> super::views::View {
        self.frame.as_ref()?;
        match self.outcome.as_ref().map(|o| o.load(Ordering::SeqCst)) {
            None | Some(PENDING) => Some("reading"),
            Some(GOT) => Some("done"),
            Some(_) => None,
        }
    }

    /// Lets go of the last picture, with the switch off.
    pub fn forget(&mut self) {
        self.rest = Rest::default();
        self.frame = None;
        self.held.clear();
        self.outcome = None;
    }
}
