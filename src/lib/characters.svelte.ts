// Which character the player is on, for everything that is kept per character: training
// estimates, best maps, potions, goals. It follows the name the HUD shows. With none on screen
// (the game is closed) it is the character played last, and the player can pick another to look
// at; that pick stands until the HUD shows a different name. Or look at all of them at once:
// the views that blend (the log, records, best maps, where to train) then use every session, while
// a goal or a set of potions still belongs to one character, the one on screen or played last.

import { history } from "./history.svelte";
import { live } from "./readings.svelte";
import type { SavedSession } from "./types";

const same = (a: string | null | undefined, b: string | null | undefined) =>
  a != null && b != null && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Every character with a saved session, the one played last first. */
export function charactersOf(sessions: readonly SavedSession[]): string[] {
  const out: string[] = [];
  for (const s of sessions) if (s.character && !out.some((c) => same(c, s.character))) out.push(s.character);
  return out;
}

/**
 * The sessions that belong to a character. With one character, or none picked, every session
 * counts, those that never read a name included. With two or more, a session counts for the
 * character it names, and one with no name for nobody: there is no telling whose it was.
 */
export function sessionsOf<T extends { character: string | null }>(
  sessions: readonly T[],
  character: string | null,
  known: readonly string[],
): T[] {
  if (!character || known.length < 2) return [...sessions];
  return sessions.filter((s) => same(s.character, character));
}

/** A pick made by hand, and the name the HUD showed then. The HUD showing another name wins. */
const picked = $state<{ name: string | null; liveWas: string | null; all: boolean }>({
  name: null,
  liveWas: null,
  all: false,
});

// The session has no name until it starts (its first EXP), but the HUD's is steady from the first
// frame; without it the character swung between the screen's and the records' first every read.
const liveName = () => live.session?.name ?? live.analysis?.hud?.name ?? null;

/** Counts picks made by hand, so a change of character can tell a pick from the HUD's switch. */
const hand = $state({ seq: 0 });

/** The HUD still shows what it showed at the pick: the same name, or still none (the game closed,
 *  or not shared yet). Once it reads a name the pick wasn't made under, the HUD's character wins. */
const stillAsPicked = () => {
  const now = liveName();
  return picked.liveWas == null ? now == null : same(picked.liveWas, now);
};

/** Every character the records know (a session, a HUD read, mesos or a bag look), seen last first. */
const recorded = $state<{ names: string[] }>({ names: [] });

/** Sets the characters the records know; profile.svelte.ts loads them. */
export function setRecordedCharacters(names: string[]) {
  recorded.names = names;
}

export const characters = {
  /** The name the HUD shows now, or null with none on screen. */
  get onScreen(): string | null {
    return liveName();
  },
  /** Everyone the records know, plus the one on screen now. */
  get known(): string[] {
    const saved = charactersOf(history.value?.sessions ?? []);
    for (const name of recorded.names) if (!saved.some((c) => same(c, name))) saved.push(name);
    const now = liveName();
    return now && !saved.some((c) => same(c, now)) ? [now, ...saved] : saved;
  },
  /** The one character a goal or a set of potions belongs to, or null before any is known. */
  get active(): string | null {
    const now = liveName();
    if (picked.name && !picked.all && stillAsPicked()) return picked.name;
    return now ?? this.known[0] ?? null;
  },
  /** Looking at every character at once. Ends when the HUD shows a different name. */
  get all(): boolean {
    return picked.all && stillAsPicked();
  },
  /** The character the blended views are narrowed to: null for all of them. */
  get viewing(): string | null {
    return this.all ? null : this.active;
  },
  /** Looks at another character; null goes back to following the HUD. */
  choose(name: string | null) {
    hand.seq += 1;
    picked.all = false;
    if (name == null || same(name, liveName())) {
      picked.name = null;
      picked.liveWas = null;
      return;
    }
    picked.name = name;
    picked.liveWas = liveName();
  },
  /** Looks at every character's sessions together. */
  chooseAll() {
    hand.seq += 1;
    picked.name = null;
    picked.all = true;
    picked.liveWas = liveName();
  },
  /** Whether a session read for this name (or none) is the active character's. */
  isActive(name: string | null): boolean {
    return name == null || this.viewing == null || same(name, this.viewing);
  },
  /** The sessions of the active character. */
  sessions<T extends { character: string | null }>(sessions: readonly T[]): T[] {
    return sessionsOf(sessions, this.viewing, this.known);
  },
};

/**
 * The character the HUD switched to by itself (a log-in on another character, or the game read
 * while another was picked), for a few seconds after, so the character switch can say so.
 */
export const switched = $state<{ name: string | null }>({ name: null });

let watchingSwitches = false;

/** Notes the HUD's switches in `switched`. Safe to call often. */
export function watchSwitches() {
  if (watchingSwitches) return;
  watchingSwitches = true;
  let before: string | null = null;
  /** Since when `before` was shown: a name shown for a blink, while the records load, doesn't count. */
  let since = 0;
  let handSeen = 0;
  let clear: ReturnType<typeof setTimeout> | undefined;
  $effect.root(() => {
    $effect(() => {
      const now = characters.active;
      const byHand = hand.seq !== handSeen;
      handSeen = hand.seq;
      // Only a change to the name on screen counts: records loading change who comes first too.
      const changed = before != null && now != null && !same(before, now);
      if (!byHand && changed && Date.now() - since > 1500 && same(now, liveName())) {
        switched.name = now;
        clearTimeout(clear);
        clear = setTimeout(() => (switched.name = null), 8000);
      } else if (byHand) switched.name = null;
      if (!same(before, now)) since = Date.now();
      before = now;
    });
  });
}
