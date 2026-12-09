<script lang="ts">
  // The Maps half of the Lookup tab: the map the player is on, and a search of every map in the
  // data by name, area, monster or NPC, down to a map's full card.
  import GoButton from "$lib/components/GoButton.svelte";
  import SaveSpot from "$lib/components/SaveSpot.svelte";
  import { mapPlace } from "$lib/destination.svelte";
  import { LoaderCircle } from "@lucide/svelte";
  import { untrack } from "svelte";

  import FilterLine from "./FilterLine.svelte";
  import LevelRange from "./LevelRange.svelte";
  import Pick from "./Pick.svelte";
  import LookupRow from "./LookupRow.svelte";
  import LookupSplit from "./LookupSplit.svelte";
  import MobChips from "./MobChips.svelte";
  import SearchBar from "./SearchBar.svelte";
  import Card from "../Card.svelte";
  import MapNote from "../MapNote.svelte";
  import GoTo from "../map/GoTo.svelte";
  import MapDataPanel from "../map/MapDataPanel.svelte";
  import MapDetailsView from "../map/MapDetailsView.svelte";
  import { backend } from "$lib/api";
  import { formatDuration, mapLabel } from "$lib/format";
  import { isWeb } from "$lib/platform";
  import { live } from "$lib/readings.svelte";
  import { longEnough } from "$lib/training";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import { blankMapQuery, mapView } from "$lib/places.svelte";
  import { regionGroup, whereChange, whereValue } from "$lib/where";
  import type { MapDetails, MapMatch, MapPage, MapQuery, MapRow } from "$lib/types";

  let { here = null, level = null, pinned = false }: { here?: MapMatch | null; level?: number | null; pinned?: boolean } = $props();

  const KINDS: { id: string; label: string }[] = [
    { id: "field", label: "Hunting" },
    { id: "town", label: "Towns" },
  ];
  /** Long enough to skip the keys between letters, short enough to feel immediate. */
  const SEARCH_DELAY = 120;
  /** Hunting maps with monsters this many levels from the character count as near it. */
  const NEAR_LEVELS = 5;
  const NEAR_SHOWN = 6;

  watchMapData();

  const ready = $derived(mapData.status?.ready ?? false);
  const query = $derived(mapView.query);

  let regions = $state<string[]>([]);
  let areas = $state<string[]>([]);
  let page = $state<MapPage | null>(null);
  let searching = $state(false);
  let details = $state<MapDetails | null>(null);

  const narrowed = $derived([query.region, query.levelMin, query.levelMax].filter((v) => v != null).length);
  const browsing = $derived(query.text.trim() !== "" || query.kind != null || query.area != null || query.sort != null || narrowed > 0);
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
      untrack(() => backend.browseMaps({ ...sorted(), offset: 0 }))
        .then((result) => {
          if (key === asked) page = result;
        })
        .finally(() => {
          if (key === asked) searching = false;
        });
    }, SEARCH_DELAY);
    return () => clearTimeout(timer);
  });

  /** With nothing typed and no sort picked, hunting comes first: the lowest monsters, not A to Z. */
  const sorted = (): MapQuery => ({ ...query, sort: query.sort ?? (query.text.trim() ? null : "level") });

  let near = $state<MapRow[]>([]);
  $effect(() => {
    const at = level;
    void mapData.status?.dataUpdatedAt;
    near = [];
    if (at == null || !ready) return;
    const around = { levelMin: Math.max(1, at - NEAR_LEVELS), levelMax: at + NEAR_LEVELS, kind: "field", sort: "density" };
    backend.browseMaps({ ...blankMapQuery(), ...around }).then((result) => {
      if (level === at) near = result.maps.slice(0, NEAR_SHOWN);
    });
  });

  $effect(() => {
    const id = mapView.id;
    // A followed move keeps the old page until the new one is in, so it doesn't blink.
    if (id == null || !untrack(() => mapView.follow && mapView.followed === id)) details = null;
    if (id != null) {
      backend.mapCard(id).then((card) => {
        if (mapView.id === id) details = card;
      });
    }
  });

  const hereId = $derived(here?.card.map.id ?? null);
  const onHere = $derived(details != null && details.map.id === hereId);

  // Following the player: the open page moves when they do, until another map is picked.
  $effect(() => {
    const target = hereId;
    const open = mapView.id;
    if (!mapView.follow || target == null) return;
    untrack(() => {
      if (open != null && open !== mapView.followed) {
        mapView.follow = false;
        return;
      }
      mapView.id = target;
      mapView.followed = target;
    });
  });

  // The website has no Map tab, so a map's page here carries what that tab added.
  const played = $derived.by(() => {
    if (!isWeb || !details) return null;
    const label = mapLabel(onHere && live.analysis?.map ? live.analysis.map : details.map);
    return live.session?.maps.find((m) => m.map === label) ?? null;
  });
  /** A poor match for the map read, or others nearly as close. */
  const doubtful = $derived(isWeb && onHere && mapView.follow && here != null && (here.score < 0.85 || here.alternatives.length > 0));

  function follow(id: number | null) {
    mapView.follow = id != null && id === hereId;
    mapView.followed = mapView.follow ? id : null;
  }

  async function more() {
    if (!page) return;
    const key = asked;
    const next = await backend.browseMaps({ ...sorted(), offset: page.maps.length });
    if (key === asked && page) page.maps.push(...next.maps);
  }

  function setQuery(change: Partial<MapQuery>) {
    mapView.query = { ...mapView.query, ...change, offset: 0 };
    mapView.id = null;
    mapView.trail = [];
    follow(null);
  }

  function clear() {
    setQuery(blankMapQuery());
  }

  function open(id: number) {
    if (mapView.id != null && mapView.id !== id) mapView.trail.push(mapView.id);
    mapView.id = id;
    follow(id);
  }

  function back() {
    mapView.id = mapView.trail.pop() ?? null;
    follow(mapView.id);
  }
  const levels = (range: [number, number] | null) => (range ? (range[0] === range[1] ? `Lv ${range[0]}` : `Lv ${range[0]}–${range[1]}`) : null);

  function line(row: MapRow) {
    if (row.note) return row.note;
    const spawns = row.spawns ? `${row.spawns} spawns` : null;
    const density = row.density != null ? `density ${row.density.toFixed(1)}` : null;
    return [row.map.street !== row.map.name ? row.map.street : null, row.isTown ? "Town" : null, spawns, density]
      .filter(Boolean)
      .join(" · ");
  }
</script>

{#if !ready}
  <div class="waiting" class:pinned>
    <Card title="Map search" plain={pinned}>
      <p class="lead">Search every map once the map data is downloaded.</p>
      <MapDataPanel compact />
    </Card>
  </div>
{:else}
  <SearchBar
    value={query.text}
    placeholder="Map, area, monster or NPC"
    label="Search maps"
    {pinned}
    clearable={browsing || mapView.id != null}
    oninput={(text) => setQuery({ text })}
    onclear={clear}
  />
  <FilterLine {pinned} narrowed={narrowed > 0 || query.kind != null || query.area != null || query.sort != null} onreset={() => setQuery({ ...blankMapQuery(), text: query.text })}>
    <Pick label="Type" any="All" options={KINDS} value={query.kind} onchange={(kind) => setQuery({ kind })} />
    <Pick label="Where" any="Anywhere" options={areas} groups={regionGroup(areas, regions)} value={whereValue(query)} onchange={(v) => setQuery(whereChange(v))} />
    <LevelRange label="Monster Lv" min={query.levelMin} max={query.levelMax} onmin={(levelMin) => setQuery({ levelMin })} onmax={(levelMax) => setQuery({ levelMax })} />
    <Pick
      label="Sort"
      quiet
      any={query.text.trim() ? "Best match" : "Lowest monsters"}
      options={[
        ...(query.text.trim() ? [{ id: "level", label: "Lowest monsters" }] : []),
        { id: "name", label: "Name" },
        { id: "density", label: "Most spawns per floor" },
        { id: "spawns", label: "Most spawns" },
      ]}
      value={query.sort}
      onchange={(sort) => setQuery({ sort })}
    />
  </FilterLine>

  {#if isWeb && !pinned && mapView.id == null}<div class="goto"><GoTo /></div>{/if}

  <LookupSplit open={mapView.id != null} onback={back} {pinned}>
    {#snippet detail()}
    {#if details}
      <Card title={isWeb && onHere ? "You're here" : "Map"} plain={pinned}>
        {#if details.map.street}<p class="street">{details.map.street}</p>{/if}
        <h3 class="name">{details.map.name} <GoButton place={mapPlace(details.map)} /></h3>
        <p class="save-row"><SaveSpot mapId={details.map.id} name={details.map.name} text /></p>
        <!-- From ten minutes on, "Your play here" below has the session. -->
        {#if played && !longEnough(played)}
          <p class="played tabular">Your session here: {formatDuration(played.activeSeconds)}</p>
        {/if}
        {#if doubtful && here && live.analysis?.map}
          <p class="doubt">
            Read as “{mapLabel(live.analysis.map)}” ({Math.round(here.score * 100)}% match).
            {#if here.alternatives.length}
              Not it?
              {#each here.alternatives as alt (alt.id)}
                <button class="alt" onclick={() => open(alt.id)}>{alt.name}</button>
              {/each}
            {/if}
          </p>
        {/if}
        {#if isWeb}<MapNote mapId={details.map.id} name={details.map.name} />{/if}
        {#key details.map.id}
          <MapDetailsView {details} current={here?.card.map ?? null} variant="compact" onnavigate={open} />
        {/key}
      </Card>
    {/if}
    {/snippet}
    {#snippet empty()}<p class="pick">Pick a map to see it here.</p>{/snippet}
    {#snippet list()}
    <div class="list" class:pinned>
      {#if !browsing && here}
        <p class="heading">You're here</p>
        <ul class="rows">
          <li>
            <LookupRow name={here.card.map.name} picture={{ kind: "mark", id: here.card.map.id }} line={here.card.map.street} aside={levels(here.card.levelRange)} selected={mapView.id === here.card.map.id} onclick={() => open(here!.card.map.id)} />
          </li>
        </ul>
      {/if}
      {#if !browsing && near.length}
        <p class="heading">Hunting near Lv {level}</p>
        <ul class="rows">
          {#each near as row (row.map.id)}
            <li>
              <LookupRow name={row.map.name} picture={{ kind: "mark", id: row.map.id }} line={line(row)} aside={levels(row.levelRange)} selected={mapView.id === row.map.id} onclick={() => open(row.map.id)} />
            </li>
          {/each}
        </ul>
      {/if}
      {#if !browsing && (here || near.length)}
        <p class="heading">Every map</p>
      {/if}
      {#if page}
        {#if page.closest}<p class="quiet">Nothing by that name. The closest:</p>{/if}
        {#if page.maps.length}
          {#if !page.closest}<p class="count tabular">{page.total.toLocaleString()} {page.total === 1 ? "map" : "maps"}</p>{/if}
          <ul class="rows">
            {#each page.maps as row (row.map.id)}
              <li>
                <LookupRow name={row.map.name} picture={{ kind: "mark", id: row.map.id }} line={line(row)} aside={levels(row.levelRange)} selected={mapView.id === row.map.id} onclick={() => open(row.map.id)}>
                  {#snippet below()}{#if row.mobs?.length}<MobChips mobs={row.mobs} />{/if}{/snippet}
                </LookupRow>
              </li>
            {/each}
          </ul>
          {#if page.maps.length < page.total}<button class="back inline" onclick={more}>Show more</button>{/if}
        {:else}
          <p class="quiet">No maps match.</p>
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

  .save-row {
    margin: var(--space-0-5) 0 var(--space-2);
  }

  .goto {
    padding: var(--space-2) var(--space-3) 0;
  }

  .played {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .doubt {
    margin: 0 0 var(--space-2);
    padding: var(--space-1-5) var(--space-2);
    border-radius: var(--radius-sm);
    background: var(--warn-soft);
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .alt {
    margin: var(--space-0-5) var(--space-0-5) 0 0;
    padding: 0 var(--space-1-5);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: transparent;
    font-size: var(--text-xs);
    cursor: pointer;
  }

  .alt:hover {
    border-color: var(--warn);
  }

  .lead {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }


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

  .street {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }

  .name {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: 1.25;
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
