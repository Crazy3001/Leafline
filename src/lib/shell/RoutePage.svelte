<script lang="ts">
  // Tools → Route planner: the fewest portals from one map to another. It starts from the map
  // you're on; you can start from any other, swap the ends, or go back to a recent route. "Go"
  // follows the route in the Go here bar.
  import { can } from "$lib/platform";
  import { ArrowDownUp, MapPin } from "@lucide/svelte";
  import { untrack } from "svelte";

  import MapDataPanel from "$lib/components/map/MapDataPanel.svelte";
  import MapPicker from "$lib/components/map/MapPicker.svelte";
  import RoutePlanner from "$lib/components/map/RoutePlanner.svelte";
  import { backend } from "$lib/api";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import { live } from "$lib/readings.svelte";
  import { rememberRoute, routePlan, saveRoutePlan, type PlannedRoute } from "$lib/route.svelte";
  import type { MapRef } from "$lib/types";

  watchMapData();

  const ready = $derived(mapData.status?.ready ?? false);
  /** The map the minimap shows, matched in the data. */
  let here = $state<{ map: MapRef; region: string | null } | null>(null);

  const name = $derived(live.analysis?.map?.name ?? null);
  const twin = $derived(live.analysis?.map?.twin ?? null);
  $effect(() => {
    const asked = name;
    const askedTwin = twin;
    if (!asked || !ready) return;
    backend
      .findMap(asked, untrack(() => live.analysis?.map?.street ?? null), askedTwin)
      .then((match) => {
        if (match && name === asked) here = { map: match.card.map, region: match.card.region ?? null };
      })
      .catch(() => {});
  });

  /** Another start the player picked. */
  const picked = $derived(routePlan.from);
  const from = $derived(picked ?? here?.map ?? null);

  function setFrom(map: MapRef | null) {
    routePlan.from = map;
    saveRoutePlan();
  }

  function swap() {
    const start = from;
    const end = routePlan.to;
    if (!start || !end) return;
    routePlan.from = end;
    routePlan.to = start;
    saveRoutePlan();
  }

  function again(route: PlannedRoute) {
    routePlan.from = route.from;
    routePlan.to = route.to;
    saveRoutePlan();
  }

  $effect(() => {
    const start = from;
    const end = routePlan.to;
    untrack(() => {
      saveRoutePlan();
      if (start && end) rememberRoute(start, end);
    });
  });
</script>

<section class="card page">
  {#if !ready}
    {#if mapData.status}<MapDataPanel compact />{/if}
  {:else}
    <div class="from">
      <MapPin size={14} />
      {#if from}
        <span>From <strong>{from.name}</strong>{#if !picked && here}<span class="quiet"> · where you are</span>{/if}</span>
        {#if picked && here}<button class="link" onclick={() => setFrom(null)}>From where you are</button>{/if}
      {:else}
        <span class="quiet">{can.liveReading ? "The minimap isn't in view. Pick where you start." : "Pick where you start."}</span>
      {/if}
    </div>
    <MapPicker label="Start from another map" placeholder={from ? "Start somewhere else…" : "Where you start…"} onpick={setFrom} />
    {#if from}
      <div class="plan">
        <RoutePlanner {from} region={picked ? null : (here?.region ?? null)} bind:target={routePlan.to} />
        {#if routePlan.to}
          <button class="swap" onclick={swap}><ArrowDownUp size={12} />Swap start and end</button>
        {/if}
      </div>
    {/if}
    {#if routePlan.recent.length}
      <div class="recent">
        <h3>Recent routes</h3>
        <ul>
          {#each routePlan.recent as route (`${route.from.id}-${route.to.id}`)}
            <li><button onclick={() => again(route)}>{route.from.name} → {route.to.name}</button></li>
          {/each}
        </ul>
      </div>
    {/if}
  {/if}
</section>

<style>
  .page {
    display: grid;
    gap: var(--space-2);
    margin: 0 var(--space-3) var(--space-2);
    padding: var(--space-3) var(--space-4) var(--space-3);
  }

  .from {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    color: var(--map);
  }

  .from span {
    color: var(--text);
  }

  .from strong {
    color: var(--ref-map);
    font-weight: var(--weight-strong);
  }

  .quiet,
  .from .quiet {
    color: var(--faint);
    font-size: var(--text-md);
  }

  .link {
    margin-left: auto;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    cursor: pointer;
  }

  .plan {
    display: grid;
    gap: var(--space-2);
    padding-top: var(--space-2);
    border-top: 1px solid var(--border);
  }

  .swap,
  .recent button {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2-5, var(--space-2));
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-pill);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--text-xs);
    cursor: pointer;
  }

  .swap:hover,
  .recent button:hover {
    background: var(--surface-2);
  }

  .recent {
    padding-top: var(--space-2);
    border-top: 1px solid var(--border);
  }

  .recent h3 {
    margin: 0 0 var(--space-1-5);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .recent ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1-5);
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
