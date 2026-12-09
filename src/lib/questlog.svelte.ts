// Each character's quest log, as the game's Quest window last showed it. Live reading keeps it
// while the player has that window open; it is only true as of then, so everything here says
// when it was seen. Every window shares one copy, reloaded whenever the log changes.

import { backend } from "./api";
import { questOwner } from "./quests.svelte";
import { live } from "./readings.svelte";
import type { LoggedQuest, PlayerMark, QuestLog, QuestMark, QuestTab, RegionTotal, WholeLog } from "./types";

export const questLog = $state<{ log: QuestLog | null; totals: RegionTotal[] }>({ log: null, totals: [] });

/**
 * Whose log to show: the character looked at (on screen, or picked in the character picker), else
 * the character read last, or failing that, whoever's Quest window was read last.
 */
const whose = () => questOwner();

let loading: string | null | undefined = undefined;

async function load() {
  const name = whose();
  loading = name;
  try {
    const log = await backend.questLog(name);
    if (loading === name) questLog.log = log;
  } catch {
    // Without records the log stays as it was; the Quests tab works without it.
  }
}

let watching = false;

/** Loads the log and keeps it current. Safe to call from every component that shows it. */
export function watchQuestLog() {
  if (watching) return;
  watching = true;
  backend.questRegionTotals().then((t) => (questLog.totals = t)).catch(() => {});
  backend.onQuestLog((name) => {
    const now = whose();
    if (now == null || now.toLowerCase() === name.toLowerCase()) void load();
  });
  $effect.root(() => {
    $effect(() => {
      void whose();
      void load();
    });
  });
}

/** How long the Quest Helper has to show the same thing before it is kept: a missed line or a
 * frame mid-scroll shouldn't take a quest off it. */
const HELPER_HOLD_MS = 4000;
let helperWatching = false;

/**
 * Keeps what the Quest Helper shows in the character's quest log, so a quest it tracks counts as
 * under way, and one that leaves it with every count full is asked about. Sent only when what it
 * shows changes and holds, and only with the Helper's own header read, so an empty Helper counts.
 */
export function watchQuestHelper() {
  if (helperWatching) return;
  helperWatching = true;
  watchQuestComplete();
  let sent = "";
  let waiting = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect.root(() => {
    $effect(() => {
      const reading = live.analysis?.quest ?? null;
      const name = live.analysis?.hud?.name ?? null;
      if (!reading?.page || !name) return;
      const quests = reading.quests
        .filter((q) => q.title)
        .map((q) => ({ title: q.title, objectives: q.objectives.map((o) => ({ ...o })) }));
      const sign = JSON.stringify([name.toLowerCase(), quests]);
      // Each frame reads it again; only a change starts the wait over.
      if (sign === sent || sign === waiting) return;
      waiting = sign;
      clearTimeout(timer);
      timer = setTimeout(() => {
        sent = sign;
        waiting = "";
        void backend.keepQuestHelper(name, quests).catch(() => {});
      }, HELPER_HOLD_MS);
    });
  });
}

/** How long the same "Quest Complete!" notice is kept once: it shows for a few seconds. */
const NOTICE_ONCE_MS = 60_000;

/** Keeps each "Quest Complete!" notice the game shows, once, as that quest ready to hand in. */
function watchQuestComplete() {
  const kept = new Map<string, number>();
  $effect.root(() => {
    $effect(() => {
      const done = live.analysis?.questDone ?? null;
      const name = live.analysis?.hud?.name ?? live.session?.name ?? null;
      if (!done || !name) return;
      const key = `${name.toLowerCase()}|${fold(done.title)}`;
      const now = Date.now();
      if (now - (kept.get(key) ?? 0) < NOTICE_ONCE_MS) return;
      kept.set(key, now);
      void backend.keepQuestComplete(name, done.title, done.cut).catch(() => {});
    });
  });
}

/** The data's region totals again, after the map data changed. */
export function refreshRegionTotals() {
  backend.questRegionTotals().then((t) => (questLog.totals = t)).catch(() => {});
}

/**
 * Quests the game's Quest window lists by their series' name, by the step of the data each stands
 * for: the whole quest log works that out, and `noteSeriesSteps` keeps it here.
 */
const seriesSteps = $state<{ byId: Record<number, string> }>({ byId: {} });

/** Keeps which step each series row stands for, from the whole quest log. */
export function noteSeriesSteps(whole: WholeLog | null) {
  const byId: Record<number, string> = {};
  for (const r of whole?.regions ?? []) for (const q of r.quests) if (q.questId != null && q.series) byId[q.questId] = q.series;
  seriesSteps.byId = byId;
}

/** What the log knows of a quest in the data, if anything, including a row listed by its series' name. */
export function logged(id: number | null | undefined): LoggedQuest | null {
  if (id == null) return null;
  const quests = questLog.log?.quests ?? [];
  const own = quests.find((q) => q.questId === id);
  if (own) return own;
  const series = seriesSteps.byId[id];
  return series ? (quests.find((q) => fold(q.title) === fold(series)) ?? null) : null;
}

/**
 * Whether the player's mark still stands: it gives way once the Quest window shows something
 * newer that says otherwise. The same rule the whole quest log goes by.
 */
function holds(mark: QuestMark, q: LoggedQuest | null): boolean {
  if (!mark.mark) return false;
  if (!q) return true;
  const at = mark.markedAt ?? 0;
  const newerState = (q.stateSeenAt ?? 0) > at;
  const newerDone = q.done && (q.doneSeenAt ?? 0) > at;
  if (mark.mark === "done") return !(newerState && (q.state === "inProgress" || q.state === "available"));
  if (mark.mark === "notDone") return !newerDone;
  return !(newerDone || (newerState && (q.state === "gone" || q.state === "available")));
}

/** The player's own mark on a quest, while it stands. */
export function ownMark(id: number | null | undefined): PlayerMark | null {
  if (id == null) return null;
  const mark = questLog.log?.marks?.find((m) => m.questId === id && m.mark);
  return mark && holds(mark, logged(id)) ? mark.mark : null;
}

/**
 * The quests done, by id: those the log shows done, with the steps of a line it showed done by the
 * line's name, and the player's own marks over both.
 */
export function doneIds(): number[] {
  const quests = questLog.log?.quests ?? [];
  const own = quests.filter((q) => q.done && q.questId != null).map((q) => q.questId!);
  const lines = new Set(quests.filter((q) => q.done && q.state !== "inProgress").map((q) => fold(q.title)));
  const steps = Object.entries(seriesSteps.byId)
    .filter(([, series]) => lines.has(fold(series)))
    .map(([id]) => Number(id));
  const done = new Set([...own, ...steps]);
  for (const m of questLog.log?.marks ?? []) {
    const mark = m.questId != null ? ownMark(m.questId) : null;
    if (mark === "done") done.add(m.questId!);
    else if (mark) done.delete(m.questId!);
  }
  return [...done];
}

/** Marks a quest for the character shown, or clears the mark; the log reloads with it. */
export function markQuest(id: number, title: string, mark: PlayerMark | null) {
  const name = whose() ?? questLog.log?.character ?? null;
  if (!name) return;
  const log = questLog.log;
  if (log) {
    // Shown at once, ahead of the reload that confirms it.
    const key = `#${id}`;
    const old = log.marks?.find((m) => m.key === key);
    const at = Math.floor(Date.now() / 1000);
    const next: QuestMark = { key, questId: id, title, follow: false, followAt: null, ...old, mark, markedAt: mark ? at : null };
    log.marks = [...(log.marks ?? []).filter((m) => m.key !== key), next].filter((m) => m.mark || m.follow);
  }
  void backend.setQuestMark(name, id, title, mark).catch(() => {});
}

/** Whether there is a log to go by: some tab has been looked at. */
export function hasLog(): boolean {
  return (questLog.log?.looks.length ?? 0) > 0;
}

/** When a tab was last looked at, and last looked through whole. */
export function look(tab: QuestTab) {
  return questLog.log?.looks.find((l) => l.tab === tab) ?? null;
}

export type QuestMarkKind = "done" | "inProgress" | "ready" | "available" | "gone";

/**
 * Whether a quest's counters were full when last seen, or the game showed it with the ring that
 * stood by a full one. Either way the turn-in is the next step.
 */
export function readyToHandIn(q: LoggedQuest): boolean {
  if (q.state !== "inProgress") return false;
  if (q.counters.length) return q.counters.every((c) => c.have >= c.need);
  return q.icon === "ring";
}

/** The one mark a quest gets: the player's own while it stands, then done, then where it stands now. */
export function markOf(q: LoggedQuest | null, id: number | null = null): QuestMarkKind | null {
  const own = ownMark(q?.questId ?? id);
  if (own === "done") return "done";
  if (own === "doing") return q && readyToHandIn(q) ? "ready" : "inProgress";
  if (own === "notDone") return q?.state === "inProgress" ? (readyToHandIn(q) ? "ready" : "inProgress") : q?.state === "available" ? "available" : null;
  if (!q) return null;
  if (q.state === "inProgress") return readyToHandIn(q) ? "ready" : "inProgress";
  if (q.done) return "done";
  if (q.state === "available") return "available";
  if (q.state === "gone") return "gone";
  return null;
}

export const MARK_LABEL: Record<QuestMarkKind, string> = {
  done: "Done",
  inProgress: "In progress",
  ready: "Ready to hand in",
  available: "Available",
  gone: "Handed in or dropped",
};

/** When what a mark says was seen, unix seconds. */
export function markSeenAt(q: LoggedQuest): number | null {
  return q.state === "none" || (q.done && q.state !== "inProgress") ? (q.doneSeenAt ?? q.stateSeenAt) : q.stateSeenAt;
}

/**
 * How many of these quests the log doesn't show done, or `null` with no log to go by. A quest the
 * log has never seen counts as not done.
 */
export function notDone(ids: number[]): number | null {
  if (!hasLog()) return null;
  const done = new Set(doneIds());
  return ids.filter((id) => !done.has(id)).length;
}

/** A count of quests, with how many aren't done when the log can say: `5 quests, 3 not done`. */
export function questCount(ids: number[]): string {
  const n = ids.length;
  const left = notDone(ids);
  const words = `${n} quest${n === 1 ? "" : "s"}`;
  return left == null || left === n ? words : `${words}, ${left} not done`;
}

/** Folds a name for loose comparison: case, spacing and marks ignored. */
export const fold = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
