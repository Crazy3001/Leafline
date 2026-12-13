// Which of the desk view's views is open, and the other things about it kept for next time.

import type { ToolPage } from "./shell/tabs";
import type { Panel } from "./types";

/**
 * What the desk view shows: one view at a time, picked in its sidebar. The overlay's five tabs
 * (laid out for a wide window), Look up, the build planner, a tool's page, or the player's own
 * boards of cards ("layout", see board.ts).
 */
export type DeskView = "now" | "quests" | "map" | "train" | "me" | "inventory" | "lookup" | "tools" | "planner" | "layout" | ToolPage;

const VIEW_KEY = "leafline.desk.view";
const TRAIN_KEY = "leafline.desk.train";

/** The desk view's Train page: the session's details, where to train, or the training log. */
export type DeskTrain = "session" | "where" | "log";

export function loadTrain(): DeskTrain {
  try {
    const saved = localStorage.getItem(TRAIN_KEY);
    return saved === "where" || saved === "log" ? saved : "session";
  } catch {
    return "session";
  }
}

export function saveTrain(page: DeskTrain) {
  try {
    localStorage.setItem(TRAIN_KEY, page);
  } catch {
    // A convenience only.
  }
}
const FOLD_KEY = "leafline.desk.folded";

/** Tool pages the desk view shows as views of their own. */
export const DESK_TOOL_PAGES: ToolPage[] = ["crafting", "drops", "timers", "sell", "tracked", "potions", "route", "share", "scrolls", "fight", "levelling"];

export function loadView(): DeskView {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    if (saved === "sell" || saved === "inventory") return "inventory";
    // The player's map opens in Look up now; a desk left on the old Map view opens on Now.
    if (saved === "map") return "now";
    const views: string[] = ["now", "quests", "train", "me", "lookup", "tools", "planner", "layout", ...DESK_TOOL_PAGES];
    return saved && views.includes(saved) ? (saved as DeskView) : "now";
  } catch {
    return "now";
  }
}

export function saveView(view: DeskView) {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // A convenience only.
  }
}

export function loadFolded(): boolean {
  try {
    return localStorage.getItem(FOLD_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveFolded(folded: boolean) {
  try {
    localStorage.setItem(FOLD_KEY, folded ? "1" : "0");
  } catch {
    // A convenience only.
  }
}

/** The view a link to one of the overlay's panels opens. */
export function viewOfPanel(panel: Panel): DeskView {
  switch (panel) {
    case "character":
      return "me";
    case "item":
      return "lookup";
    default:
      return panel;
  }
}

export const ZOOMS = [1, 1.25, 1.5];

// The same key the old tabs were saved under: what else is there stays, for board.ts to read.
const KEY = "leafline.desk";

function saved(): Record<string, unknown> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

/** How large the page is drawn, for reading from further away than the overlay. */
export function loadZoom(): number {
  const zoom = saved().zoom as number;
  return ZOOMS.includes(zoom) ? zoom : 1;
}

export function saveZoom(zoom: number) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...saved(), zoom }));
  } catch {
    // A convenience only.
  }
}
