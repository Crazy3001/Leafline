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
 * What the character is on now, each quest once: those ready to hand in that the Quest Helper
 * doesn't show (it lists its own first), the followed ones it doesn't show, and the rest the
 * quest log has in progress.
 */
export function onNow(
  whole: WholeLog | null,
  helper: QuestReading | null | undefined,
  followed: FollowedQuest[],
  log: QuestLog | null | undefined,
) {
  const shown = new Set((helper?.quests ?? []).map((q) => fold(q.title)).filter(Boolean));
  const handIn = (whole?.regions ?? [])
    .flatMap((r) => r.quests)
    .filter((q) => q.questId != null && isReady(q, helper) && !helperQuest(helper, [q.title, q.series]));
  const ready = new Set(handIn.map((q) => q.questId!));
  const kept = followed.filter((f) => !ready.has(f.id) && !shown.has(fold(f.name)));
  const taken = new Set([...ready, ...followed.map((f) => f.id)]);
  const logged = (log?.quests ?? []).filter(
    (q) => q.state === "inProgress" && q.questId != null && !taken.has(q.questId) && !shown.has(fold(q.title)),
  );
  return { handIn, followed: kept, logged, total: handIn.length + (helper?.quests.length ?? 0) + kept.length + logged.length };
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
