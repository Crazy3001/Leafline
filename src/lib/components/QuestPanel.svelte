<script lang="ts">
  // The Quests tab, in two views. "On now": what can be handed in and to whom, what the Quest
  // Helper tracks, what's followed, and the rest of the quest log. "All quests": every quest in
  // the map data with where each stands for the character. A quest picked opens beside either (in
  // place of it in a narrow window). All quests needs nothing from the game, so it works with live
  // reading off. A pinned window shows only what you're on now.
  import ReadMark from "$lib/ui/ReadMark.svelte";
  import { can } from "$lib/platform";
  import { profile } from "$lib/profile.svelte";
  import { questWindow } from "$lib/readNotes.svelte";
  import { tip } from "$lib/tip.svelte";
  import { FilterBoxState } from "$lib/filterbox.svelte";
  import { ArrowLeft, Search, SlidersHorizontal, X } from "@lucide/svelte";
  import { untrack } from "svelte";

  import Card from "./Card.svelte";
  import LookupSplit from "./lookup/LookupSplit.svelte";
  import MapDataPanel from "./map/MapDataPanel.svelte";
  import QuestCard from "./QuestCard.svelte";
  import QuestSheetCard from "./QuestSheetCard.svelte";
  import FollowedQuests from "./quest/FollowedQuests.svelte";
  import LoggedQuests from "./quest/LoggedQuests.svelte";
  import OnNow from "./quest/OnNow.svelte";
  import QuestLogCard from "./quest/QuestLogCard.svelte";
  import QuestBook from "./quest/QuestBook.svelte";
  import QuestLine from "./quest/QuestLine.svelte";
  import ReadAgain from "./ReadAgain.svelte";
  import QuestWindowLine from "./quest/QuestWindowLine.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import Switch from "$lib/ui/Switch.svelte";
  import { backend } from "$lib/api";
  import { characters } from "$lib/characters.svelte";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import { blankSearch, followedQuests, following, noteCharacter, questLines, questView, setQuestLines, watchQuests } from "$lib/quests.svelte";
  import { noteSeriesSteps, questLog, refreshRegionTotals, watchQuestLog } from "$lib/questlog.svelte";
  import { onNow } from "./quest/questbook";
  import type { MapReading, QuestReading, QuestSearch, SessionSummary, WholeLog } from "$lib/types";

  let {
    quest = null,
    map = null,
    session = null,
    level = null,
    character = null,
    pinned = false,
    topSearch = false,
  }: {
    quest?: QuestReading | null;
    /** The character read now, whose followed quests show. */
    character?: string | null;
    map?: MapReading | null;
    session?: SessionSummary | null;
    level?: number | null;
    pinned?: boolean;
    /** The desk's top row searches the list, so the page has no box of its own: its filters sit by the list. */
    topSearch?: boolean;
  } = $props();

  const REPEATS = [
    { id: "daily", label: "Daily" },
    { id: "weekly", label: "Weekly" },
    { id: "repeatable", label: "Repeatable" },
  ];
  /** Long enough to skip the keys between letters, short enough to feel immediate. */
  const SEARCH_DELAY = 120;

  watchQuests();
  watchMapData();
  watchQuestLog();

  $effect(() => noteCharacter(character));

  const ready = $derived(mapData.status?.ready ?? false);
  const search = $derived(questView.search);
  const words = $derived(search.text.trim());
  const narrowed = $derived([search.region, search.repeat].filter(Boolean).length);
  const browsing = $derived(words !== "" || narrowed > 0);
  /** A search or a filter shows every quest, whichever view was open. */
  const view = $derived(browsing ? "all" : questView.view);

  const filterBox = new FilterBoxState("quests");
  /** A search's matches by id, best first. */
  let found = $state<number[] | null>(null);
  let searching = $state(false);

  $effect(() => {
    const text = words;
    void mapData.status?.dataUpdatedAt;
    if (!text || !ready) {
      found = null;
      searching = false;
      return;
    }
    searching = true;
    const timer = setTimeout(() => {
      backend
        .searchQuests({ ...blankSearch(), text, all: true })
        .then((result) => {
          if (text === words) found = result.quests.map((q) => q.id);
        })
        .catch(() => {})
        .finally(() => {
          if (text === words) searching = false;
        });
    }, SEARCH_DELAY);
    return () => clearTimeout(timer);
  });

  // Typing leaves the open quest where it is beside the list; where it covers the list, it closes
  // so the matches can be seen.
  let split = $state(false);
  let typed = questView.search.text;
  $effect(() => {
    const text = search.text;
    untrack(() => {
      if (text !== typed && !split) questView.id = null;
      typed = text;
    });
  });

  $effect(() => {
    void mapData.status?.dataUpdatedAt;
    if (ready) refreshRegionTotals();
  });

  // Every quest with where it stands, asked again whenever the log, the level, the Quest Helper
  // or the map data changes. Whose: the character looked at, as the quest log goes by.
  let whole = $state<WholeLog | null>(null);
  const helperTitles = $derived((quest?.quests ?? []).map((q) => q.title).filter(Boolean));
  const wholeKey = $derived(
    `${characters.active ?? following.character}|${level}|${helperTitles.join("\n")}|${map?.name}|${map?.street}|${map?.twin}`,
  );
  $effect(() => {
    void questLog.log;
    // A mark or follow shows at once, ahead of the log's reload.
    void questLog.log?.marks;
    void mapData.status?.dataUpdatedAt;
    const asked = wholeKey;
    if (pinned || !ready) return;
    untrack(() =>
      backend
        .wholeQuestLog(
          characters.active ?? following.character ?? null,
          level,
          helperTitles,
          map?.name ?? null,
          map?.street ?? null,
          map?.twin ?? null,
        )
        .then((found) => {
          if (asked !== wholeKey) return;
          whole = found;
          noteSeriesSteps(found);
        })
        .catch(() => {}),
    );
  });

  function pick(id: number) {
    questView.id = id;
  }

  function setSearch(change: Partial<QuestSearch>) {
    questView.search = { ...questView.search, ...change, offset: 0 };
  }

  function clear() {
    questView.search = blankSearch();
  }

  function setView(next: "now" | "all") {
    if (next === "now") clear();
    questView.view = next;
  }

  const onNowCount = $derived(onNow(whole, quest, followedQuests(), questLog.log).total);
  const views = $derived([
    { id: "now" as const, label: onNowCount ? `On now ${onNowCount}` : "On now" },
    { id: "all" as const, label: "All quests" },
  ]);
  const regions = $derived((whole?.regions ?? []).map((r) => r.region).sort((a, b) => a.localeCompare(b)));
</script>

{#snippet nothingPicked()}
  <p class="empty">Pick a quest: what it asks, where to go and what it pays show here.</p>
{/snippet}

{#snippet filterTools()}
  <button
    class="tool"
    class:active={filterBox.open || narrowed > 0}
    use:tip={"Filters"}
    aria-label="Filters"
    aria-expanded={filterBox.open}
    onclick={() => (filterBox.open = !filterBox.open)}
  >
    <SlidersHorizontal size={13} />{#if narrowed}<span class="tabular">{narrowed}</span>{/if}
  </button>
  {#if browsing}
    <button class="tool" use:tip={"Clear the search"} aria-label="Clear the search" onclick={clear}><X size={13} /></button>
  {/if}
{/snippet}

{#snippet filterPanel()}
  {#if filterBox.open}
    <div class="filters">
      <label>
        <span>Region</span>
        <select value={search.region ?? ""} onchange={(e) => setSearch({ region: e.currentTarget.value || null })}>
          <option value="">Any</option>
          {#each regions as region (region)}<option value={region}>{region}</option>{/each}
        </select>
      </label>
      <label>
        <span>Repeats</span>
        <select value={search.repeat ?? ""} onchange={(e) => setSearch({ repeat: e.currentTarget.value || null })}>
          <option value="">Any</option>
          {#each REPEATS as repeat (repeat.id)}<option value={repeat.id}>{repeat.label}</option>{/each}
        </select>
      </label>
      <div class="check">
        <span>Group questlines</span>
        <Switch checked={questLines.on} label="Group questlines" onchange={setQuestLines} />
      </div>
    </div>
  {/if}
{/snippet}

<!-- A pinned window shows what is tracked, and a quest opened from a link; the two views are the
     tab's. On the desk the top row's search is the box; elsewhere the tab has its own. -->
{#if ready && !pinned}
  <div class="controls">
    <Segmented label="Quests view" options={views} value={view} onchange={setView} />
    <ReadMark part="quests" busy={profile.live && questWindow.view === "reading"} at={questLog.log?.looks.length ? Math.max(...questLog.log.looks.map((l) => l.seenAt)) : null} />
    <ReadAgain window="quests" />
    {#if !topSearch}
      <div class="search">
        <label class="field">
          <Search size={13} />
          <input
            type="search"
            placeholder="Search quests, people, monsters"
            aria-label="Search quests"
            value={search.text}
            oninput={(e) => setSearch({ text: e.currentTarget.value })}
          />
        </label>
      </div>
    {/if}
  </div>
  <QuestWindowLine />

  <LookupSplit bind:split narrow open={questView.id != null} onback={() => (questView.id = null)} empty={view === "all" ? nothingPicked : undefined}>
    {#snippet list()}
      {#if view === "all"}
        <QuestBook
          {whole}
          helper={quest}
          selected={questView.id}
          onpick={pick}
          {found}
          {searching}
          region={search.region}
          repeat={search.repeat}
          tools={filterTools}
          below={filterPanel}
        />
      {:else}
        <OnNow {whole} {quest} {map} {session} selected={questView.id} onpick={pick} onbrowse={() => setView("all")} />
      {/if}
    {/snippet}
    {#snippet detail()}
      {#if questView.id != null}
        {#if split}
          <button class="back close" onclick={() => (questView.id = null)}><X size={12} />Close</button>
        {/if}
        <!-- The questline sits inside the quest's card, under what it pays: one card, read top down. -->
        {@const open = questView.id}
        <QuestSheetCard id={open} {map} {quest}>
          {#snippet line()}<QuestLine {whole} id={open} helper={quest} onpick={pick} inside />{/snippet}
        </QuestSheetCard>
      {/if}
    {/snippet}
  </LookupSplit>
{:else if ready && questView.id != null}
  <button class="back" class:pinned onclick={() => (questView.id = null)}><ArrowLeft size={12} />Back</button>
  <QuestSheetCard id={questView.id} {map} {quest} plain={pinned} />
{:else}
  <!-- A pinned window: what can be handed in now first, then what the Quest Helper tracks. -->
  {#if ready}<LoggedQuests handIn tracked={quest} {map} {session} plain={pinned} />{/if}
  {#if quest}
    <QuestCard {quest} {map} {session} plain={pinned} />
  {:else if !(ready && (followedQuests().length || questLog.log?.quests.some((q) => q.state === "inProgress")))}
    <p class="empty">
      {#if can.liveReading}
        Open the Quest Helper in game to track quest counters here, or search for a quest and follow it.
      {:else}
        Search for a quest and follow it: its steps and where to go show here.
      {/if}
    </p>
  {/if}
  {#if ready}<FollowedQuests tracked={quest} {map} {session} plain={pinned} />{/if}
  {#if ready}<LoggedQuests handIn={false} tracked={quest} {map} {session} plain={pinned} />{/if}
  {#if !pinned && !ready}<QuestLogCard />{/if}
  {#if !ready && !pinned}
    <Card title="Quest search" plain={pinned}>
      <p class="lead">Search every quest once the map data is downloaded.</p>
      <MapDataPanel compact />
    </Card>
  {/if}
{/if}

<style>
  .back.close {
    display: flex;
    margin: 0 0 var(--space-1) auto;
  }

  .lead {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }

  /* A card pads itself; these sit beside cards, so they match it. A pinned window pads its body. */
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-0-5) var(--space-3);
    margin-bottom: var(--space-2);
  }

  .search {
    display: flex;
    flex: 1;
    min-width: 180px;
    gap: var(--space-1);
  }

  .field {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-1-5);
    min-width: 0;
    height: 28px;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--faint);
  }

  .field:focus-within {
    border-color: color-mix(in srgb, var(--accent) 60%, transparent);
  }

  .field input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-md);
  }

  .field input::-webkit-search-cancel-button {
    display: none;
  }

  .tool {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: var(--space-0-5);
    min-width: 24px;
    height: 24px;
    padding: 0 var(--space-1-5);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    font-size: var(--text-xs);
    cursor: pointer;
  }

  .tool:hover,
  .tool:focus-visible {
    color: var(--text);
    outline: none;
  }

  .tool.active {
    border-color: color-mix(in srgb, var(--accent) 45%, transparent);
    color: var(--accent-text);
  }

  .filters {
    display: grid;
    gap: var(--space-1);
    margin-bottom: var(--space-2);
    padding: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: var(--text-md);
  }

  .filters label {
    display: grid;
    grid-template-columns: 64px 1fr;
    align-items: center;
    gap: var(--space-1-5);
    color: var(--muted);
  }

  .filters select {
    min-width: 0;
    height: 24px;
    padding: 0 var(--space-1);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }

  .filters .check {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    color: var(--muted);
  }

  .back {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    margin: var(--space-0-5) var(--space-3) var(--space-1-5);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--muted);
    font-size: var(--text-md);
    cursor: pointer;
  }

  .back.pinned {
    margin-inline: 0;
  }

  .back:hover,
  .back:focus-visible {
    color: var(--text);
    outline: none;
  }

  .empty {
    margin: 0;
    padding: var(--space-4) var(--space-3);
    color: var(--faint);
    font-size: var(--text-md);
    text-align: center;
  }

</style>
