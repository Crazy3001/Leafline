// When each part of the game was last read, for the website's reading marks and the Get started
// checklist. The status bar, minimap and the like are read all the time, so what Leafline sees
// (sight.svelte.ts) already says when; the game's windows are noted as the live reading hands them
// over (readNotes.svelte.ts).

import { characters } from "./characters.svelte";
import { bagName, notedAt, windowName, type WindowPart } from "./readNotes.svelte";
import { live } from "./readings.svelte";
import { sight } from "./sight.svelte";
import type { BagTab, Reader } from "./types";

export type { WindowPart };
/** Read all the time while they're in view. */
export type HudPart = "hud" | "map" | "mesos" | "questHelper";
export type Part = HudPart | WindowPart;

const HUD: Record<HudPart, { name: string; hint: string; readers: Reader[] }> = {
  hud: { name: "status bar", hint: "Keep the status bar in view", readers: ["level", "exp"] },
  map: { name: "minimap", hint: "Open your minimap in game", readers: ["map"] },
  mesos: { name: "mesos", hint: "Open your Item Inventory in game", readers: ["mesos"] },
  questHelper: { name: "Quest Helper", hint: "Track a quest so the Quest Helper shows", readers: ["questHelper"] },
};

export const isHudPart = (part: Part): part is HudPart => part in HUD;

export const partName = (part: Part): string => (isHudPart(part) ? HUD[part].name : windowName(part));

/** What the player does so a part is read. Said where it never has been. */
export function partHint(part: Part): string {
  if (isHudPart(part)) return HUD[part].hint;
  if (part.startsWith("bag:")) return `Open the ${bagName(part.slice(4) as BagTab)} tab of your inventory in game`;
  return `Open your ${windowName(part)} in game`;
}

/** When `part` was last read of the character looked at, unix seconds, or null if never. */
export function lastRead(part: Part): number | null {
  if (!isHudPart(part)) return notedAt(part, characters.active);
  const times = (sight.value?.seen ?? []).filter((s) => HUD[part].readers.includes(s.reader)).map((s) => s.at);
  return times.length ? Math.max(...times) : null;
}

/** Something on screen all the time counts as being read this soon after its last reading. */
const HUD_NOW = 10;
/** A window counts as just read this long. */
const JUST = 8;

export type ReadState = "now" | "just" | "before" | "never";

/** Where a part stands, given when it was last read (a note, or a record's date). */
export function readState(part: Part, at: number | null): ReadState {
  if (at == null) return "never";
  const age = sight.now - at;
  if (isHudPart(part)) return live.liveStatus.state === "reading" && age < HUD_NOW ? "now" : "before";
  return age < JUST ? "just" : "before";
}
