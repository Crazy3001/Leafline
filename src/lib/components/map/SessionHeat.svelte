<script lang="ts">
  // Where one saved session's time went: its minimap heat, drawn on each map's picture, a map at a
  // time with a picker when it spans several. The heat is this session's alone, seconds per square
  // of 32 game pixels, light orange for a little time and bright red for a lot. Sessions saved
  // before Leafline kept heat, or played without the minimap showing, have none. Read from the
  // player's own minimap; it stays on their PC.
  import { backend } from "$lib/api";
  import { formatCompact, formatSpan, splitMapLabel } from "$lib/format";
  import { mapData } from "$lib/mapdata.svelte";
  import { pictureUrl } from "$lib/pictures";
  import type { HotArea, MapHeat, MapPicture } from "$lib/types";
  import Segmented from "$lib/ui/Segmented.svelte";
  import MapHeatLayer from "./MapHeatLayer.svelte";

  let { session }: { session: number } = $props();

  /** The busiest few zones listed under the picture. */
  const ZONES_SHOWN = 3;
  /** The tallest the picture grows, in pixels; a tall map is drawn narrower so the heat stays placed. */
  const TALLEST = 340;

  let maps = $state<MapHeat[] | null>(null);
  let shown = $state<string | null>(null);
  $effect(() => {
    const id = session;
    maps = null;
    shown = null;
    let gone = false;
    backend
      .sessionHeat(id)
      .then((m) => !gone && (maps = m))
      .catch(() => !gone && (maps = []));
    return () => (gone = true);
  });

  const heat = $derived(maps?.find((m) => m.map === shown) ?? maps?.[0] ?? null);

  // The map's picture, found by its name as read; heat is placed by the picture's game frame.
  let mapId = $state<number | null>(null);
  let picture = $state<MapPicture | null>(null);
  let loaded = $state(false);
  let failed = $state(false);
  $effect(() => {
    const label = heat?.map ?? null;
    void mapData.status?.ready;
    mapId = null;
    picture = null;
    loaded = false;
    failed = false;
    if (!label) return;
    let gone = false;
    const { street, name } = splitMapLabel(label);
    backend
      .findMap(name, street, null)
      .then(async (match) => {
        const id = match?.card.map.id ?? null;
        if (gone || id == null) return;
        const pic = await backend.mapPicture(id);
        if (gone) return;
        mapId = id;
        picture = pic;
      })
      .catch(() => {});
    return () => (gone = true);
  });

  const frame = $derived(picture?.gameFrame ?? null);
  const src = $derived(picture && frame ? pictureUrl("mapview", mapId) : null);
  const zones = $derived(heat ? heat.areas.slice(0, ZONES_SHOWN) : []);
  const total = $derived(heat?.whole?.seconds ?? 0);
  const share = (a: HotArea) => (total > 0 ? Math.round((a.seconds / total) * 100) : 0);
  const perHour = (value: number, a: HotArea) => (value * 3600) / a.seconds;
</script>

<div class="session-heat">
  <div class="head">
    <h3>Where you trained</h3>
    {#if maps && maps.length > 1}
      <Segmented
        size="sm"
        label="Map shown"
        value={heat?.map ?? ""}
        options={maps.map((m) => ({ id: m.map, label: `${splitMapLabel(m.map).name} · ${formatSpan(m.whole?.seconds ?? 0)}` }))}
        onchange={(m) => (shown = m)}
      />
    {/if}
  </div>

  {#if maps == null}
    <p class="quiet">Loading where you stood…</p>
  {:else if !heat}
    <p class="quiet">
      No position data for this session. Sessions saved before Leafline kept where you stood, or played with the minimap hidden, have none.
    </p>
  {:else}
    {#if src && frame && !failed}
      <div
        class="frame"
        style:aspect-ratio="{picture?.width ?? 4} / {picture?.height ?? 3}"
        style:max-width="{(TALLEST * (picture?.width ?? 4)) / (picture?.height ?? 3)}px"
      >
        <img {src} alt="" class:ready={loaded} draggable="false" onload={() => (loaded = true)} onerror={() => (failed = true)} />
        {#if loaded}<MapHeatLayer {heat} {frame} />{/if}
      </div>
    {:else if mapId == null && !mapData.status?.ready}
      <p class="quiet">The map picture shows once the map data has downloaded.</p>
    {:else}
      <p class="quiet">No picture of this map to draw on, so here are the busiest spots.</p>
    {/if}
    <p class="caption">
      <span class="key"><i class="swatch"></i>Light orange for a little time, red for a lot.</span>
      {formatSpan(total)} on {splitMapLabel(heat.map).name}, from your minimap; it stays on this PC.
    </p>
    {#if zones.length > 1}
      <ul class="zones">
        {#each zones as zone, i (i)}
          <li>
            <span class="tabular">Spot {i + 1}</span>
            <span class="tabular muted">{formatSpan(zone.seconds)} · {share(zone)}%</span>
            <span class="tabular rate">
              {#if !zone.enough}Under 10 min: no rates
              {:else if zone.exp > 0}{formatCompact(perHour(zone.exp, zone))} EXP/hr
              {:else if zone.percent > 0}{perHour(zone.percent, zone).toFixed(1)}%/hr
              {:else}—{/if}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  .session-heat {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
    justify-content: space-between;
  }
  h3 {
    margin: 0;
  }
  .frame {
    position: relative;
    overflow: hidden;
    width: 100%;
    border-radius: var(--radius-md);
    background: var(--panel-2, rgba(0, 0, 0, 0.2));
  }
  .frame img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: fill;
    opacity: 0;
    transition: opacity 0.2s ease;
  }
  .frame img.ready {
    opacity: 0.85;
  }
  .quiet {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .caption {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
    margin: 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .key {
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
  .swatch {
    width: 28px;
    height: 8px;
    border-radius: 4px;
    background: linear-gradient(90deg, #ffb54d, #ff2418);
  }
  .zones {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-sm);
  }
  .zones li {
    display: grid;
    grid-template-columns: 5em 1fr auto;
    gap: var(--space-2);
    padding: 3px 0;
    border-bottom: var(--line-w) solid var(--line);
  }
  .zones li:last-child {
    border-bottom: 0;
  }
  .muted {
    color: var(--muted);
  }
  .rate {
    color: var(--exp);
    text-align: right;
  }
</style>
