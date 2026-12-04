// Where Look up is: searching everything (All) or inside one kind, and the words in the box. It
// lives here so leaving the tab keeps your place, a search elsewhere can open a result the same
// way, and the browser's Back can step through what was opened. Also what was opened lately.

import { blankQuery, itemView, lookup } from "./items.svelte";
import { blankMonsterQuery, monsterView } from "./monsters.svelte";
import { blankMapQuery, blankNpcQuery, mapView, npcView } from "./places.svelte";
import { craftingView, skillView } from "./skills.svelte";

export type LookupKind = typeof lookup.mode;
/** The kinds a search result can open a page in. */
export type PageKind = Exclude<LookupKind, "crafting">;

export const lookupPage = $state<{ all: boolean; text: string }>({
  /** Every kind at once: the home page, or results for the words in the box. */
  all: true,
  text: "",
});

/** Shows the kind picked in `lookup.mode`, as it stands: for a link or an item check. */
export function showKind() {
  lookupPage.all = false;
}

/** Searches everything for some words, from a search box elsewhere. */
export function showSearch(words: string) {
  lookupPage.all = true;
  lookupPage.text = words;
}

/** Gives a kind's list these words, and closes any page it had open. */
function setWords(kind: LookupKind, words: string) {
  if (kind === "items") {
    if (itemView.query.text !== words) itemView.query = { ...itemView.query, text: words, offset: 0 };
    itemView.id = null;
  } else if (kind === "monsters") {
    if (monsterView.query.text !== words) monsterView.query = { ...monsterView.query, text: words, offset: 0 };
    monsterView.id = null;
    monsterView.trail = [];
  } else if (kind === "maps") {
    if (mapView.query.text !== words) mapView.query = { ...mapView.query, text: words, offset: 0 };
    mapView.id = null;
    mapView.trail = [];
    mapView.follow = false;
  } else if (kind === "npcs") {
    if (npcView.query.text !== words) npcView.query = { ...npcView.query, text: words, offset: 0 };
    npcView.id = null;
  } else if (kind === "skills") {
    skillView.text = words;
    // Words search every job; without them the list goes back to the character's own.
    if (words) skillView.job = null;
    skillView.id = null;
  } else craftingView.search = words;
}

/** One kind's list, searched for the words in the box. */
export function pickKind(kind: LookupKind, words: string) {
  lookup.mode = kind;
  lookupPage.all = false;
  lookupPage.text = words;
  setWords(kind, words);
}

/** A kind's whole list for these words, with the filters of an earlier search dropped. */
export function listFor(kind: LookupKind, words: string) {
  if (kind === "items") itemView.query = blankQuery();
  else if (kind === "monsters") monsterView.query = blankMonsterQuery();
  else if (kind === "maps") mapView.query = blankMapQuery();
  else if (kind === "npcs") npcView.query = blankNpcQuery();
  else if (kind === "skills") skillView.job = words ? null : undefined;
  pickKind(kind, words);
}

/** One result's page, with the list it was found in beside it. */
export function openResult(kind: PageKind, id: number, words = "") {
  listFor(kind, words);
  if (kind === "items") itemView.id = id;
  else if (kind === "monsters") monsterView.id = id;
  else if (kind === "maps") mapView.id = id;
  else if (kind === "npcs") npcView.id = id;
  else skillView.id = id;
}

/** The page open in the kind showing, if one is. */
export function openId(): number | null {
  if (lookupPage.all) return null;
  switch (lookup.mode) {
    case "items":
      return itemView.id;
    case "monsters":
      return monsterView.id;
    case "maps":
      return mapView.id;
    case "npcs":
      return npcView.id;
    case "skills":
      return skillView.id;
    default:
      return null;
  }
}

export interface LookupSnapshot {
  all: boolean;
  mode: LookupKind;
  id: number | null;
  text: string;
}

function words(): string {
  if (lookupPage.all) return lookupPage.text;
  switch (lookup.mode) {
    case "items":
      return itemView.query.text;
    case "monsters":
      return monsterView.query.text;
    case "maps":
      return mapView.query.text;
    case "npcs":
      return npcView.query.text;
    case "skills":
      return skillView.text;
    default:
      return craftingView.search;
  }
}

export function snapshot(): LookupSnapshot {
  return { all: lookupPage.all, mode: lookup.mode, id: openId(), text: words() };
}

/** Puts Look up back as a snapshot had it. */
export function restore(was: LookupSnapshot) {
  if (was.all) {
    showSearch(was.text);
    return;
  }
  pickKind(was.mode, was.text);
  if (was.id == null) return;
  if (was.mode === "items") itemView.id = was.id;
  else if (was.mode === "monsters") monsterView.id = was.id;
  else if (was.mode === "maps") mapView.id = was.id;
  else if (was.mode === "npcs") npcView.id = was.id;
  else if (was.mode === "skills") skillView.id = was.id;
}

export interface Recent {
  kind: PageKind;
  id: number;
  name: string;
}

const RECENT_KEY = "leafline.lookup.recent";
const RECENT_MOST = 12;

function stored(): Recent[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list) ? (list as Recent[]).filter((r) => r && typeof r.name === "string").slice(0, RECENT_MOST) : [];
  } catch {
    return [];
  }
}

export const recent = $state<{ list: Recent[] }>({ list: stored() });

export function remember(page: Recent) {
  recent.list = [page, ...recent.list.filter((r) => r.kind !== page.kind || r.id !== page.id)].slice(0, RECENT_MOST);
  save();
}

export function forgetRecent() {
  recent.list = [];
  save();
}

function save() {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.list));
  } catch {
    // A convenience only.
  }
}
