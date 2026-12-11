// How far the website's Get started checklist is, kept in this browser: the steps that have ticked
// (a tick stays, whatever the game does later), those skipped, and whether it was put away.
//
// The game settings, sharing and where data lives belong to the PC, so they tick once. Opening
// the game windows and picking a build belong to a character: when the status bar shows a name
// this browser hasn't seen, and the first list is behind the player, Now offers to go through
// those two again for the new character. One run at a time, the newest character's.

import { charactersOf } from "./characters.svelte";
import { history, watchHistory } from "./history.svelte";
import { live } from "./readings.svelte";

export type StepId = "game" | "share" | "windows" | "build" | "data";

export const STEPS: StepId[] = ["game", "share", "windows", "build", "data"];

/** The steps a new character goes through again. */
export const CHARACTER_STEPS: StepId[] = ["windows", "build"];

/** A new character's own run of the character steps. */
export interface CharacterRun {
  name: string;
  /** Offered and waiting for an answer, or going through. */
  phase: "offer" | "running";
  /** When the name was first seen, unix seconds: reads from then on tick its windows. */
  since: number;
  done: StepId[];
  skipped: StepId[];
}

interface Saved {
  dismissed: boolean;
  done: StepId[];
  skipped: StepId[];
  /** Every character this browser has seen on the status bar, lower case; null before it was first filled. */
  seen: string[] | null;
  run: CharacterRun | null;
}

const KEY = "leafline.getStarted.v1";

const empty = (): Saved => ({ dismissed: false, done: [], skipped: [], seen: null, run: null });
const keyOf = (name: string) => name.trim().toLowerCase();
const known = (list: unknown, steps = STEPS) => (Array.isArray(list) ? steps.filter((id) => list.includes(id)) : []);

function readRun(raw: unknown): CharacterRun | null {
  const r = raw as Partial<CharacterRun> | null;
  if (!r || typeof r.name !== "string" || !r.name.trim()) return null;
  return {
    name: r.name,
    phase: r.phase === "running" ? "running" : "offer",
    since: typeof r.since === "number" ? r.since : Date.now() / 1000,
    done: known(r.done, CHARACTER_STEPS),
    skipped: known(r.skipped, CHARACTER_STEPS),
  };
}

function stored(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    return {
      dismissed: saved?.dismissed === true,
      done: known(saved?.done),
      skipped: known(saved?.skipped),
      seen: Array.isArray(saved?.seen) ? saved.seen.filter((n): n is string => typeof n === "string") : null,
      run: readRun(saved?.run),
    };
  } catch {
    return empty();
  }
}

export const started = $state<Saved>(typeof localStorage === "undefined" ? empty() : stored());

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(started));
  } catch {
    // For this visit only, then.
  }
}

if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) Object.assign(started, stored());
  });

export function tick(id: StepId) {
  if (started.done.includes(id)) return;
  started.done = [...started.done, id];
  started.skipped = started.skipped.filter((s) => s !== id);
  save();
}

export function skip(id: StepId, skipped = true) {
  started.skipped = skipped ? [...started.skipped.filter((s) => s !== id), id] : started.skipped.filter((s) => s !== id);
  save();
}

export function dismiss(dismissed = true) {
  started.dismissed = dismissed;
  save();
}

/** The first list is behind the player: every step done or skipped, or the list put away. */
const firstListBehind = () => started.dismissed || STEPS.every((id) => started.done.includes(id) || started.skipped.includes(id));

/** The new character's run, when it is for `name` (the character looked at). */
export function runFor(name: string | null): CharacterRun | null {
  const run = started.run;
  return run && name && keyOf(run.name) === keyOf(name) ? run : null;
}

/** Starts going through the character steps for `name`: the new character's offer taken, or by hand from Settings. */
export function goThrough(name: string) {
  const run = runFor(name);
  started.run = run
    ? { ...run, phase: "running" }
    : { name, phase: "running", since: Date.now() / 1000, done: [], skipped: [] };
  save();
}

/** Lets the run go: "No thanks", or put away once done. */
export function endRun() {
  started.run = null;
  save();
}

export function tickFor(id: StepId) {
  const run = started.run;
  if (!run || run.done.includes(id)) return;
  started.run = { ...run, done: [...run.done, id], skipped: run.skipped.filter((s) => s !== id) };
  save();
}

export function skipFor(id: StepId, skipped = true) {
  const run = started.run;
  if (!run) return;
  started.run = { ...run, skipped: skipped ? [...run.skipped.filter((s) => s !== id), id] : run.skipped.filter((s) => s !== id) };
  save();
}

let watching = false;

/**
 * Notes each name the status bar shows, and offers the character steps to one this browser hasn't
 * seen. The first time it runs, every character with a saved session counts as seen, so nobody
 * already playing is offered a list for characters they have had all along. Safe to call often.
 */
export function watchNewCharacters() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  watchHistory();
  $effect.root(() => {
    $effect(() => {
      const sessions = history.value?.sessions;
      // The status bar's name: a pick in the character picker doesn't make anyone new.
      const name = live.session?.name ?? live.analysis?.hud?.name ?? null;
      if (!sessions) return;
      if (started.seen == null) {
        started.seen = charactersOf(sessions).map(keyOf);
        save();
      }
      if (!name || started.seen.includes(keyOf(name))) return;
      started.seen = [...started.seen, keyOf(name)];
      // While the first list is still going, it covers the new character too.
      if (firstListBehind()) started.run = { name, phase: "offer", since: Date.now() / 1000, done: [], skipped: [] };
      save();
    });
  });
}
