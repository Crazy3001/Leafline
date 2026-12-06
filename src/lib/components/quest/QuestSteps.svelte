<script lang="ts">
  // How a quest goes, step by step with directions, and what it pays and leads to. For a quest
  // being tracked, the steps start with its objectives, since it has already been taken.
  import Ref from "$lib/components/Ref.svelte";
  import ObjectiveHint from "./ObjectiveHint.svelte";
  import PlaceRoute from "./PlaceRoute.svelte";
  import { backend } from "$lib/api";
  import { formatMesos, formatNumber } from "$lib/format";
  import { showItemNamed } from "$lib/items.svelte";
  import { showMonsterNamed } from "$lib/monsters.svelte";
  import { showNpcNamed } from "$lib/places.svelte";
  import { fold, hasLog, logged, watchQuestLog } from "$lib/questlog.svelte";
  import type { MapRef, Objective, QuestSheet } from "$lib/types";

  let {
    sheet,
    from,
    tracked = null,
    pays = true,
  }: {
    /** What it pays, here; off where the card shows it up top. */
    pays?: boolean;
    sheet: QuestSheet;
    /** The map the character is on, when known. */
    from: MapRef | null;
    /** What the Quest Helper counts, for a quest being tracked. */
    tracked?: Objective[] | null;
  } = $props();

  const info = $derived(sheet.info);

  watchQuestLog();
  /** How far along the chain the quest log shows the character: its last quest done or taken. */
  const chainAt = $derived.by(() => {
    const rest = sheet.chainRest?.quests ?? [];
    let at = -1;
    rest.forEach((q, i) => {
      const entry = logged(q.id);
      if (entry && (entry.done || entry.state === "inProgress")) at = i;
    });
    return at;
  });

  function counted(target: string) {
    return tracked?.find((o) => fold(o.target) === fold(target)) ?? null;
  }

  function done(target: string) {
    const read = counted(target);
    return read != null && read.current >= read.required;
  }

  /** How many are still wanted: what the Quest Helper has left, or the whole count. */
  function left(target: string, count: number) {
    const read = counted(target);
    return read ? Math.max(0, read.required - read.current) : count;
  }

  const finished = $derived(sheet.objectives.length > 0 && sheet.objectives.every((o) => done(o.guide.target)));
</script>

<h4 class="main">Steps</h4>
<ol class="steps">
  {#if !tracked && info.giver}
    <li>
      <p class="step">Talk to <Ref kind="npc" name={info.giver} /></p>
      <PlaceRoute maps={info.giverMaps} {from} npc={info.giver} />
    </li>
  {/if}
  {#each sheet.objectives as objective (objective.guide.target)}
    {@const finishedStep = done(objective.guide.target)}
    {@const read = counted(objective.guide.target)}
    <li class:done={finishedStep}>
      <p class="step">
        {objective.guide.kind === "monster" ? "Defeat" : "Bring"}
        {objective.count}
        {#if objective.guide.kind === "monster"}
          <Ref kind="mob" name={objective.guide.target} />
        {:else}
          <Ref kind="item" name={objective.guide.item ?? objective.guide.target}>{objective.guide.target}</Ref>
        {/if}
        {#if read && !read.unread}<span class="have tabular">{read.current} / {read.required}</span>{/if}
      </p>
      {#if !finishedStep}<ObjectiveHint guide={objective.guide} {from} left={left(objective.guide.target, objective.count)} />{/if}
    </li>
  {/each}
  <li class:next={finished}>
    {#if info.turnIn}
      <p class="step">Turn in to <Ref kind="npc" name={info.turnIn} /></p>
      <PlaceRoute maps={info.turnInMaps} {from} npc={info.turnIn} />
    {:else if info.giver}
      <p class="step">Turn it in</p>
      <p class="unsure">Nothing says to whom yet. It came from <Ref kind="npc" name={info.giver} />.</p>
      <PlaceRoute maps={info.giverMaps} {from} npc={info.giver} />
    {:else}
      <p class="step">Turn it in</p>
    {/if}
  </li>
</ol>

{#if pays && (sheet.row.exp || sheet.row.mesos || sheet.rewards.length)}
  <h4>Pays</h4>
  <dl class="pay">
    {#if sheet.row.exp}<div><dt>EXP</dt><dd class="tabular exp">{formatNumber(sheet.row.exp)}</dd></div>{/if}
    {#if sheet.row.mesos}<div><dt>Mesos</dt><dd class="tabular mesos">{formatMesos(sheet.row.mesos)}</dd></div>{/if}
  </dl>
  {#if sheet.rewards.length}
    <ul class="links">
      {#each sheet.rewards as item (item.id)}
        <li>
          <Ref kind="item" id={item.id} name={item.name} />
          {#if item.count > 1}<span class="tabular">×{item.count}</span>{/if}
          {#if !item.sure}<span class="maybe">possible</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
{/if}

{#if sheet.after.length}
  <h4>Comes after</h4>
  <ul class="links">
    {#each sheet.after as quest (quest.id)}
      <li><Ref kind="quest" id={quest.id} name={quest.name} /></li>
    {/each}
  </ul>
{/if}
{#if sheet.next}
  <h4>Leads to</h4>
  <ul class="links">
    <li><Ref kind="quest" id={sheet.next!.id} name={sheet.next.name} /></li>
  </ul>
{/if}
{#if sheet.chainRest}
  {@const rest = sheet.chainRest}
  <h4>Rest of the chain</h4>
  <p class="chain">
    {rest.quests.length} more {rest.quests.length === 1 ? "quest" : "quests"}{#if rest.levelMax}, up to Lv {rest.levelMax}{/if}{#if rest.exp || rest.mesos},
      paying
      {#if rest.exp}<span class="tabular exp">{formatNumber(rest.exp)} EXP</span>{/if}{#if rest.exp && rest.mesos}&nbsp;and{/if}
      {#if rest.mesos}<span class="tabular mesos">{formatMesos(rest.mesos)} mesos</span>{/if}
      in all{/if}{#if rest.quests.length > 1}, ending with <Ref kind="quest" id={rest.quests[rest.quests.length - 1].id} name={rest.quests[rest.quests.length - 1].name} />{/if}.
  </p>
  {#if hasLog()}
    <!-- Where the quest log puts the character along it: each quest carries its mark. -->
    <ol class="chain-at">
      {#each rest.quests as q, i (q.id)}
        <li class:past={i < chainAt} class:here={i === chainAt}><Ref kind="quest" id={q.id} name={q.name} /></li>
      {/each}
    </ol>
  {/if}
{/if}

<!-- The story last and folded: the steps say what to do; this is the flavour around them. -->
{#if sheet.story.length}
  <details class="story-box">
    <summary>Story</summary>
    {#each sheet.story as line (line)}<p class="story">{line}</p>{/each}
  </details>
{/if}

<style>
  .story-box {
    margin-top: var(--space-4);
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }

  .story-box summary {
    color: var(--muted);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    cursor: pointer;
  }

  .story-box summary:hover {
    color: var(--text);
  }

  .chain-at {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-0-5) 0;
    margin: var(--space-1) 0 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-md);
  }

  .chain-at li + li::before {
    content: "→";
    margin: 0 var(--space-1-5);
    color: var(--faint);
  }

  .chain-at li.past {
    opacity: 0.7;
  }

  .chain-at li.here {
    font-weight: var(--weight-strong);
  }

  .story {
    margin: var(--space-1-5) 0 0;
    color: var(--muted);
    font-size: var(--text-md);
  }

  h4 {
    margin: var(--space-4) 0 var(--space-1-5);
    color: var(--text);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  h4.main {
    margin-bottom: var(--space-2);
    font-family: var(--font-display);
    font-size: var(--text-lg);
  }

  .steps {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
    counter-reset: step;
  }

  .steps li {
    position: relative;
    padding-left: 30px;
    counter-increment: step;
  }

  /* Each step's number in a round badge, so the steps read as a numbered path. */
  .steps li::before {
    content: counter(step);
    position: absolute;
    top: 0;
    left: 0;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--surface-3);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
  }

  .steps li.done::before {
    background: color-mix(in srgb, var(--good) 20%, transparent);
    color: var(--good);
  }

  .steps li.next::before {
    background: color-mix(in srgb, var(--good) 28%, transparent);
    color: var(--good);
  }

  .step {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: 20px;
  }

  .done .step,
  .done .step :global(.ref) {
    color: var(--faint);
    font-weight: var(--weight-body);
    text-decoration: line-through;
  }

  .next .step {
    color: var(--good);
  }

  .unsure {
    margin: 1px 0 0;
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .have {
    float: right;
    margin-left: var(--space-2);
  }

  .pay {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-4);
    margin: 0 0 var(--space-1);
    font-size: var(--text-md);
  }

  .pay div {
    display: flex;
    align-items: baseline;
    gap: var(--space-1);
  }

  dt {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  dd {
    margin: 0;
    font-weight: var(--weight-strong);
  }

  dd.exp,
  .chain .exp {
    color: var(--exp-text);
  }

  .chain {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }

  .chain .mesos {
    color: var(--mesos);
  }

  dd.mesos {
    color: var(--mesos);
  }

  .links {
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--muted);
    font-size: var(--text-md);
  }

  .links :global(.ref) {
    padding: var(--space-0-5) 0;
    font-weight: var(--weight-strong);
  }

  .maybe {
    margin-left: var(--space-1);
    color: var(--faint);
    font-size: var(--text-xs);
  }
</style>
