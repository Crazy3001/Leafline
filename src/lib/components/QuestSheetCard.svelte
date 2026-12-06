<script lang="ts">
  // One quest from the search: who it comes from and how it goes, step by step, and where it
  // stands in the character's quest log, with anything the game showed that the data says
  // otherwise.
  import { Check, LoaderCircle, Plus } from "@lucide/svelte";
  import { untrack, type Snippet } from "svelte";

  import Card from "./Card.svelte";
  import Ref from "./Ref.svelte";
  import QuestMark from "./quest/QuestMark.svelte";
  import QuestSteps from "./quest/QuestSteps.svelte";
  import { helperQuest } from "./quest/questbook";
  import { backend } from "$lib/api";
  import { formatAgo, formatMesos, formatNumber } from "$lib/format";
  import { follow, isFollowed, unfollow } from "$lib/quests.svelte";
  import { fold, logged, markOf, markQuest, ownMark, watchQuestLog } from "$lib/questlog.svelte";
  import type { MapReading, Objective, QuestReading, QuestWhere } from "$lib/types";

  let {
    id,
    map = null,
    quest = null,
    plain = false,
    compact = false,
    line,
  }: {
    /** The questline it is part of, shown under what it pays. */
    line?: Snippet;
    id: number;
    map?: MapReading | null;
    /** What the Quest Helper shows, for this quest's counts while it is tracked. */
    quest?: QuestReading | null;
    plain?: boolean;
    /** A link card: the credits stay in the full view. */
    compact?: boolean;
  } = $props();

  let found = $state<QuestWhere | null>(null);
  let error = $state<string | null>(null);

  const key = $derived(JSON.stringify([id, map?.name, map?.street, map?.twin]));

  // Follows the key alone: every live reading brings new objects with the same content.
  $effect(() => {
    const asked = key;
    error = null;
    untrack(() => backend.questSheet(id, map?.name ?? null, map?.street ?? null, map?.twin ?? null))
      .then((result) => {
        if (asked === key) found = result;
      })
      .catch((e) => (error = String(e)));
  });

  watchQuestLog();

  const sheet = $derived(found?.sheet.row.id === id ? found.sheet : null);
  /** Where the quest stands in the character's quest log, as last seen. */
  const entry = $derived(logged(id));
  const mark = $derived(markOf(entry, id));
  /** The player's own word on it, while no newer look at the Quest window says otherwise. */
  const own = $derived(ownMark(id));
  const OWN_WORDS = { done: "done", notDone: "not done", doing: "under way" } as const;
  /** The Quest Helper's counts for it while it shows this quest, or else the Quest window's last ones. */
  const helperCounts = $derived(sheet ? (helperQuest(quest, [sheet.row.name, entry?.title])?.objectives ?? []) : []);
  const logCounts = $derived<Objective[]>(
    entry?.state === "inProgress" ? entry.counters.map((c) => ({ target: c.name, current: c.have, required: c.need })) : [],
  );
  const progress = $derived(helperCounts.length ? helperCounts : logCounts);
  /** Counts the steps below have no line for; the rest are said there. */
  const unplaced = $derived(progress.filter((p) => !sheet?.objectives.some((o) => fold(o.guide.target) === fold(p.target))));
  /** Steps start at the objectives once the quest has been taken. */
  const taken = $derived(helperCounts.length > 0 || entry?.state === "inProgress");
  const ago = (at: number | null) => (at ? formatAgo(Date.now() / 1000 - at) : null);
  const standing = $derived.by(() => {
    if (own) return `You marked it ${OWN_WORDS[own]}. A newer look at the Quest window that says otherwise wins.`;
    if (!entry || !mark) return null;
    if (mark === "done") return entry.doneOn ? `Completed on ${entry.doneOn}` : `Seen on the Completed tab ${ago(entry.doneSeenAt) ?? ""}`;
    if (mark === "available") return `On the Available tab ${ago(entry.stateSeenAt) ?? ""}`;
    if (mark === "gone") return `Gone from In Progress ${ago(entry.stateSeenAt) ?? ""}: handed in or dropped`;
    return progress === logCounts && entry.detailSeenAt ? `Counts as of ${ago(entry.detailSeenAt)}` : `In progress as of ${ago(entry.stateSeenAt) ?? "the last look"}`;
  });

  /** What the game showed for this quest that the data says otherwise. Shown only, kept on this PC. */
  const differences = $derived.by(() => {
    if (!sheet || !entry) return [];
    const out: string[] = [];
    if (entry.level != null && sheet.row.levelMin != null && entry.level !== sheet.row.levelMin) {
      out.push(`The game shows Lv ${entry.level}+, the data Lv ${sheet.row.levelMin}.`);
    }
    for (const c of entry.counters) {
      const o = sheet.objectives.find((o) => fold(o.guide.target) === fold(c.name));
      if (o && o.count !== c.need) out.push(`The game wants ${c.need} ${c.name}, the data ${o.count}.`);
    }
    for (const r of entry.rewards) {
      const d = sheet.rewards.find((d) => fold(d.name) === fold(r.name));
      if (!d) out.push(`The game gives ${r.name} ×${r.count}, which the data doesn't list.`);
      else if (d.count !== r.count) out.push(`The game gives ${r.name} ×${r.count}, the data ×${d.count}.`);
    }
    if (entry.rewardExp != null && entry.rewardExp !== sheet.row.exp) {
      out.push(`The game gives ${formatNumber(entry.rewardExp)} EXP, the data ${formatNumber(sheet.row.exp)}.`);
    }
    if (entry.rewardMesos != null && entry.rewardMesos !== sheet.row.mesos) {
      out.push(`The game gives ${formatNumber(entry.rewardMesos)} mesos, the data ${formatNumber(sheet.row.mesos)}.`);
    }
    return out;
  });
  const meta = $derived(
    sheet
      ? [
          sheet.row.levelMin ? `Lv ${sheet.row.levelMin}` : null,
          sheet.row.region,
          sheet.row.repeat ? sheet.row.repeat[0].toUpperCase() + sheet.row.repeat.slice(1) : null,
          sheet.chain,
        ].filter(Boolean)
      : [],
  );
</script>

<Card title="Quest" {plain}>
  {#if sheet}
    <h3 class="name">{sheet.row.name}</h3>
    {#if meta.length}<p class="meta">{meta.join(" · ")}</p>{/if}
    {#if standing}
      <p class="standing"><QuestMark {id} quest={entry} label /><span>{standing}</span></p>
    {/if}
    <div class="actions">
      {#if isFollowed(sheet.row.id)}
        <span class="following"><Check size={12} />Following</span>
        <button class="stop" onclick={() => unfollow(sheet.row.id)}>Stop</button>
      {:else if mark !== "done"}
        <button class="follow" onclick={() => follow(sheet.row.id, sheet.row.name)}><Plus size={12} />Follow</button>
      {/if}
      {#if own}
        <button class="stop" onclick={() => markQuest(sheet.row.id, sheet.row.name, null)}>Clear my mark</button>
      {:else}
        {#if mark !== "done"}
          <button class="follow quiet" onclick={() => markQuest(sheet.row.id, sheet.row.name, "done")}>Mark done</button>
        {:else}
          <button class="follow quiet" onclick={() => markQuest(sheet.row.id, sheet.row.name, "notDone")}>Mark not done</button>
        {/if}
        {#if mark !== "inProgress" && mark !== "ready" && mark !== "done"}
          <button class="follow quiet" onclick={() => markQuest(sheet.row.id, sheet.row.name, "doing")}>I'm on it</button>
        {/if}
      {/if}
    </div>

    <!-- What it pays, up top: what decides whether a quest is worth the trip. -->
    {#if sheet.row.exp || sheet.row.mesos || sheet.rewards.length}
      <div class="pays" aria-label="Pays">
        {#if sheet.row.exp}<span class="pay exp tabular">{formatNumber(sheet.row.exp)} <small>EXP</small></span>{/if}
        {#if sheet.row.mesos}<span class="pay mesos tabular">{formatMesos(sheet.row.mesos)} <small>mesos</small></span>{/if}
        {#each sheet.rewards as item (item.id)}
          <span class="pay item">
            <Ref kind="item" id={item.id} name={item.name} />{#if item.count > 1}<span class="tabular count">×{item.count}</span>{/if}{#if !item.sure}<small>possible</small>{/if}
          </span>
        {/each}
      </div>
    {/if}

    {@render line?.()}

    {#if unplaced.length}
      <ul class="progress">
        {#each unplaced as objective (objective.target)}
          {@const done = !objective.unread && objective.current >= objective.required}
          <li class:done>
            <span>{objective.target}</span>
            <span class="tabular">{objective.unread ? "–" : objective.current} / {objective.required}</span>
          </li>
        {/each}
      </ul>
    {/if}

    <QuestSteps {sheet} pays={false} from={found?.from ?? null} tracked={taken ? progress : null} />

    {#if differences.length}
      <div class="differs">
        <p class="differs-head">The game and the data differ</p>
        <ul>
          {#each differences as line (line)}<li>{line}</li>{/each}
        </ul>
        <p class="differs-foot">Read from the Quest window and kept on this PC. The game is usually right; OCR can misread a number.</p>
      </div>
    {/if}

  {:else if error}
    <p class="note">{error}</p>
  {:else}
    <p class="note"><span class="spin"><LoaderCircle size={13} /></span> Looking it up…</p>
  {/if}
</Card>

<style>
  .progress {
    max-width: 30rem;
    margin: 0 0 var(--space-2);
    padding: 0;
    list-style: none;
  }

  .progress li {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    font-size: var(--text-md);
  }

  .progress li + li {
    margin-top: var(--space-0-5);
  }

  .progress li.done span:last-child {
    color: var(--good);
  }

  .standing {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1-5);
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .standing :global(.mark) {
    margin-left: 0;
  }

  .differs {
    margin-top: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    background: var(--warn-soft);
    font-size: var(--text-md);
  }

  .differs ul {
    margin: var(--space-1) 0;
    padding-left: var(--space-4);
  }

  .differs-head {
    margin: 0;
    color: var(--warn);
    font-weight: var(--weight-strong);
  }

  .differs-foot {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .pays {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1-5);
    margin: 0 0 var(--space-3);
  }

  .pay {
    display: inline-flex;
    align-items: baseline;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .pay small {
    color: var(--faint);
    font-size: var(--text-xs);
    font-weight: var(--weight-body);
  }

  .pay.exp {
    color: var(--exp-text);
  }

  .pay.mesos {
    color: var(--mesos);
  }

  .pay .count {
    color: var(--muted);
  }

  .name {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    line-height: 1.25;
  }

  .meta {
    margin: var(--space-0-5) 0 var(--space-1-5);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1-5);
    margin: 0 0 var(--space-2);
  }

  /* Keeps a quest in the Quests tab, with its hints, while the Quest Helper isn't showing it. */
  .follow {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    height: 26px;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: transparent;
    font-size: var(--text-md);
    cursor: pointer;
  }

  .follow:hover,
  .follow:focus-visible {
    background: var(--surface-3);
    outline: none;
  }

  .follow.quiet {
    border-color: var(--border);
    color: var(--muted);
  }

  .follow.quiet:hover,
  .follow.quiet:focus-visible {
    color: var(--text);
  }

  .following {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-height: 26px;
    color: var(--good);
    font-size: var(--text-md);
  }

  .stop {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--muted);
    font-size: var(--text-md);
    text-decoration: underline;
    text-decoration-color: var(--border-strong);
    cursor: pointer;
  }

  .stop:hover,
  .stop:focus-visible {
    color: var(--text);
    outline: none;
  }

  .note {
    margin: 0;
    color: var(--faint);
    font-size: var(--text-md);
  }

  .spin {
    display: inline-grid;
    animation: spin 0.9s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

</style>
