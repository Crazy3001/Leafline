// "Go here": the one place the player is heading for, shared by the overlay, the compact HUD and
// pinned panels through the backend, with the places headed for lately. Any window can set or
// cancel it; the overlay follows the way there (see wayfinder.svelte.ts). The place belongs to the
// character on screen: logging in on another swaps in that one's place (or none), and coming back
// brings the first one's back. Kept in this browser (or the program's own web storage).

import { backend } from "./api";
import { characters, charactersOf } from "./characters.svelte";
import { history } from "./history.svelte";
import type { Destination, MapRef, NavState } from "./types";

export const nav = $state<NavState>({ destination: null, recent: [] });

let watching = false;

export function watchDestination() {
  if (watching) return;
  watching = true;
  backend.destination().then((n) => {
    Object.assign(nav, n);
    followCharacter();
  });
  backend.onDestination((n) => Object.assign(nav, n));
}

const PLACES_KEY = "leafline.nav.byCharacter";
const LAST_KEY = "leafline.nav.character";
const key = (name: string) => name.trim().toLowerCase();

function recall<T>(storeKey: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(storeKey);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function keep(storeKey: string, value: unknown) {
  try {
    localStorage.setItem(storeKey, JSON.stringify(value));
  } catch {
    // A convenience only.
  }
}

/** Keeps each character's place, and swaps it in when the HUD shows another name. */
function followCharacter() {
  $effect.root(() => {
    $effect(() => {
      const now = characters.onScreen;
      const place = nav.destination;
      if (!now) return;
      let last = recall<string | null>(LAST_KEY, null);
      // Before places were kept per character, the place set was the character played last's.
      if (last == null) {
        if (!history.value) return;
        last = charactersOf(history.value.sessions)[0] ?? now;
      }
      const places = recall<Record<string, Destination | null>>(PLACES_KEY, {});
      if (key(last) === key(now)) {
        if (!samePlace(places[key(now)] ?? null, place) && (place || places[key(now)])) {
          places[key(now)] = place ? $state.snapshot(place) : null;
          keep(PLACES_KEY, places);
        }
        if (recall<string | null>(LAST_KEY, null) == null) keep(LAST_KEY, now);
        return;
      }
      // Another character: the last one keeps the place set, and this one's own comes back.
      places[key(last)] = place ? $state.snapshot(place) : null;
      keep(PLACES_KEY, places);
      keep(LAST_KEY, now);
      const theirs = places[key(now)] ?? null;
      if (!samePlace(theirs, place) && (theirs || place)) backend.setDestination(theirs).then((n) => Object.assign(nav, n));
    });
  });
}

/** A map to head for. */
export function mapPlace(map: MapRef): Destination {
  return { kind: "map", name: map.name, maps: [map] };
}

/** An NPC to head for, on any of the maps they stand on; null when the data puts them nowhere. */
export function npcPlace(name: string, maps: MapRef[]): Destination | null {
  const known = maps.filter((m) => m.known);
  return known.length ? { kind: "npc", name, maps: known } : null;
}

/** Whether two places are the same, whatever order their maps came in. */
export function samePlace(a: Destination | null, b: Destination | null): boolean {
  if (!a || !b) return false;
  const ids = (d: Destination) => d.maps.map((m) => m.id).sort((x, y) => x - y).join();
  return a.kind === b.kind && a.name.toLowerCase() === b.name.toLowerCase() && ids(a) === ids(b);
}

export function isHeadingFor(place: Destination | null): boolean {
  return samePlace(nav.destination, place);
}

export async function goTo(place: Destination) {
  Object.assign(nav, await backend.setDestination(place));
}

export async function cancelTrip() {
  Object.assign(nav, await backend.setDestination(null));
}

export async function forgetPlace(place: Destination) {
  Object.assign(nav, await backend.forgetDestination(place));
}

/** Sets a place, or cancels it when it is already the one set. */
export function toggleGo(place: Destination) {
  return isHeadingFor(place) ? cancelTrip() : goTo(place);
}
