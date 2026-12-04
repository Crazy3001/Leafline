// What the calculator pages were last used on, kept in this PC's storage.

import type { MonsterRow } from "./types";

/** What the scroll odds start from: a scroll's own rate, or a piece of gear's slots. */
export interface ScrollPick {
  id: number;
  name: string;
  slots: number | null;
  rate: number | null;
  stat: number | null;
  statLabel: string | null;
}

const KEY = "leafline.tools.picks";

interface Picks {
  scroll: ScrollPick | null;
  monster: Pick<MonsterRow, "id" | "name" | "level"> | null;
}

function load(): Picks {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Picks> | null;
    return { scroll: saved?.scroll ?? null, monster: saved?.monster ?? null };
  } catch {
    return { scroll: null, monster: null };
  }
}

export const picks = $state<Picks>(load());

export function savePicks() {
  try {
    localStorage.setItem(KEY, JSON.stringify(picks));
  } catch {
    // A convenience only.
  }
}
