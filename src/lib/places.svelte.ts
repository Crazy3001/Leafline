// The map and NPC searches as the Lookup tab shows them. They live here so that switching tabs
// keeps a search, and so a link from another window or panel can bring a map or NPC up.

import { backend } from "./api";
import { splitMapLabel } from "./format";
import { lookup } from "./items.svelte";
import type { MapQuery, NpcQuery } from "./types";

export const blankMapQuery = (): MapQuery => ({ text: "", kind: null, region: null, area: null, levelMin: null, levelMax: null, sort: null, offset: 0 });
export const blankNpcQuery = (): NpcQuery => ({ text: "", kind: null, region: null, area: null, sort: null, offset: 0 });

export const mapView = $state<{ id: number | null; trail: number[]; query: MapQuery; follow: boolean; followed: number | null }>({
  /** The map open. */
  id: null,
  /** The maps opened on the way here, to go back through. */
  trail: [],
  query: blankMapQuery(),
  /** The page open follows the map the player is on. */
  follow: false,
  /** The map following last opened: any other one open was picked elsewhere, which ends it. */
  followed: null,
});

/** Opens Look up's maps on the map the player is on, following them; `last` shows until it is read. */
export function showHereMap(last: number | null) {
  mapView.query = blankMapQuery();
  mapView.trail = [];
  mapView.id = last;
  mapView.followed = last;
  mapView.follow = true;
  lookup.mode = "maps";
}

/** Sets Look up's maps to the list of those a street or region name finds, lowest monsters first. */
export function showMapsIn(place: string) {
  mapView.query = { ...blankMapQuery(), text: place, sort: "level" };
  mapView.id = null;
  mapView.trail = [];
  mapView.follow = false;
  mapView.followed = null;
  lookup.mode = "maps";
}

export const npcView = $state<{ id: number | null; query: NpcQuery }>({ id: null, query: blankNpcQuery() });

/** Goes up with each link followed, so the overlay can open the tab. */
export const placeLinks = $state({ seen: 0 });

let watching = false;

export function watchPlaces() {
  if (watching) return;
  watching = true;
  backend.onShowPlace((link) => {
    if (link.mode === "maps") {
      mapView.id = link.id;
      mapView.trail = [];
    } else {
      npcView.id = link.id;
    }
    lookup.mode = link.mode;
    placeLinks.seen += 1;
  });
}

/** Brings a map up from a session's `Street : Name` label, or does nothing if no map matches. */
export async function showMapNamed(label: string) {
  const { street, name } = splitMapLabel(label);
  const match = await backend.findMap(name, street, null).catch(() => null);
  if (match) await backend.showPlace("maps", match.card.map.id);
}

/** Brings an NPC up by name, or does nothing if no NPC goes by it. */
export async function showNpcNamed(name: string) {
  const id = await backend.findNpc(name);
  if (id != null) await backend.showPlace("npcs", id);
}
