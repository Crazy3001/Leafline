// What the Quests page's list and its questline card share: a quest's freshest counts, whether
// it's ready to hand in, and where a questline stands.
import { fold } from "$lib/questlog.svelte";
import type { FollowedQuest } from "$lib/quests.svelte";
import type { QuestLog, QuestReading, WholeLog, WholeQuest } from "$lib/types";

export type Count = { name: string; have: number; need: number };

/** The Quest Helper's entry for a quest, matched by its title or the series' name the game lists it by. */
export function helperQuest(helper: QuestReading | null | undefined, names: (string | null | undefined)[]) {
  const wanted = names.filter((n): n is string => !!n).map(fold);
  return helper?.quests.find((h) => wanted.includes(fold(h.title))) ?? null;
}

/**
 * The Quest Helper's counts for a quest while it shows it. A count past its target (items held)
 * is kept as read.
 */
export function helperCounts(helper: QuestReading | null | undefined, q: WholeQuest): Count[] | null {
  const read = helperQuest(helper, [q.title, q.series])?.objectives.filter((o) => !o.unread);
  return read?.length ? read.map((o) => ({ name: o.target, have: o.current, need: o.required })) : null;
}

/** Ready to hand in: by the Quest window, or by the Quest Helper's counts now. */
export function isReady(q: WholeQuest, helper: QuestReading | null | undefined): boolean {
  if (q.stand === "ready") return true;
  if (q.stand !== "inProgress") return false;
  const shown = helperQuest(helper, [q.title, q.series]);
  return !!shown && shown.objectives.length > 0 && shown.objectives.every((o) => !o.unread && o.current >= o.required);
}

/**
 * What the character is on now, each quest once: those that may have been handed in, to ask
 * about; those ready to hand in that the Quest Helper doesn't show (it lists its own first); the
 * followed ones it doesn't show; and the rest the quest log has in progress.
 */
export function onNow(
  whole: WholeLog | null,
  helper: QuestReading | null | undefined,
  followed: FollowedQuest[],
  log: QuestLog | null | undefined,
) {
  const shown = new Set((helper?.quests ?? []).map((q) => fold(q.title)).filter(Boolean));
  const all = (whole?.regions ?? []).flatMap((r) => r.quests);
  // Gone from In Progress, or gone from the Quest Helper with every count full: handed in, most
  // likely, but only the player can say.
  const asks = all.filter((q) => q.questId != null && q.ask && !q.marked && !helperQuest(helper, [q.title, q.series]));
  const asked = new Set(asks.map((q) => q.questId!));
  const handIn = all.filter(
    (q) => q.questId != null && !asked.has(q.questId) && isReady(q, helper) && !helperQuest(helper, [q.title, q.series]),
  );
  const ready = new Set([...handIn.map((q) => q.questId!), ...asked]);
  const kept = followed.filter((f) => !ready.has(f.id) && !shown.has(fold(f.name)));
  // The whole log has the player's marks applied: one they marked done or not done is off this list.
  const settled = new Set(all.filter((q) => q.questId != null && q.stand !== "inProgress" && q.stand !== "ready").map((q) => q.questId!));
  const taken = new Set([...ready, ...followed.map((f) => f.id), ...settled]);
  const logged = (log?.quests ?? []).filter(
    (q) => q.state === "inProgress" && q.questId != null && !taken.has(q.questId) && !shown.has(fold(q.title)),
  );
  return {
    asks,
    handIn,
    followed: kept,
    logged,
    total: asks.length + handIn.length + (helper?.quests.length ?? 0) + kept.length + logged.length,
  };
}

/** A line's quests in step order; a row the game listed by the line's name goes last. */
export function lineSteps(steps: WholeQuest[]): WholeQuest[] {
  const at = (q: WholeQuest) => (q.line?.step ? q.line.step : Number.MAX_SAFE_INTEGER);
  return [...steps].sort((a, b) => at(a) - at(b));
}

/**
 * The step you're on: one in progress, else the first you can take, else the first not done.
 * `null` once every step is done.
 */
export function currentStep(steps: WholeQuest[], helper?: QuestReading | null): WholeQuest | null {
  const ordered = lineSteps(steps).filter((q) => q.questId != null);
  return (
    ordered.find((q) => q.stand === "ready" || q.stand === "inProgress" || isReady(q, helper)) ??
    ordered.find((q) => q.stand === "canTake") ??
    ordered.find((q) => q.stand !== "done" && q.stand !== "gone") ??
    null
  );
}
