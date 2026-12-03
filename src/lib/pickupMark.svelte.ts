// "Count from here" on the pickups card: a mark in the session's pickups, say after selling and
// restocking in town, so the card counts only what came after it while the session runs on. It
// changes only what the card shows: the session, its rates and the Training log keep everything.
// Remembered per session (by when it started) in this browser, so a reload keeps it.

import type { LootItem, LootSummary } from "./types";

const KEY = "leafline.pickupMarks";
/** Sessions whose marks are kept; older ones are let go. */
const KEPT = 5;

export interface PickupMark {
  /** The session's start, Unix seconds: whose mark this is. */
  startedAt: number;
  /** When it was set, ms. */
  at: number;
  mesos: number;
  /** Item id to how many had been picked up. */
  items: Record<number, number>;
}

function load(): PickupMark[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export const pickupMarks = $state<{ list: PickupMark[] }>({ list: typeof localStorage === "undefined" ? [] : load() });

function store() {
  try {
    localStorage.setItem(KEY, JSON.stringify(pickupMarks.list));
  } catch {
    // A convenience only.
  }
}

export function markOf(startedAt: number | null | undefined): PickupMark | null {
  return startedAt == null ? null : (pickupMarks.list.find((m) => m.startedAt === startedAt) ?? null);
}

/** Counts the session's pickups from now on. */
export function setMark(startedAt: number, loot: LootSummary) {
  const mark: PickupMark = {
    startedAt,
    at: Date.now(),
    mesos: loot.mesos,
    items: Object.fromEntries(loot.items.map((i) => [i.id, i.count])),
  };
  pickupMarks.list = [mark, ...pickupMarks.list.filter((m) => m.startedAt !== startedAt)].slice(0, KEPT);
  store();
}

/** Back to the whole session. */
export function clearMark(startedAt: number) {
  pickupMarks.list = pickupMarks.list.filter((m) => m.startedAt !== startedAt);
  store();
}

/** What was picked up since the mark: most first, items not picked up since left out. */
export function sinceMark(loot: LootSummary, mark: PickupMark): { mesos: number; items: LootItem[] } {
  const items = loot.items
    .map((i) => ({ ...i, count: i.count - (mark.items[i.id] ?? 0) }))
    .filter((i) => i.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { mesos: Math.max(0, loot.mesos - mark.mesos), items };
}
