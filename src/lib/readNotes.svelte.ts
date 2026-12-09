// Which of the game's windows were just read, and when, per character, kept in this browser, and
// the one quiet note saying so. The platform backends write here (platform/live.ts, dev/mock.ts),
// so this imports nothing of the app: anything reaching $lib/api from here would be a loop that
// never finishes loading. gameReads.svelte.ts is what the pages ask.

import type { BagTab } from "./types";

/** Read when the player opens one of the game's windows. */
export type WindowPart = "stat" | "skills" | "equip" | `bag:${BagTab}` | "quests" | "look";

/** Where each of the game's windows that shows stands while the game is read: being read, read,
 *  or couldn't be. `stats` is the Character Stat and Skill windows, `item` a tooltip hovered. */
export type ViewState = "reading" | "done" | "stuck";
export type ViewedWindow = "quests" | "equip" | "stats" | "look" | "item" | `bag:${BagTab}`;
export type WindowViews = Partial<Record<ViewedWindow, ViewState>>;
export const openWindows = $state<{ views: WindowViews }>({ views: {} });

/** Where the window holding `part` stands, if it shows. */
export const viewOf = (part: string): ViewState | undefined =>
  openWindows.views[(part === "stat" || part === "skills" ? "stats" : part) as ViewedWindow];

const BAG_NAMES: Record<BagTab, string> = { equip: "Equip", use: "Use", setup: "Set-up", etc: "Etc", cash: "Cash", deco: "Deco" };

const NAMES: Record<Exclude<WindowPart, `bag:${BagTab}`>, string> = {
  stat: "Character Stat window",
  skills: "Skill window",
  equip: "Equipment window",
  quests: "Quest window",
  look: "Character Info window",
};

export const bagName = (tab: BagTab) => BAG_NAMES[tab];

export function windowName(part: WindowPart): string {
  return part.startsWith("bag:") ? `${bagName(part.slice(4) as BagTab)} inventory tab` : NAMES[part as keyof typeof NAMES];
}

type Times = Record<string, Partial<Record<WindowPart, number>>>;

const KEY = "leafline.reads.v1";

function stored(): Times {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return saved && typeof saved === "object" ? (saved as Times) : {};
  } catch {
    return {};
  }
}

const reads = $state<{ times: Times }>({ times: typeof localStorage === "undefined" ? {} : stored() });

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(reads.times));
  } catch {
    // For this visit only, then.
  }
}

// Another tab of the site is reading: its notes show here too.
if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) reads.times = stored();
  });

const keyOf = (character: string | null | undefined) => character?.trim().toLowerCase() ?? "";

/** The one quiet "Read your …" note: a newer one takes its place, so they never stack. */
export const readToast = $state<{ text: string | null; id: number }>({ text: null, id: 0 });

/** A window that stays open is read again and again; it is said once in this long. */
const SAY_AGAIN_MS = 60_000;
const TOAST_MS = 3500;
const said = new Map<string, number>();
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** Notes that these windows were just read for `character` (kept for anyone, if unnamed). */
export function noteReads(parts: WindowPart[], character?: string | null) {
  if (!parts.length) return;
  const who = keyOf(character);
  const at = Date.now() / 1000;
  const entry = { ...reads.times[who] };
  for (const part of parts) entry[part] = at;
  reads.times = { ...reads.times, [who]: entry };
  save();

  const fresh = parts.filter((part) => Date.now() - (said.get(`${who}:${part}`) ?? 0) >= SAY_AGAIN_MS);
  for (const part of parts) said.set(`${who}:${part}`, Date.now());
  if (!fresh.length) return;
  readToast.text = `Read your ${fresh.map(windowName).join(" and ")}`;
  readToast.id += 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (readToast.text = null), TOAST_MS);
}

/** Lets go of a removed character's notes. */
export function forgetReads(character: string) {
  const { [keyOf(character)]: _, ...rest } = reads.times;
  reads.times = rest;
  save();
}

/** When a window was noted as read, unix seconds, or null. `character` null: anyone's. */
export function notedAt(part: WindowPart, character: string | null): number | null {
  const entries = character === null ? Object.values(reads.times) : [reads.times[keyOf(character)], reads.times[""]];
  const times = entries.map((e) => e?.[part]).filter((t): t is number => t != null);
  return times.length ? Math.max(...times) : null;
}
