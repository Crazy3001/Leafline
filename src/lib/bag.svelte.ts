// Sell or keep: the last bag check, and what says to keep each item. The backend names the items
// by their pictures and says what the data and the build want kept; here the player's own
// tracked items and the quests they are doing are added.

import { backend } from "./api";
import { SAME_SCROLL, carryReads, copyFits, positionKey } from "./bagViews";
import { characters } from "./characters.svelte";
import { live } from "./readings.svelte";
import { questLog } from "./questlog.svelte";
import { followedQuests } from "./quests.svelte";
import { isTracked } from "./tracked.svelte";
import type { BagCheck, BagItem, BagSlotRead, BagTab, SlotCopy } from "./types";

export const bag = $state<{
  /** The check made this run. */
  check: BagCheck | null;
  seq: number;
  /** The last check of each tab kept for the character looked at, from earlier runs, newest first. */
  known: BagCheck[];
  /** Successful snapshots collected by the web Desk, one per character, tab and scroll position, the newest first. */
  recent: BagCheck[];
  /** The kept tab picked to look at; the newest with none picked. */
  knownTab: BagTab | null;
  /** The player closed the kept one. */
  knownClosed: boolean;
  /** The slot whose hovered copy arrived last, and where it is. */
  lastCopy: CopyPlace | null;
}>({ check: null, seq: 0, known: [], recent: [], knownTab: null, knownClosed: false, lastCopy: null });

/** Where a hovered copy was read: the character's tab, how far it was scrolled, and the slot. */
export type CopyPlace = Pick<BagSlotRead, "tab" | "scroll" | "character" | "slot">;

/**
 * Whether `view` shows the place a hovered copy was read at: the same tab of the same character,
 * scrolled as far (thumb offsets this close are one position, as the reader takes them).
 */
export function atPlace(view: BagCheck, place: Omit<CopyPlace, "slot">): boolean {
  return (
    view.tab === place.tab &&
    (place.character == null || characterKey(view.character) === characterKey(place.character)) &&
    Math.abs((view.scroll ?? 0) - (place.scroll ?? 0)) <= SAME_SCROLL
  );
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  a != null && b != null && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The check to show: this run's, unless it is another character's than the one looked at; else the
 * one kept for them, which says when it was read.
 */
export function shownBag(): { check: BagCheck; kept: boolean } | null {
  const active = characters.active;
  const mine = bag.check && (bag.check.busy || !bag.check.character || !active || same(bag.check.character, active));
  if (bag.check && mine) return { check: bag.check, kept: false };
  const kept = keptBag();
  if (kept && !bag.knownClosed) return { check: kept, kept: true };
  return null;
}

const characterKey = (name: string | null) => name?.trim().toLowerCase() ?? "";

/** Successful snapshots for the selected character, with the newer check first. */
export function inventoryChecks(): BagCheck[] {
  const checks = [...bag.recent, ...bag.known]
    .filter((check) => check.tab && !check.busy && !check.problem)
    .sort((a, b) => (b.readId ?? b.at * 1000) - (a.readId ?? a.at * 1000));
  const who = characterKey(characters.active ?? checks[0]?.character ?? null);
  const positions = new Set<string>();
  return checks.filter((check) => {
    const position = positionKey(check);
    if (characterKey(check.character) !== who || positions.has(position)) return false;
    positions.add(position);
    return true;
  });
}

/** The kept check of the tab picked, else the newest kept. */
export function keptBag(): BagCheck | null {
  return bag.known.find((c) => c.tab === bag.knownTab) ?? bag.known[0] ?? null;
}

let asked = 0;

function loadKnown(name: string | null) {
  const ask = ++asked;
  backend
    .knownBags(name)
    .then((checks) => {
      if (ask === asked) bag.known = checks;
    })
    .catch(() => {
      if (ask === asked) bag.known = [];
    });
}

let watching = false;

export function watchBag(keepRecent = false) {
  if (watching) return;
  watching = true;
  if (keepRecent) bag.recent = storedViews();
  $effect.root(() => {
    $effect(() => {
      const name = characters.active;
      bag.knownClosed = false;
      bag.knownTab = null;
      if (keepRecent) bag.known = [];
      loadKnown(name);
    });
  });
  void backend.onKnownCharacter(() => loadKnown(characters.active));
  if (keepRecent) void import("./platform/bus").then(({ listen }) => listen<BagSlotRead>("inventory-slot", ({ payload }) => keepSlotRead(payload)));
  backend
    .lastBag()
    .then((check) => {
      if (check && !bag.check) {
        bag.check = check;
        if (keepRecent) rememberCheck(check);
      }
    })
    .catch(() => {});
  backend.onBag((check) => {
    bag.check = check;
    if (keepRecent) rememberCheck(check);
    // A finished check brings the Item tab up; one in progress doesn't.
    if (!check.busy) bag.seq += 1;
  });
}

// The website's inventory views, kept in this browser so a reload keeps them, with the stats read
// from hovered items. Read from the player's screen: they stay on this PC.
const VIEWS_KEY = "leafline.bagViews";
/** Views kept of one character's tab, and in all. */
const VIEWS_PER_TAB = 8;
const VIEWS_KEPT = 48;

function storedViews(): BagCheck[] {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEWS_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((view) => view?.tab && Array.isArray(view.items) && Array.isArray(view.unknown)) : [];
  } catch {
    return [];
  }
}

function storeViews() {
  // With the storage full, the oldest views go first.
  for (let kept = bag.recent.length; ; kept = Math.floor(kept / 2)) {
    try {
      localStorage.setItem(VIEWS_KEY, JSON.stringify(bag.recent.slice(0, kept)));
      return;
    } catch {
      if (kept === 0) return;
    }
  }
}

const sameTabOf = (a: BagCheck, b: BagCheck) => a.tab === b.tab && characterKey(a.character) === characterKey(b.character);

function rememberCheck(check: BagCheck) {
  if (!check.tab || check.busy || check.problem) return;
  const before = bag.recent.find((view) => sameTabOf(view, check) && Math.abs((view.scroll ?? 0) - (check.scroll ?? 0)) <= SAME_SCROLL);
  const next: BagCheck = { ...check, reads: before ? carryReads(before, check) : check.reads };
  // Copies hovered here a moment ago, whichever read they were placed by; the oldest first, so the newest stands.
  const now = Math.floor(Date.now() / 1000);
  for (const read of waiting.filter((read) => (read.readId != null && read.readId === next.readId) || (now - read.at <= WAIT_SECONDS && atPlace(next, read)))) putCopy(next, read);
  // A tab read empty from its top has nothing further down either.
  const empty = !next.items.length && !next.unknown.length && !next.scroll;
  let ofTab = 0;
  bag.recent = [next, ...bag.recent.filter((view) => view !== before)]
    .filter((view) => !sameTabOf(view, next) || (view === next || !empty) && ++ofTab <= VIEWS_PER_TAB)
    .slice(0, VIEWS_KEPT);
  storeViews();
}

/** Drops views of a tab that are out of date. */
export function forgetViews(views: BagCheck[]) {
  const gone = new Set(views.map((view) => view.readId));
  bag.recent = bag.recent.filter((view) => !gone.has(view.readId));
  bag.known = bag.known.filter((view) => !gone.has(view.readId));
  storeViews();
}

/** Hovered copies lately, for the checks of their place still under way. */
const waiting: (BagSlotRead & { at: number })[] = [];
const WAITING = 32;
/** A check of a place takes the copies hovered there this many seconds before it arrived. */
const WAIT_SECONDS = 30;

/**
 * Puts a hovered copy on its slot of `view`. The tooltip outranks the picture: a copy that isn't
 * the item the picture was matched to still goes on, when the data knows what it is.
 */
function putCopy(view: BagCheck, read: BagSlotRead & { at: number }): boolean {
  const item = view.items.find((found) => found.slot === read.slot);
  if (item ? !copyFits(item, read) && !read.facts : !view.unknown.includes(read.slot)) return false;
  view.reads = {
    ...view.reads,
    [read.slot]: { item: read.item, at: read.at, ...(read.id != null ? { id: read.id } : {}), ...(read.facts ? { facts: read.facts } : {}) },
  };
  return true;
}

function keepSlotRead(payload: BagSlotRead) {
  const read = { ...payload, at: Math.floor(Date.now() / 1000) };
  waiting.push(read);
  if (waiting.length > WAITING) waiting.shift();
  // The view it was placed by, else the newest of its place (the views are kept newest first).
  const view = (read.readId != null && bag.recent.find((view) => view.readId === read.readId)) || bag.recent.find((view) => atPlace(view, read));
  const put = !!view && putCopy(view, read);
  if (put) storeViews();
  // For finding a hover that never gets its mark: localStorage "leafline.debugHovers" = "1".
  if (localStorage.getItem("leafline.debugHovers") === "1") {
    const { tab, scroll, slot, character, readId } = read;
    console.info("[leafline] hover read", read.item.name, { tab, scroll, slot, character, readId, view: view ? (view.readId ?? "no id") : "none yet", put, items: view?.items.find((found) => found.slot === slot)?.name ?? null, facts: !!read.facts });
  }
  bag.lastCopy = { tab: read.tab, scroll: read.scroll, character: read.character, slot: read.slot };
}

export type Verdict = "sell" | "check" | "keep";

export interface Advice {
  verdict: Verdict;
  why: string[];
}

/** Why an item is kept, in a few words each. */
function keepReasons(item: BagItem, tab: BagTab | null, character?: string | null): string[] {
  const out: string[] = [];
  const name = item.name.toLowerCase();
  const onScreen = live.analysis?.hud?.name ?? live.session?.name ?? null;
  const mine = character === undefined || characterKey(character) === characterKey(onScreen);
  const quests = mine ? (live.analysis?.quest?.quests ?? []) : [];
  const helper = quests.find((q) => q.objectives.some((o) => o.target.toLowerCase() === name));
  const followed = followedQuests(character).find((f) => item.wantedBy.some((w) => w.id === f.id));
  if (helper) out.push(`for ${helper.title}`);
  else if (followed) out.push(`for ${followed.name}`);
  if (item.ids.some((id) => isTracked(id, character))) out.push("tracked");
  for (const k of item.keep) {
    if (k.kind === "recipe") out.push("crafting uses it");
    if (k.kind === "plan") out.push("your build wears it");
    if (k.kind === "quest") out.push("a quest item");
    if (k.kind === "scroll") out.push("scrolls sell better to players");
  }
  // Potions, ammo and return scrolls: nothing in the data tells them from what is safe to sell.
  if (tab === "use" && !item.keep.some((k) => k.kind === "scroll")) out.push("a supply you may use");
  return out;
}

/** Quests that ask for an item, less those the Quest window showed this character has done. */
function openAsks(item: BagItem, character?: string | null) {
  const log = questLog.log;
  const theirs = log != null && (!character || !log.character || same(log.character, character));
  const done = new Set(theirs ? log.quests.filter((q) => q.done).map((q) => q.questId) : []);
  return item.wantedBy.filter((quest) => !done.has(quest.id));
}

/**
 * Keep it, sell it to an NPC, or look first: anything that may be worth more than its NPC price,
 * or whose price isn't known, is never marked to sell.
 */
export function advise(item: BagItem, tab: BagTab | null, character?: string | null, copy?: SlotCopy | null): Advice {
  const keep = keepReasons(item, tab, character);
  if (keep.length) return { verdict: "keep", why: keep };
  const why: string[] = [];
  if (tab === "equip") why.push(copy?.item.upgraded || copy?.item.upgrades ? "this copy is upgraded" : "gear: compare its stats first");
  if (tab === "setup") why.push("a set-up item");
  const asks = openAsks(item, character);
  if (asks.length) why.push(`${asks[0].name}${asks.length > 1 ? ` and ${asks.length - 1} more quests ask` : " asks"} for it`);
  if (item.price == null && item.priceRange == null) why.push("no NPC price in the data");
  if (item.priceRange) why.push("look-alikes sell for different prices");
  return { verdict: why.length ? "check" : "sell", why };
}

/** What one stack fetches from an NPC: the price, or the low end when the look-alikes differ. */
export function stackValue(item: BagItem): number | null {
  const each = item.price ?? item.priceRange?.[0] ?? null;
  return each == null ? null : each * item.count;
}
