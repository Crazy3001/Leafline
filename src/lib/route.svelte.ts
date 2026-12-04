// The route planner's start, destination and last few routes, kept in this PC's storage so the
// page comes back as it was left.

import type { MapRef } from "./types";

export interface PlannedRoute {
  from: MapRef;
  to: MapRef;
}

const KEY = "leafline.route";
const KEPT = 5;

interface Saved {
  /** A start the player picked; null starts from the map they're on. */
  from: MapRef | null;
  to: MapRef | null;
  recent: PlannedRoute[];
}

function load(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Saved> | null;
    return { from: saved?.from ?? null, to: saved?.to ?? null, recent: saved?.recent ?? [] };
  } catch {
    return { from: null, to: null, recent: [] };
  }
}

export const routePlan = $state<Saved>(load());

export function saveRoutePlan() {
  try {
    localStorage.setItem(KEY, JSON.stringify(routePlan));
  } catch {
    // A convenience only.
  }
}

/** Puts a planned route at the top of the recent ones. */
export function rememberRoute(from: MapRef, to: MapRef) {
  if (from.id === to.id) return;
  const rest = routePlan.recent.filter((r) => r.from.id !== from.id || r.to.id !== to.id);
  routePlan.recent = [{ from: { ...from }, to: { ...to } }, ...rest].slice(0, KEPT);
  saveRoutePlan();
}
