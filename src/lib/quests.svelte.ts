// The quest book as the Quests tab shows it. It lives here so that switching tabs keeps a search,
// and so a link from another window or panel can bring a quest up.

import { backend } from "./api";
import { formatCompact, formatMesos } from "./format";
import { characters } from "./characters.svelte";
import { doneIds, questLog } from "./questlog.svelte";
import type { QuestMark, QuestSearch, QuestSheet } from "./types";

export const blankSearch = (): QuestSearch => ({ text: "", region: null, repeat: null, atLevel: null, offset: 0 });

export const questView = $state<{ view: "now" | "all"; id: number | null; search: QuestSearch; expanded: number[]; seen: number }>({
  /** What the page lists: what you're on, or every quest. A search shows every quest. */
  view: "now",
  /** The quest open from the book. */
  id: null,
  search: blankSearch(),
  /** Tracked quests opened to show their steps. */
  expanded: [],
  /** Goes up with each link followed, so the overlay can open the tab. */
  seen: 0,
});

/** How many reward items a collapsed quest names before counting the rest. */
const NAMED_REWARDS = 2;

/** What a quest pays, in a line: each piece kept apart so it can be coloured or linked. */
export type PayoutPart =
  | { kind: "exp" | "mesos" | "more"; text: string }
  | { kind: "item"; id: number; name: string; count: number };

export function payout(sheet: QuestSheet): PayoutPart[] {
  const named = sheet.rewards.filter((r) => r.sure).slice(0, NAMED_REWARDS);
  const others = sheet.rewards.length - named.length;
  const parts: PayoutPart[] = [];
  if (sheet.row.exp) parts.push({ kind: "exp", text: `${formatCompact(sheet.row.exp)} EXP` });
  if (sheet.row.mesos) parts.push({ kind: "mesos", text: `${formatMesos(sheet.row.mesos)} mesos` });
  for (const r of named) parts.push({ kind: "item", id: r.id, name: r.name, count: r.count });
  if (others) parts.push({ kind: "more", text: `${others} more possible` });
  return parts;
}

export function toggleExpanded(id: number) {
  questView.expanded = questView.expanded.includes(id) ? questView.expanded.filter((q) => q !== id) : [...questView.expanded, id];
}

/**
 * A quest the player follows by hand: kept in view with its hints, whether or not the Quest
 * Helper shows it. Kept in each character's quest log; a quest followed before any character was
 * read waits in this PC's storage until one is, then joins that character's log.
 */
export interface FollowedQuest {
  id: number;
  name: string;
  /** Whose quest log it's in; null for one followed before any character was read. */
  character: string | null;
}

const FOLLOW_KEY = "leafline.quests.followed";
const CHARACTER_KEY = "leafline.quests.character";

function stored<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value == null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
}

function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Following is a convenience; without storage it lasts until the window closes.
  }
}

export const following = $state<{ list: FollowedQuest[]; character: string | null }>({
  /** Quests followed before a character was read, and those from before follows were kept per character. */
  list: stored<FollowedQuest[]>(FOLLOW_KEY, []),
  /** The character read last, so their quests stay in view while the HUD is hidden. */
  character: stored<string | null>(CHARACTER_KEY, null),
});

/** Whose quests are followed and marked: the character looked at, else the one read last. */
export const questOwner = () => characters.active ?? following.character;

const same = (a: string | null, b: string | null) => a != null && b != null && a.toLowerCase() === b.toLowerCase();

const mine = (f: FollowedQuest, character: string | null) => f.character == null || character == null || same(f.character, character);

/** The marks kept in the quest log shown, when it is this character's. */
function marksOf(character: string | null): QuestMark[] {
  const log = questLog.log;
  if (!log || character == null || !same(log.character, character)) return [];
  return log.marks ?? [];
}

/** Whether the player has a quest done, by their own mark or else the log. */
function doneForThem(id: number, marks: QuestMark[]): boolean {
  const mark = marks.find((m) => m.questId === id)?.mark;
  if (mark) return mark === "done";
  return doneIds().includes(id);
}

/**
 * The quests a character follows, oldest first. One they have done drops out of view, and comes
 * back if they mark it not done.
 */
export function followedQuests(character: string | null = questOwner()): FollowedQuest[] {
  const marks = marksOf(character);
  const kept = marks
    .filter((m) => m.follow && m.questId != null)
    .sort((a, b) => (a.followAt ?? 0) - (b.followAt ?? 0))
    .map((m) => ({ id: m.questId!, name: m.title, character }));
  const waiting = following.list.filter((f) => mine(f, character) && !kept.some((k) => k.id === f.id));
  return [...kept, ...waiting].filter((f) => !doneForThem(f.id, marks));
}

export function isFollowed(id: number): boolean {
  const character = questOwner();
  return marksOf(character).some((m) => m.follow && m.questId === id) || following.list.some((f) => f.id === id && mine(f, character));
}

/** Keeps a follow in the log shown at once, ahead of the reload that confirms it. */
function keepFollow(id: number, name: string, follow: boolean) {
  const log = questLog.log;
  if (!log) return;
  const key = `#${id}`;
  const at = Math.floor(Date.now() / 1000);
  const marks = log.marks ?? [];
  const old = marks.find((m) => m.key === key);
  const next = old
    ? { ...old, follow, followAt: follow ? at : null }
    : { key, questId: id, title: name, mark: null, markedAt: null, follow, followAt: follow ? at : null };
  log.marks = [...marks.filter((m) => m.key !== key), next].filter((m) => m.mark || m.follow);
}

export function follow(id: number, name: string) {
  if (isFollowed(id)) return;
  const character = questOwner();
  if (character == null) {
    following.list = [...following.list, { id, name, character: null }];
    store(FOLLOW_KEY, following.list);
    return;
  }
  if (same(questLog.log?.character ?? null, character)) keepFollow(id, name, true);
  void backend.setQuestFollow(character, id, name, true).catch(() => {});
}

export function unfollow(id: number) {
  const character = questOwner();
  following.list = following.list.filter((f) => !(f.id === id && mine(f, character)));
  store(FOLLOW_KEY, following.list);
  if (character == null) return;
  if (same(questLog.log?.character ?? null, character)) keepFollow(id, "", false);
  void backend.setQuestFollow(character, id, "", false).catch(() => {});
}

/** Moves quests followed in this PC's storage into a character's log, once one is known. */
async function settleFollows(character: string) {
  const theirs = following.list.filter((f) => mine(f, character));
  if (!theirs.length) return;
  following.list = following.list.filter((f) => !theirs.includes(f));
  store(FOLLOW_KEY, following.list);
  for (const f of theirs) await backend.setQuestFollow(character, f.id, f.name, true).catch(() => {});
}

/** Notes whose quests to show. A name not read leaves the last one in place. */
export function noteCharacter(name: string | null) {
  if (!name || name === following.character) return;
  following.character = name;
  store(CHARACTER_KEY, name);
}

/**
 * Which hunting ground a quest objective suggests first: the closest map, or the one with the
 * most of the monster. One choice for every objective, kept on this PC.
 */
export type HuntOrder = "closest" | "most";
const HUNT_ORDER_KEY = "leafline.quests.huntOrder";

export const huntOrder = $state<{ value: HuntOrder }>({ value: stored<HuntOrder>(HUNT_ORDER_KEY, "closest") });

export function setHuntOrder(value: HuntOrder) {
  huntOrder.value = value;
  store(HUNT_ORDER_KEY, value);
}

/** Hunting grounds in the order chosen: as the guide sent them (closest), or the fullest first. */
export function orderGrounds<T extends { count: number; hops: number | null; travel: { hops: number } | null }>(
  maps: T[],
  order: HuntOrder,
): T[] {
  if (order === "closest") return maps;
  const steps = (m: T) => m.travel?.hops ?? m.hops ?? Number.MAX_SAFE_INTEGER;
  return [...maps].sort((a, b) => b.count - a.count || steps(a) - steps(b));
}

/** Whether All quests folds questlines into one row each. */
const LINES_KEY = "leafline.quests.lines";

function readLines(): boolean {
  try {
    // Kept as the plain word "on" or "off".
    return localStorage.getItem(LINES_KEY) !== "off";
  } catch {
    return true;
  }
}

export const questLines = $state({ on: readLines() });

export function setQuestLines(on: boolean) {
  questLines.on = on;
  try {
    localStorage.setItem(LINES_KEY, on ? "on" : "off");
  } catch {
    // A convenience only.
  }
}

let watching = false;

export function watchQuests() {
  if (watching) return;
  watching = true;
  backend.onShowQuest((id) => {
    questView.id = id;
    questView.seen += 1;
  });
  $effect.root(() => {
    $effect(() => {
      const character = questOwner();
      if (character) void settleFollows(character);
    });
  });
  // Another window followed or dropped a quest.
  window.addEventListener("storage", (e) => {
    if (e.key === FOLLOW_KEY) following.list = stored<FollowedQuest[]>(FOLLOW_KEY, []);
    if (e.key === CHARACTER_KEY) following.character = stored<string | null>(CHARACTER_KEY, null);
    if (e.key === HUNT_ORDER_KEY) huntOrder.value = stored<HuntOrder>(HUNT_ORDER_KEY, "closest");
  });
}
