// Sell or keep: the last bag check, and what says to keep each item. The backend names the items
// by their pictures and says what the data and the build want kept; here the player's own
// tracked items and the quests they are doing are added.

import { isTauri } from "@tauri-apps/api/core";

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
  /** The slot whose hovered copy arrived last, where it is and when (ms, as a read id). */
  lastCopy: (CopyPlace & { when: number }) | null;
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
/** Whose kept checks `bag.known` holds. */
let knownFor = "";

function loadKnown(name: string | null) {
  const ask = ++asked;
  const who = characterKey(name);
  // Each read of the game saves again; a load that lands mid-save, or fails, must not blank what is
  // kept of the same character (Get started's ticks flashed off every read).
  const same = who === knownFor;
  backend
    .knownBags(name)
    .then((checks) => {
      if (ask !== asked || (same && !checks.length && bag.known.length)) return;
      bag.known = checks;
      knownFor = who;
    })
    .catch(() => {
      if (ask === asked && !same) {
        bag.known = [];
        knownFor = who;
      }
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
      if (keepRecent && characterKey(name) !== knownFor) bag.known = [];
      loadKnown(name);
    });
  });
  void backend.onKnownCharacter(() => loadKnown(characters.active));
  // The program sends it as a Tauri event, the website on its own bus.
  if (keepRecent)
    void (isTauri() ? import("@tauri-apps/api/event") : import("./platform/bus")).then(({ listen }) =>
      listen<BagSlotRead>("inventory-slot", ({ payload }) => keepSlotRead(payload)),
    );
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

/** Drops what is kept of one tab of a character, before it is read again. */
export function forgetTab(name: string, tab: string) {
  const theirs = (view: BagCheck) => view.tab === tab && characterKey(view.character) === characterKey(name);
  if (bag.check && theirs(bag.check)) bag.check = null;
  bag.recent = bag.recent.filter((view) => !theirs(view));
  bag.known = bag.known.filter((view) => !theirs(view));
  storeViews();
}

/** Drops every view kept of a character who has been removed. */
export function forgetCharacterViews(name: string) {
  const who = characterKey(name);
  if (bag.check && characterKey(bag.check.character) === who) bag.check = null;
  // The views may not be loaded yet (no inventory page opened this visit).
  const views = bag.recent.length ? bag.recent : storedViews();
  bag.recent = views.filter((view) => characterKey(view.character) !== who);
  bag.known = bag.known.filter((view) => characterKey(view.character) !== who);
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
  bag.lastCopy = { tab: read.tab, scroll: read.scroll, character: read.character, slot: read.slot, when: Date.now() };
}

/** "gear": ordinary gear with nothing against selling it, but its stats are the player's to judge. */
export type Verdict = "sell" | "check" | "gear" | "keep";

/** One reason, as a pill's few words and the sentence behind them. */
export interface Reason {
  tag: string;
  detail: string;
  kind: "quest" | "craft" | "keep" | "warn";
}

export interface Advice {
  verdict: Verdict;
  why: Reason[];
}

const reason = (kind: Reason["kind"], tag: string, detail: string): Reason => ({ kind, tag, detail });

/** Why an item is kept, in a few words each. */
function keepReasons(item: BagItem, tab: BagTab | null, character?: string | null): Reason[] {
  const out: Reason[] = [];
  const name = item.name.toLowerCase();
  const onScreen = live.analysis?.hud?.name ?? live.session?.name ?? null;
  const mine = character === undefined || characterKey(character) === characterKey(onScreen);
  const quests = mine ? (live.analysis?.quest?.quests ?? []) : [];
  const helper = quests.find((q) => q.objectives.some((o) => o.target.toLowerCase() === name));
  const followed = followedQuests(character).find((f) => item.wantedBy.some((w) => w.id === f.id));
  const doing = helper?.title ?? followed?.name ?? inProgress(item, character)[0]?.name;
  if (doing) out.push(reason("quest", "Current quest", `For ${doing}`));
  if (item.ids.some((id) => isTracked(id, character))) out.push(reason("keep", "Tracked", "You track this item"));
  for (const k of item.keep) {
    if (k.kind === "recipe") out.push(reason("craft", "Crafting", "A crafting recipe uses it"));
    if (k.kind === "plan") out.push(reason("keep", "Your build", "Your build wears it"));
    if (k.kind === "quest") out.push(reason("quest", "Quest item", "The item data marks it as a quest item"));
    if (k.kind === "scroll") out.push(reason("keep", "Scroll", "Scrolls sell better to players"));
  }
  // Potions, ammo and return scrolls: nothing in the data tells them from what is safe to sell.
  if (tab === "use" && !item.keep.some((k) => k.kind === "scroll")) out.push(reason("keep", "Supply", "A supply you may use"));
  return out;
}

/** The character's own quest log, when it is theirs. */
function logOf(character?: string | null) {
  const log = questLog.log;
  return log != null && (!character || !log.character || same(log.character, character)) ? log.quests : [];
}

/** Quests asking for an item that the Quest window showed in progress. */
function inProgress(item: BagItem, character?: string | null) {
  const doing = new Set(logOf(character).filter((q) => q.state === "inProgress").map((q) => q.questId));
  return item.wantedBy.filter((quest) => doing.has(quest.id));
}

/** A pill for the quests still to come that ask for an item: not done, and not being done now. */
function laterAsks(item: BagItem, character?: string | null): Reason[] {
  const now = new Set([...inProgress(item, character), ...followedQuests(character)].map((q) => q.id));
  const names = [...new Set(openAsks(item, character).filter((q) => !now.has(q.id)).map((q) => q.name))];
  if (!names.length) return [];
  return [reason("quest", "Future quest", `${names[0]}${names.length > 1 ? ` and ${names.length - 1} more quests ask` : " asks"} for it`)];
}

/** Quests that ask for an item, less those the Quest window showed this character has done. */
function openAsks(item: BagItem, character?: string | null) {
  const done = new Set(logOf(character).filter((q) => q.done && q.state !== "inProgress").map((q) => q.questId));
  return item.wantedBy.filter((quest) => !done.has(quest.id));
}

/**
 * Keep it, sell it to an NPC, or look first when something says it may be worth more than its NPC
 * price or the price isn't known. Ordinary gear gets no mark either way.
 */
export function advise(item: BagItem, tab: BagTab | null, character?: string | null, copy?: SlotCopy | null): Advice {
  const keep = keepReasons(item, tab, character);
  if (keep.length) return { verdict: "keep", why: [...keep, ...laterAsks(item, character)] };
  const why: Reason[] = [];
  if (tab === "equip" && (copy?.item.upgraded || copy?.item.upgrades)) why.push(reason("warn", "Upgraded", "This copy is upgraded"));
  if (tab === "setup") why.push(reason("warn", "Set-up item", "A set-up item"));
  why.push(...laterAsks(item, character));
  if (item.price == null && item.priceRange == null) why.push(reason("warn", "No NPC price", "No NPC price in the data"));
  if (item.priceRange) why.push(reason("warn", "Prices differ", "Look-alikes sell for different prices"));
  return { verdict: why.length ? "check" : tab === "equip" ? "gear" : "sell", why };
}

/** What one stack fetches from an NPC: the price, or the low end when the look-alikes differ. */
export function stackValue(item: BagItem): number | null {
  const each = item.price ?? item.priceRange?.[0] ?? null;
  return each == null ? null : each * item.count;
}
