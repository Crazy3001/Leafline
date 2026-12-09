<script lang="ts">
  // The NPCs half of the Lookup tab: who is on this map, and a search of every NPC in the data by
  // name, quest or map.
  import { LoaderCircle } from "@lucide/svelte";
  import { untrack } from "svelte";

  import FilterLine from "./FilterLine.svelte";
  import Pick from "./Pick.svelte";
  import LookupRow from "./LookupRow.svelte";
  import LookupSplit from "./LookupSplit.svelte";
  import NpcCard from "./NpcCard.svelte";
  import SearchBar from "./SearchBar.svelte";
  import Card from "../Card.svelte";
  import MapDataPanel from "../map/MapDataPanel.svelte";
  import { backend } from "$lib/api";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import { blankNpcQuery, npcView } from "$lib/places.svelte";
  import { regionGroup, whereChange, whereValue } from "$lib/where";
  import type { MapMatch, MapReading, NpcPage, NpcQuery, NpcRow } from "$lib/types";

  let {
    here = null,
    map = null,
    pinned = false,
  }: { here?: MapMatch | null; map?: MapReading | null; pinned?: boolean } = $props();

  const KINDS: { id: string; label: string }[] = [
    { id: "quests", label: "Gives quests" },
  ];
  /** Long enough to skip the keys between letters, short enough to feel immediate. */
  const SEARCH_DELAY = 120;

  watchMapData();

  const ready = $derived(mapData.status?.ready ?? false);
  const query = $derived(npcView.query);

  let regions = $state<string[]>([]);
  let areas = $state<string[]>([]);
  let page = $state<NpcPage | null>(null);
  let searching = $state(false);

  const narrowed = $derived([query.region, query.sort].filter((v) => v != null).length);
  const browsing = $derived(query.text.trim() !== "" || query.kind != null || query.area != null || narrowed > 0);
  const asked = $derived(JSON.stringify(query));

  $effect(() => {
    void mapData.status?.dataUpdatedAt;
    if (!ready) return;
    backend.mapRegions().then((r) => (regions = r));
    backend.mapAreas().then((a) => (areas = a));
  });

  // Follows the query alone: every live reading brings new objects with the same content.
  $effect(() => {
    const key = asked;
    if (!ready) {
      page = null;
      return;
    }
    searching = true;
    const timer = setTimeout(() => {
      untrack(() => backend.searchNpcs({ ...sorted(), offset: 0 }))
        .then((result) => {
          if (key === asked) page = result;
        })
        .finally(() => {
          if (key === asked) searching = false;
        });
    }, SEARCH_DELAY);
    return () => clearTimeout(timer);
  });

  /** With nothing typed and no sort picked, quest givers come first, not whoever starts with A. */
  const sorted = (): NpcQuery => ({ ...query, sort: query.sort ?? (query.text.trim() ? null : "quests") });

  async function more() {
    if (!page) return;
    const key = asked;
    const next = await backend.searchNpcs({ ...sorted(), offset: page.npcs.length });
    if (key === asked && page) page.npcs.push(...next.npcs);
  }

  function setQuery(change: Partial<NpcQuery>) {
    npcView.query = { ...npcView.query, ...change, offset: 0 };
    npcView.id = null;
  }

  function clear() {
    setQuery(blankNpcQuery());
  }

  const quests = (count: number) => (count ? `${count} quest${count === 1 ? "" : "s"}` : null);

  function line(row: NpcRow) {
    if (row.note) return row.note;
    if (!row.map) return "Not on any map";
    return row.maps > 1 ? `${row.map} and ${row.maps - 1} more` : row.map;
  }
</script>

{#if !ready}
  <div class="waiting" class:pinned>
    <Card title="NPC search" plain={pinned}>
      <p class="lead">Search every NPC once the map data is downloaded.</p>
      <MapDataPanel compact />
    </Card>
  </div>
{:else}
  <SearchBar
    value={query.text}
    placeholder="NPC, a quest they give, or a map"
    label="Search NPCs"
    {pinned}
    clearable={browsing || npcView.id != null}
    oninput={(text) => setQuery({ text })}
    onclear={clear}
  />
  <FilterLine {pinned} narrowed={narrowed > 0 || query.kind != null || query.area != null} onreset={() => setQuery({ ...blankNpcQuery(), text: query.text })}>
    <Pick label="Type" any="All" options={KINDS} value={query.kind} onchange={(kind) => setQuery({ kind })} />
    <Pick label="Where" any="Anywhere" options={areas} groups={regionGroup(areas, regions)} value={whereValue(query)} onchange={(v) => setQuery(whereChange(v))} />
    <Pick
      label="Sort"
      quiet
      any={query.text.trim() ? "Best match" : "Most quests"}
      options={[...(query.text.trim() ? [{ id: "quests", label: "Most quests" }] : []), { id: "name", label: "Name" }, { id: "map", label: "Map" }]}
      value={query.sort}
      onchange={(sort) => setQuery({ sort })}
    />
  </FilterLine>

  <LookupSplit open={npcView.id != null} onback={() => (npcView.id = null)} {pinned}>
    {#snippet detail()}
      {#if npcView.id != null}<NpcCard id={npcView.id} {map} plain={pinned} />{/if}
    {/snippet}
    {#snippet empty()}<p class="pick">Pick an NPC to see it here.</p>{/snippet}
    {#snippet list()}
    <div class="list" class:pinned>
      {#if !browsing && here?.card.npcs.length}
        <p class="heading">On this map</p>
        <ul class="rows">
          {#each here.card.npcs as npc (npc.id)}
            <li><LookupRow name={npc.name} picture={{ kind: "npc", id: npc.id }} aside={quests(npc.quests.length)} selected={npcView.id === npc.id} onclick={() => (npcView.id = npc.id)} /></li>
          {/each}
        </ul>
        <p class="heading">Everyone</p>
      {/if}
      {#if page}
        {#if page.closest}<p class="quiet">Nothing by that name. The closest:</p>{/if}
        {#if page.npcs.length}
          {#if !page.closest}<p class="count tabular">{page.total.toLocaleString()} {page.total === 1 ? "NPC" : "NPCs"}</p>{/if}
          <ul class="rows">
            {#each page.npcs as row (row.id)}
              <li><LookupRow name={row.name} picture={{ kind: "npc", id: row.id }} line={line(row)} aside={quests(row.quests)} selected={npcView.id === row.id} onclick={() => (npcView.id = row.id)} /></li>
            {/each}
          </ul>
          {#if page.npcs.length < page.total}<button class="back inline" onclick={more}>Show more</button>{/if}
        {:else}
          <p class="quiet">No NPCs match.</p>
        {/if}
      {:else if searching}
        <p class="quiet"><span class="spin"><LoaderCircle size={13} /></span> Searching…</p>
      {/if}
    </div>
    {/snippet}
  </LookupSplit>
{/if}

<style>
  /* Clear of the kind row above, as the lists and the home page are. */
  .waiting {
    padding-top: var(--space-3);
  }

  .waiting.pinned {
    padding-top: 0;
  }

  .lead {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }

  /* A card pads itself; lists sit beside cards, so they match it. A pinned window pads its body. */
  .list {
    padding: 0 var(--space-3) var(--space-2);
  }

  .list.pinned {
    padding: 0;
  }

  .heading {
    margin: var(--space-2) 0 var(--space-0-5);
    color: var(--muted);
    font-family: var(--font-display);
    font-size: var(--text-md);
  }

  .count {
    margin: 0 0 var(--space-1);
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rows li + li {
    border-top: 1px solid var(--border);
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

  .back:hover,
  .back:focus-visible {
    color: var(--text);
    outline: none;
  }

  .back.inline {
    margin-inline: 0;
  }

  .back.inline {
    margin-top: var(--space-1-5);
  }

  .quiet {
    margin: var(--space-2) 0 var(--space-1-5);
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

  .pick {
    margin: 0;
    padding: var(--space-8) var(--space-3);
    color: var(--faint);
    font-size: var(--text-md);
    text-align: center;
  }
</style>
