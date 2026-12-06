<script lang="ts">
  // What the character is on, the Quests page's first view: quests that may have been handed in,
  // to ask about; what can be handed in, by the map it's handed in on; then what the Quest Helper
  // tracks, what's followed by hand, and the rest of the quest log. Each quest shows once.
  import { ChevronDown, ChevronRight, CircleCheck } from "@lucide/svelte";
  import { untrack } from "svelte";

  import Card from "../Card.svelte";
  import GoButton from "../GoButton.svelte";
  import QuestCard from "../QuestCard.svelte";
  import Ref from "../Ref.svelte";
  import FollowedQuests from "./FollowedQuests.svelte";
  import LoggedQuests from "./LoggedQuests.svelte";
  import QuestLogCard from "./QuestLogCard.svelte";
  import { backend } from "$lib/api";
  import { npcPlace } from "$lib/destination.svelte";
  import { can } from "$lib/platform";
  import { followedQuests } from "$lib/quests.svelte";
  import { hasLog, markQuest, questLog, watchQuestLog } from "$lib/questlog.svelte";
  import { helperCounts, onNow } from "./questbook";
  import type { MapReading, QuestReading, QuestSheet, SessionSummary, WholeLog, WholeQuest } from "$lib/types";

  let {
    whole,
    quest = null,
    map = null,
    session = null,
    selected = null,
    onpick,
    onbrowse,
  }: {
    whole: WholeLog | null;
    /** What the Quest Helper shows now. */
    quest?: QuestReading | null;
    map?: MapReading | null;
    session?: SessionSummary | null;
    /** The quest open beside the list. */
    selected?: number | null;
    onpick: (id: number) => void;
    onbrowse: () => void;
  } = $props();

  watchQuestLog();

  const now = $derived(onNow(whole, quest, followedQuests(), questLog.log));
  const skip = $derived(new Set([...now.asks, ...now.handIn].map((q) => q.questId!)));
  const countLine = (q: WholeQuest) => (helperCounts(quest, q) ?? q.counters).map((c) => `${c.name} ${c.have}/${c.need}`).join(" · ");

  // Who takes each ready quest, from the data's page for it.
  let sheets = $state<Record<number, QuestSheet>>({});
  const handInKey = $derived(now.handIn.map((q) => q.questId).join(","));
  $effect(() => {
    const asked = handInKey;
    untrack(() => {
      const missing = now.handIn.map((q) => q.questId!).filter((id) => !sheets[id]);
      if (!missing.length) return;
      Promise.all(missing.map((id) => backend.questSheet(id, null, null, null)))
        .then((found) => {
          if (asked !== handInKey) return;
          const next = { ...sheets };
          for (const where of found) if (where) next[where.sheet.row.id] = where.sheet;
          sheets = next;
        })
        .catch(() => {});
    });
  });

  /** Where each ready quest is handed in, for grouping them by map: the way round in one go. */
  const handInMap = (q: WholeQuest) => {
    const info = sheets[q.questId!]?.info;
    return (info?.turnIn ? info.turnInMaps[0] : info?.giverMaps[0])?.name ?? null;
  };
  const byMap = $derived.by(() => {
    const groups = new Map<string, WholeQuest[]>();
    for (const q of now.handIn) {
      const at = handInMap(q) ?? "";
      groups.set(at, [...(groups.get(at) ?? []), q]);
    }
    // Maps with more to hand in first; quests whose map isn't known yet last.
    return [...groups.entries()].sort(([a, x], [b, y]) => (a === "") !== (b === "") ? (a === "" ? 1 : -1) : y.length - x.length);
  });
  /** What says it's ready: the Quest window, or the Quest Helper's counts now. */
  const source = (q: WholeQuest) => (q.stand === "ready" ? "Quest window" : "Quest Helper");
  /** Whether a quest that may be handed in is one that left In Progress, or one that left the Helper full. */
  const leftLog = (q: WholeQuest) => q.stand === "gone";

  /** The rest of the quest log starts shut when there is a lot above it. */
  let logOpened = $state<boolean | null>(null);
  const above = $derived(now.asks.length + now.handIn.length + (quest?.quests.length ?? 0) + now.followed.length);
  const logOpen = $derived(logOpened ?? above < 4);
</script>

<div class="now">
  {#if now.asks.length}
    <Card title="Did you hand these in?">
      <ul class="asks">
        {#each now.asks as q (q.questId)}
          <li class:picked={q.questId === selected}>
            <button class="name plain" aria-current={q.questId === selected || undefined} onclick={() => onpick(q.questId!)}>{q.title}</button>
            <span class="why">{leftLog(q) ? "Gone from In Progress" : "Left the Quest Helper with every count done"}</span>
            <span class="answers">
              <button class="answer yes" onclick={() => markQuest(q.questId!, q.title, "done")}>Handed in</button>
              {#if leftLog(q)}
                <button class="answer" onclick={() => markQuest(q.questId!, q.title, "notDone")}>Dropped it</button>
              {:else}
                <button class="answer" onclick={() => markQuest(q.questId!, q.title, "doing")}>Not yet</button>
              {/if}
            </span>
          </li>
        {/each}
      </ul>
    </Card>
  {/if}

  {#if now.handIn.length}
    <Card title="Ready to hand in">
      {#each byMap as [at, quests] (at)}
        {#if byMap.length > 1}<p class="group">{at || "Elsewhere"} <span class="tabular faint">{quests.length}</span></p>{/if}
      <ul class="ready">
        {#each quests as q (q.questId)}
          {@const info = sheets[q.questId!]?.info}
          <li class:picked={q.questId === selected}>
            <button class="name" aria-current={q.questId === selected || undefined} onclick={() => onpick(q.questId!)}
              ><CircleCheck size={13} />{q.title}</button
            ><span class="source">{source(q)}</span>
            <p class="sub">
              {#if info?.turnIn}
                <span>Turn in to <Ref kind="npc" name={info.turnIn} /></span>
                {#if info.turnInMaps[0]}<Ref kind="map" id={info.turnInMaps[0].id} name={info.turnInMaps[0].name} />{/if}
                <GoButton place={npcPlace(info.turnIn, info.turnInMaps)} />
              {:else if info?.giver}
                <span>Hand it in <span class="faint">· given by</span> <Ref kind="npc" name={info.giver} /></span>
                <GoButton place={npcPlace(info.giver, info.giverMaps)} />
              {:else if countLine(q)}
                <span class="tabular">{countLine(q)}</span>
              {/if}
            </p>
          </li>
        {/each}
      </ul>
      {/each}
    </Card>
  {/if}

  {#if quest}
    <QuestCard {quest} {map} {session} heading="Tracked in game" />
  {/if}

  <FollowedQuests tracked={quest} {map} {session} {skip} />

  {#if now.logged.length}
    <button class="fold" aria-expanded={logOpen} onclick={() => (logOpened = !logOpen)}>
      {#if logOpen}<ChevronDown size={13} />{:else}<ChevronRight size={13} />{/if}
      Under way in your Quest window <span class="tabular faint">{now.logged.length}</span>
    </button>
    {#if logOpen}<LoggedQuests tracked={quest} {map} {session} {skip} />{/if}
  {/if}

  {#if !now.total && !quest}
    <Card title="Nothing on yet">
      <p class="lead">
        {can.liveReading ? "Open the Quest Helper or your Quest window in game" : "Share the game window, then open the Quest Helper or your Quest window"},
        or pick a quest and follow it.
      </p>
      <button class="btn sm" onclick={onbrowse}>Browse all quests</button>
    </Card>
    {#if !hasLog()}<QuestLogCard />{/if}
  {/if}
</div>

<style>
  .now {
    min-width: 0;
  }

  .ready {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .ready li {
    min-width: 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--good) 9%, var(--surface-2));
  }

  .group {
    margin: var(--space-2) 0 var(--space-1);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .group:first-child {
    margin-top: 0;
  }

  .source {
    margin-left: var(--space-1-5);
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .ready li .name {
    display: inline-flex;
  }

  .asks {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .asks li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-0-5) var(--space-2);
    padding: var(--space-1-5) var(--space-3);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }

  .asks li.picked {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }

  .why {
    flex: 1;
    min-width: 12ch;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .answers {
    display: inline-flex;
    gap: var(--space-1);
  }

  .answer {
    height: 24px;
    padding: 0 var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    font-size: var(--text-xs);
    cursor: pointer;
  }

  .answer:hover,
  .answer:focus-visible {
    background: var(--surface-3);
    color: var(--text);
    outline: none;
  }

  .answer.yes {
    border-color: color-mix(in srgb, var(--good) 45%, var(--border));
    color: var(--good);
  }

  .ready li.picked {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }

  .name {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    text-align: left;
    cursor: pointer;
  }

  .name :global(svg) {
    flex: none;
    color: var(--good);
  }

  .name:hover,
  .name:focus-visible {
    text-decoration: underline;
    text-decoration-color: var(--border-strong);
    outline: none;
  }

  .sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-0-5) var(--space-2);
    margin: var(--space-0-5) 0 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .fold {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    margin: var(--space-2) var(--space-3);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: var(--text-md);
    cursor: pointer;
  }

  .fold:hover,
  .fold:focus-visible {
    color: var(--text);
    outline: none;
  }

  .faint {
    color: var(--faint);
  }

  .lead {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }
</style>
