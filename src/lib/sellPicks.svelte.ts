// What the player chose in Sell or keep: slots ticked into (or out of) the sell total, and items
// locked so they are never in it. Kept in this browser.

const KEY = "leafline.sellChoices";

interface Choices {
  /** Ticks that differ from the advice, by character and tab, then by place and item. */
  ticks: Record<string, Record<string, boolean>>;
  /** Names of locked items, by character. */
  locks: Record<string, string[]>;
}

function stored(): Choices {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return { ticks: saved?.ticks ?? {}, locks: saved?.locks ?? {} };
  } catch {
    return { ticks: {}, locks: {} };
  }
}

const choices = $state<Choices>(stored());

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(choices));
  } catch {
    // With the storage full, the choices last until the page is closed.
  }
}

const who = (character: string | null | undefined) => character?.trim().toLowerCase() ?? "";

export const isLocked = (character: string | null | undefined, item: string) => choices.locks[who(character)]?.includes(item.toLowerCase()) ?? false;

export function toggleLock(character: string | null | undefined, item: string) {
  const name = item.toLowerCase();
  const had = choices.locks[who(character)] ?? [];
  choices.locks[who(character)] = had.includes(name) ? had.filter((n) => n !== name) : [...had, name];
  save();
}

/** The player's tick for a place, or undefined where they haven't chosen. */
export const tickOf = (character: string | null | undefined, tab: string, place: string): boolean | undefined =>
  choices.ticks[`${who(character)}:${tab}`]?.[place];

/** `advised`: whether the advice ticks it, in which case a matching tick needs no keeping. */
export function setTick(character: string | null | undefined, tab: string, place: string, ticked: boolean, advised: boolean) {
  const of = (choices.ticks[`${who(character)}:${tab}`] ??= {});
  if (ticked === advised) delete of[place];
  else of[place] = ticked;
  save();
}
