// The website desk in the browser's history: opening a view, a kind in Look up or a page there
// adds an entry, so Back steps back through them before it leaves the site.

import { pushState, replaceState } from "$app/navigation";
import { page } from "$app/state";
import { tick, untrack } from "svelte";

import type { DeskView } from "./desk";
import { restore, snapshot, type LookupSnapshot } from "./lookupNav.svelte";
import { mapView } from "./places.svelte";

interface Place {
  view: DeskView;
  look: LookupSnapshot | null;
}

/** What makes two places different entries. Typing alone doesn't. */
const keyOf = (at: Place) => (at.look ? `${at.view}:${at.look.all}:${at.look.all ? "" : at.look.mode}:${at.look.id}` : at.view);

const stateOf = (at: Place) => ({ desk: at }) as unknown as App.PageState;
const placeIn = (state: App.PageState) => (state as unknown as { desk?: Place }).desk;

/** Call while the desk page is being set up. `show` switches it to a view. */
export function followDeskTrail(view: () => DeskView, show: (view: DeskView) => void) {
  let last: Place | null = null;
  let ready = $state(false);

  // The router takes no entries until the page is up.
  $effect(() => {
    void tick().then(() => setTimeout(() => (ready = true)));
  });

  $effect(() => {
    if (!ready) return;
    const now: Place = { view: view(), look: view() === "lookup" ? snapshot() : null };
    untrack(() => {
      const was = last;
      last = now;
      if (!was) replaceState("", stateOf(now));
      else if (keyOf(was) !== keyOf(now)) {
        // A map page that follows the player moves by itself: that isn't a step to go back over.
        const followed = now.look?.mode === "maps" && !now.look.all && mapView.follow && was.look?.mode === "maps";
        if (followed) replaceState("", stateOf(now));
        else {
          // The entry being left keeps the words as they ended up.
          replaceState("", stateOf(was));
          pushState("", stateOf(now));
        }
      }
    });
  });

  $effect(() => {
    const to = placeIn(page.state);
    untrack(() => {
      if (!to || !last || keyOf(to) === keyOf(last)) return;
      last = to;
      if (to.look) restore(to.look);
      show(to.view);
    });
  });
}
