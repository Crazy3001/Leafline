<script lang="ts">
  import { isWeb } from "$lib/platform";
  import { tip } from "$lib/tip.svelte";
  import Ref from "$lib/components/Ref.svelte";
  import GoButton from "$lib/components/GoButton.svelte";
  import { npcPlace } from "$lib/destination.svelte";
  import { Check, ChevronRight, Gift, Hourglass, LoaderCircle, Search, UserRound, X } from "@lucide/svelte";
  import { untrack } from "svelte";

  import Card from "./Card.svelte";
  import ObjectiveHint from "./quest/ObjectiveHint.svelte";
  import QuestSteps from "./quest/QuestSteps.svelte";
  import { backend } from "$lib/api";
  import { formatCompact, formatDuration, objectiveProgress, questTitle, splitMapLabel } from "$lib/format";
  import { measuredRates, watchHistory } from "$lib/history.svelte";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import { payout, questView, toggleExpanded, unfollow } from "$lib/quests.svelte";
  import type { Guide, MapRef, MapReading, ObjectiveGuide, Objective, QuestReading, QuestWhere, SessionSummary } from "$lib/types";

  let {
    quest,
    map = null,
    session = null,
    plain = false,
    followed = null,
    heading = null,
    note = null,
  }: {
    quest: QuestReading;
    /** The card's title, when it isn't the Quest Helper's or the followed quests'. */
    heading?: string | null;
    /** A word beside the title, in place of the tracked count. */
    note?: string | null;
    /**
     * Quests followed by hand, by id, one for each of `quest.quests`: built from the data, with
     * no counts, since the Quest Helper isn't showing them.
     */
    followed?: number[] | null;
    /** The minimap reading, so routes can start from the current map. */
    map?: MapReading | null;
    /** The session so far, for the player's own pace on each objective. */
    session?: SessionSummary | null;
    plain?: boolean;
  } = $props();

  watchMapData();
  const ready = $derived(mapData.status?.ready ?? false);

  let guide = $state<Guide | null>(null);
  let lookingUp = $state(false);
  let lookupError = $state<string | null>(null);
  /** The data's page for each quest, by id. */
  let sheets = $state<Record<number, QuestWhere>>({});

  watchHistory();
  // EXP rates from saved sessions and this one, for a rough pace where no counter was timed.
  const measured = $derived(measuredRates(session));

  const queries = $derived(
    quest.quests.map((q) => ({ title: q.title, objectives: q.objectives.map((o) => o.target) })),
  );
  const queryKey = $derived(JSON.stringify([queries, map?.name, map?.street, map?.twin, measured]));

  async function refresh() {
    const key = queryKey;
    const result = await backend.questGuide(queries, map?.name ?? null, map?.street ?? null, map?.twin ?? null, measured);
    if (key === queryKey) guide = result;
  }

  /** Below this many kills or items an hour, an estimate says more about luck than pace. */
  const MIN_PER_HOUR = 1;

  /**
   * Time left on an objective at the player's measured pace, or null when nothing was measured.
   * Best is the counter's own rise, timed by the session tracker (on this map if it was timed
   * here); otherwise, for a monster, the EXP rate measured on one of its maps turned into kills.
   */
  function timeLeft(read: Objective, hint: ObjectiveGuide | undefined) {
    const left = read.required - read.current;
    if (left <= 0 || read.unread) return null;
    const timed = (session?.counters ?? [])
      .filter((c) => c.target === read.target && c.required === read.required && (c.perHour ?? 0) >= MIN_PER_HOUR)
      .sort((a, b) => Number(b.map === session?.map) - Number(a.map === session?.map) || b.activeSeconds - a.activeSeconds);
    const counter = timed[0];
    if (counter?.perHour) {
      const where = counter.map && counter.map !== session?.map ? ` on ${splitMapLabel(counter.map).name}` : "";
      return {
        seconds: (left / counter.perHour) * 3600,
        where,
        basis: "counter" as const,
        title:
          `Your counter rose by ${counter.gained} in ${formatDuration(counter.activeSeconds)} of active play` +
          `${counter.map ? ` on ${splitMapLabel(counter.map).name}` : ""}. A guide only: pace varies.`,
      };
    }
    if (hint?.kind !== "monster") return null;
    const grounds = hint.hunts[0]?.maps.filter((g) => g.pace && g.pace.killsPerHour >= MIN_PER_HOUR) ?? [];
    const ground =
      grounds.find((g) => g.map.id === guide?.from?.id) ??
      [...grounds].sort((a, b) => b.pace!.activeSeconds - a.pace!.activeSeconds)[0];
    if (!ground?.pace) return null;
    return {
      seconds: (left / ground.pace.killsPerHour) * 3600,
      where: ground.map.id === guide?.from?.id ? "" : ` on ${ground.map.name}`,
      basis: "exp" as const,
      title:
        `Estimated from the ${formatCompact(ground.pace.expPerHour)} EXP/hr you measured on ${ground.map.name} ` +
        `over ${formatDuration(ground.pace.activeSeconds)}, assuming you defeat its monsters in proportion to how many ` +
        `spawn, at the map data's base EXP. EXP events make it read short; skipping other monsters makes it read long.`,
    };
  }

  // Follows the key alone: every live reading brings new objects with the same content.
  $effect(() => {
    void queryKey;
    void mapData.status?.dataUpdatedAt;
    if (!ready) {
      guide = null;
      return;
    }
    untrack(refresh).catch(() => (guide = null));
  });

  const sheetKey = $derived(
    JSON.stringify([guide?.quests.map((g) => g.quest?.quest.id), map?.name, map?.street, map?.twin]),
  );

  // Follows the key alone: every live reading brings new objects with the same content.
  $effect(() => {
    const asked = sheetKey;
    untrack(() => {
      const ids = (guide?.quests ?? []).flatMap((g) => (g.quest ? [g.quest.quest.id] : []));
      const place = [map?.name ?? null, map?.street ?? null, map?.twin ?? null] as const;
      Promise.all(ids.map((id) => backend.questSheet(id, ...place)))
        .then((found) => {
          if (asked !== sheetKey) return;
          sheets = Object.fromEntries(found.flatMap((where, i) => (where ? [[ids[i], where]] : [])));
        })
        .catch(() => {
          // The quest still shows, with no payout or steps.
        });
    });
  });

  /** Unfinished item objectives, which wait for the drop table to be downloaded. */
  const unknownItems = $derived(
    guide
      ? guide.quests.flatMap((g, i) =>
          g.objectives.filter((o, j) => {
            const read = quest.quests[i]?.objectives[j];
            return o.kind === "item" && !o.lookedUp && read && read.current < read.required;
          }),
        )
      : [],
  );
  const showsDrops = $derived(guide?.quests.some((g) => g.objectives.some((o) => o.kind === "item" && o.hunts.length)));

  async function lookUp() {
    lookingUp = true;
    lookupError = null;
    try {
      await backend.downloadDrops(true);
      await refresh();
    } catch (e) {
      lookupError = String(e);
    } finally {
      lookingUp = false;
    }
  }

  /** Every step done: the quest waits to be handed in. */
  function isFinished(objectives: { current: number; required: number; unread?: boolean }[]) {
    return objectives.length > 0 && objectives.every((o) => objectiveProgress(o) >= 1 && !o.unread);
  }

  /** Quests ready to hand in first, the rest in the game's order. */
  const order = $derived(
    quest.quests.map((_, i) => i).sort((a, b) => Number(isFinished(quest.quests[b].objectives)) - Number(isFinished(quest.quests[a].objectives)) || a - b),
  );
</script>

{#snippet named(full: string)}
  {@const t = questTitle(full)}
  <span class="qname">{t.name}</span>{#if t.tag}<span class="badge qtag">{t.tag}</span>{/if}
{/snippet}

{#snippet who(person: string, maps: MapRef[])}
  <Ref kind="npc" name={person} />{#if maps.length}<span class="faint">{" · "}</span>{#each maps as m, k (m.id)}{#if k}<span class="faint">, </span>{/if}{#if m.known}<Ref kind="map" id={m.id} name={m.name} />{:else}<span class="faint">{m.name}</span>{/if}{/each}{/if}{" "}<GoButton place={npcPlace(person, maps)} />
{/snippet}

<Card title={heading ?? (followed ? "Followed quests" : "Quests")} {plain}>
  {#snippet aside()}
    {#if note}<span>{note}</span>{:else if followed}<span>No counts</span>{:else if quest.page}<span class="tabular">{quest.page[0]} tracked</span>{/if}
  {/snippet}

  <!-- Where the card is wide, as in the desk view, the quests sit two across. -->
  <div class="quest-area"><div class="quests">
  {#each order as i (i)}
    {@const { title, objectives } = quest.quests[i]}
    {@const info = guide?.quests[i]}
    {@const finished = isFinished(objectives)}
    {@const id = info?.quest?.quest.id}
    {@const sheet = id != null ? sheets[id] : null}
    {@const expanded = id != null && questView.expanded.includes(id)}
    <div class="quest" class:dense={plain} class:finished>
      <!-- The map data's spelling, once the title matched a quest there: OCR garbles some letters. -->
      <h3 class="title">
        {#if id != null}
          <button class="open" aria-expanded={expanded} onclick={() => toggleExpanded(id)}>
            <span class="chevron" class:expanded><ChevronRight size={13} /></span>
            {@render named(info?.quest?.quest.name ?? title)}
          </button>
        {:else if title}
          {@render named(title)}
        {:else}
          <!-- Leafline blanks a title too rough to name until it matches a quest. -->
          <span class="unread">Can't read this quest yet</span>
        {/if}
        {#if followed?.[i] != null}
          {@const followedId = followed[i]}
          <button class="icon-btn xs stop" aria-label="Stop following {title}" use:tip={"Stop following"} onclick={() => unfollow(followedId)}>
            <X size={12} />
          </button>
        {/if}
      </h3>
      <!--
        Steps, not a copy of the Quest Helper beside it: what to hunt or collect and where, then
        who takes it in. The game shows the counts; a step only gets a check once done.
      -->
      {#if objectives.length || info?.quest}
        <ol class="steps">
          {#each objectives as objective, j}
            {@const done = objectiveProgress(objective) >= 1 && !objective.unread}
            {@const hint = info?.objectives[j]}
            {@const eta = done ? null : timeLeft(objective, hint)}
            <li class:done>
              <div class="row">
                <span class="step">
                  {#if hint?.kind === "monster"}
                    <span class="verb">Hunt</span>
                    <Ref kind="mob" name={objective.target} />
                  {:else if hint?.kind === "item"}
                    <span class="verb">Collect</span>
                    <Ref kind="item" name={hint.item ?? objective.target}>{objective.target}</Ref>
                  {:else}
                    <span>{objective.target}</span>
                  {/if}
                </span>
                {#if done}<span class="count" aria-label="Done"><Check size={13} /></span>{/if}
              </div>
              {#if hint && !done && !expanded}<ObjectiveHint guide={hint} from={guide?.from ?? null} left={objective.required - objective.current} />{/if}
              {#if eta}
                <p class="eta" use:tip={eta.title}>
                  <Hourglass size={10} />
                  <span>
                    About {formatDuration(Math.max(60, eta.seconds))} left{eta.where}
                    <span class="faint">· {eta.basis === "counter" ? "your pace" : "rough"}</span>
                  </span>
                </p>
              {/if}
            </li>
          {/each}
          {#if info?.quest}
            {@const q = info.quest}
            <li class="hand-in" class:ready={finished}>
              <p class="giver">
                <UserRound size={11} />
                {#if q.turnIn}
                  <span>{objectives.length ? "Then turn in to" : "Turn in to"} {@render who(q.turnIn, q.turnInMaps)}</span>
                {:else if q.giver}
                  <!-- The data doesn't say who takes most quests in, so no one is guessed. -->
                  <span>{objectives.length ? "Then hand it in" : "Hand it in"} <span class="faint">· given by</span> {@render who(q.giver, q.giverMaps)}</span>
                {/if}
              </p>
            </li>
          {/if}
        </ol>
      {/if}
      {#if !objectives.length && !expanded && !followed && !heading}
        <p class="empty">Its lines could not be read.</p>
      {/if}
      {#if sheet && payout(sheet.sheet).length}
        <p class="payout">
          <Gift size={11} />
          <span>
            <!-- Kept on few lines: the separators carry their own spaces. -->
            {#each payout(sheet.sheet) as part, k}{#if k}<span class="sep">{" · "}</span>{/if}{#if part.kind === "item"}
                <span class="nowrap"><Ref kind="item" id={part.id} name={part.name} />{#if part.count > 1}<span class="tabular">{" "}×{part.count}</span>{/if}</span
              >{:else if part.kind === "more" && id != null}<button class="more" onclick={() => toggleExpanded(id)}
                  >{expanded ? part.text : `${part.text} ›`}</button
                >{:else}<span class="{part.kind} nowrap tabular">{part.text}</span>{/if}{/each}
          </span>
        </p>
      {/if}
      {#if expanded && sheet}
        <div class="details"><QuestSteps sheet={sheet.sheet} from={sheet.from} tracked={objectives} /></div>
      {/if}
    </div>
  {:else}
    <p class="empty">
      {quest.page?.[0] === 0 ? "No quests tracked." : "The Quest Helper was found, but its text could not be read."}
    </p>
  {/each}
  </div></div>

  {#if quest.quests.length}
    {#if !followed && quest.quests.some((q) => !q.title)}
      <!-- Only while something can't be read, so it says why without nagging. -->
      <p class="footer faint">Scenery behind the Quest Helper can hide its text for a moment. UI Size: Ideal Ratio reads best.</p>
    {/if}
    {#if !ready}
      <p class="footer">Download map data {isWeb ? "under Look up, Maps," : "from the Map tab"} to see where to hunt for each objective.</p>
    {:else if unknownItems.length}
      <div class="footer lookup">
        <button onclick={lookUp} disabled={lookingUp}>
          {#if lookingUp}<span class="spin"><LoaderCircle size={12} /></span>{:else}<Search size={12} />{/if}
          Find who drops {unknownItems.length === 1 ? "the quest item" : `${unknownItems.length} quest items`}
        </button>
        <span class="faint">Downloads Leafline's drop list</span>
      </div>
      {#if lookupError}<p class="footer error">{lookupError}</p>{/if}
    {/if}
  {/if}
</Card>

<style>
  .stop {
    margin-left: auto;
  }

  .open {
    display: flex;
    align-items: center;
    gap: var(--space-0-5);
    width: 100%;
    margin-left: -3px;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .open:hover,
  .open:focus-visible {
    color: var(--accent-text-strong);
    outline: none;
  }

  .chevron {
    display: grid;
    flex: none;
    color: var(--faint);
    transition: transform 0.15s ease;
  }

  .chevron.expanded {
    transform: rotate(90deg);
  }

  .payout {
    display: flex;
    align-items: baseline;
    gap: var(--space-1);
    margin: var(--space-1-5) 0 0;
    color: var(--muted);
    font-size: var(--text-md);
  }

  .payout :global(svg) {
    flex: none;
    align-self: center;
    color: var(--faint);
  }

  .payout .sep {
    color: var(--faint);
    white-space: pre;
  }

  .payout .exp {
    color: var(--exp-text);
  }

  .payout .mesos {
    color: var(--mesos);
  }

  .nowrap {
    white-space: nowrap;
  }

  .more {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
  }

  .more:hover,
  .more:focus-visible {
    color: var(--text);
    text-decoration: underline;
    outline: none;
  }

  .details {
    margin-top: var(--space-1-5);
    padding-top: var(--space-0-5);
    border-top: 1px solid var(--border);
  }

  /* Quests sit on the card itself, split by a rule: no box inside the box. One ready to hand in
     says so in green beside its name. */
  .quest {
    min-width: 0;
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }

  .quest:first-child {
    padding-top: 0;
    border-top: 0;
  }

  .quest.finished .qname {
    color: var(--good);
  }

  .qname {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .qtag {
    max-width: 45%;
    overflow: hidden;
    text-overflow: ellipsis;
    font-family: var(--font-sans);
  }

  .quest-area {
    container: quest-list / inline-size;
  }

  .quests {
    display: grid;
    gap: var(--space-3) var(--space-6);
    align-items: start;
  }

  @container quest-list (min-width: 720px) {
    .quests {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .quest:nth-child(2) {
      padding-top: 0;
      border-top: 0;
    }
  }

  @container quest-list (min-width: 1150px) {
    .quests {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .quest:nth-child(3) {
      padding-top: 0;
      border-top: 0;
    }
  }

  .title {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    min-width: 0;
    margin: 0 0 var(--space-2);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
  }

  .unread {
    color: var(--muted);
    font-weight: var(--weight-body);
  }

  .giver {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    margin: -5px 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }

  /* The last step: who takes the quest in, plain until every step before it is done. */
  .hand-in .giver {
    margin: 0;
  }

  .hand-in.ready .giver {
    color: var(--good);
    font-weight: var(--weight-strong);
  }

  .faint {
    color: var(--faint);
  }

  .steps {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .step {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--space-1);
  }

  .verb {
    color: var(--muted);
  }

  /* A step done steps back, so what is left stands out. */
  .done .step {
    opacity: 0.6;
  }

  .row {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    margin-bottom: var(--space-1);
  }

  .count {
    display: flex;
    flex: none;
    align-items: center;
    color: var(--muted);
  }

  .done .count {
    color: var(--good);
  }

  .eta {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    margin: var(--space-1) 0 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .eta :global(svg) {
    flex: none;
    color: var(--faint);
  }

  .eta .faint {
    color: var(--faint);
  }

  /* Pinned: the same layout, packed tighter. */
  .dense .title {
    margin-bottom: var(--space-1);
    padding: var(--space-1) var(--space-3);
    font-size: var(--text-md);
  }

  .dense .giver {
    margin: -2px 0 var(--space-1);
  }

  .dense .steps {
    gap: var(--space-1);
  }

  .dense .row {
    margin-bottom: var(--space-0-5);
    font-size: var(--text-md);
  }

  .quest.dense {
    padding-bottom: var(--space-1-5);
  }

  .quest.dense + .quest.dense {
    margin-top: var(--space-1-5);
  }

  .empty {
    margin: 0;
    color: var(--faint);
    font-size: var(--text-md);
  }

  .footer {
    margin: var(--space-3) 0 0;
    padding-top: var(--space-2);
    border-top: 1px solid var(--border);
    color: var(--faint);
    font-size: var(--text-md);
  }

  .lookup {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .lookup button {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    padding: var(--space-1) var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--hover);
    color: var(--text);
    font-size: var(--text-md);
    cursor: pointer;
  }

  .lookup button:hover:not(:disabled) {
    border-color: var(--accent);
  }

  .lookup button:disabled {
    cursor: progress;
    opacity: 0.7;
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

  .error {
    border-top: 0;
    padding-top: 0;
    margin-top: var(--space-1-5);
    color: var(--bad);
  }

  .credit {
    margin: var(--space-2) 0 0;
    color: var(--faint);
    font-size: var(--text-xs);
  }

</style>
