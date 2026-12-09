<script lang="ts">
  // Where the player stood on this map, over their saved sessions: the heat from their own minimap,
  // drawn on the map's picture as soft spots about the size of the minimap's own dot, light orange
  // where they spent a little time and bright red where they spent a lot. Each separate hot area
  // (a zone) can be pointed at for its rates and clicked to pick it for comparing; while some are
  // picked, the rest of the heat fades. Placed on the assumption that the game's minimap covers the
  // same ground as the whole map picture. Read from the player's own screen; it stays on their PC.
  import { formatCompact, formatSpan } from "$lib/format";
  import { tip } from "$lib/tip.svelte";
  import type { HeatSpot, HotArea, MapHeat } from "$lib/types";

  let {
    heat,
    crop,
    picked = [],
    onpick,
    players = false,
  }: {
    heat: MapHeat;
    crop: [number, number, number, number];
    /** The zones picked for comparing, by their place in `heat.areas`. */
    picked?: number[];
    /** A zone was clicked: pick it, or put it back. */
    onpick?: (index: number) => void;
    /** Everyone's shared heat rather than the player's own: drawn in cool blues, with no zones. */
    players?: boolean;
  } = $props();

  const GRID = 64;
  /** A spot's width, in cells: a little bigger than the minimap's dot, so neighbours blend. */
  const SPOT = 2.4;
  const [cropLeft, cropTop, cropWidth, cropHeight] = $derived(crop);
  /** A minimap fraction across, as a fraction of the cut picture. */
  const ax = (x: number) => (x - cropLeft) / cropWidth;
  const ay = (y: number) => (y - cropTop) / cropHeight;

  /** Every cell with time: the whole map's, or the zones' alone from a backend without it. */
  const spots = $derived<HeatSpot[]>(heat.whole?.cells ?? heat.areas.flatMap((a) => a.cells));
  /** Which zone each cell is in, by "x,y". */
  const zoneOf = $derived(new Map(heat.areas.flatMap((a, i) => a.cells.map((c) => [`${c.x},${c.y}`, i] as const))));
  const isPicked = (cell: HeatSpot) => {
    const zone = zoneOf.get(`${cell.x},${cell.y}`);
    return zone != null && picked.includes(zone);
  };

  /**
   * Light orange to bright red. The square root lifts the middle, so a platform used for twenty
   * minutes doesn't vanish beside one used for two hours.
   */
  const warmth = (cell: HeatSpot) => Math.sqrt(Math.min(1, Math.max(0, cell.heat)));
  const colour = (h: number) =>
    players ? `color-mix(in oklab, #2f6bff ${Math.round(h * 100)}%, #7fe0ff)` : `color-mix(in oklab, #ff2418 ${Math.round(h * 100)}%, #ffb54d)`;

  const perHour = (value: number, area: HotArea) => (value * 3600) / area.seconds;
</script>

<div class="heat" class:some-picked={picked.length > 0} aria-hidden="true">
  {#each spots as cell (`${cell.x},${cell.y}`)}
    {@const h = warmth(cell)}
    <span
      class="spot"
      class:picked={isPicked(cell)}
      style:left="{ax((cell.x + 0.5) / GRID) * 100}%"
      style:top="{ay((cell.y + 0.5) / GRID) * 100}%"
      style:width="{(SPOT * 100) / GRID / cropWidth}%"
      style:height="{(SPOT * 100) / GRID / cropHeight}%"
      style:--spot={colour(h)}
      style:--strength={0.5 + 0.45 * h}
    ></span>
  {/each}
</div>
{#each players ? [] : heat.areas as area, i (i)}
  {@const at = picked.indexOf(i)}
  <button
    class="area"
    class:short={!area.enough}
    class:picked={at >= 0}
    aria-pressed={at >= 0}
    aria-label="Zone {i + 1}, where you trained {formatSpan(area.seconds)}{at >= 0 ? ', picked to compare' : ''}"
    style:left="{ax(area.left) * 100}%"
    style:top="{ay(area.top) * 100}%"
    style:width="{((area.right - area.left) / cropWidth) * 100}%"
    style:height="{((area.bottom - area.top) / cropHeight) * 100}%"
    use:tip={areaTip}
    onclick={(e) => {
      e.stopPropagation();
      onpick?.(i);
    }}
  >
    {#if at >= 0}<span class="badge tabular">{i + 1}</span>{/if}
  </button>
  {#snippet areaTip()}
    <span class="tip-title">Zone {i + 1} · {formatSpan(area.seconds)}</span>
    {#if area.enough}
      <span class="tip-stats tabular">
        {#if area.exp > 0}<span><b>EXP</b> {formatCompact(perHour(area.exp, area))}/hr</span>{:else if area.percent > 0}<span
            ><b>Level</b> {perHour(area.percent, area).toFixed(1)}%/hr</span
          >{/if}
        {#if area.kills > 0}<span><b>Kills</b> {((area.kills * 60) / area.seconds).toFixed(1)}/min</span>{/if}
        {#if area.mesos > 0}<span><b>Mesos</b> {formatCompact(perHour(area.mesos, area))}/hr</span>{/if}
      </span>
    {:else}
      <span class="tip-sub">Not enough time here yet for rates: they show after 10 minutes.</span>
    {/if}
    <span class="tip-sub">{at >= 0 ? "Click to take it out of the comparison" : "Click to compare it"} · from your minimap, stays on this PC</span>
  {/snippet}
{/each}

<style>
  .heat {
    position: absolute;
    inset: 0;
    pointer-events: none;
    /* A light blur melts neighbouring spots into one patch without spreading them wide. */
    filter: blur(1.5px);
  }
  .spot {
    position: absolute;
    border-radius: 50%;
    transform: translate(-50%, -50%);
    background: radial-gradient(closest-side, var(--spot) 35%, color-mix(in srgb, var(--spot) 55%, transparent) 70%, transparent);
    opacity: var(--strength);
    transition: opacity 0.15s ease;
  }
  /* While zones are picked, the rest of the heat steps back. */
  .some-picked .spot:not(.picked) {
    opacity: calc(var(--strength) * 0.3);
  }
  /* A zone's box: invisible until pointed at or picked. */
  .area {
    position: absolute;
    z-index: 1;
    padding: 0;
    border: 1px dashed transparent;
    border-radius: 4px;
    background: transparent;
    cursor: pointer;
  }
  .area:hover {
    border-color: color-mix(in srgb, #ff5a2a 80%, transparent);
  }
  .area.short:hover {
    border-color: color-mix(in srgb, var(--muted) 70%, transparent);
  }
  .area.picked {
    border: 1.5px solid #ff5a2a;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.55);
  }
  .area:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .badge {
    position: absolute;
    top: -9px;
    left: -9px;
    display: grid;
    place-items: center;
    min-width: 16px;
    height: 16px;
    padding: 0 3px;
    border-radius: 8px;
    background: #ff5a2a;
    color: #fff;
    font-size: 10px;
    font-weight: 700;
    box-shadow: 0 0 0 1.5px rgba(0, 0, 0, 0.6);
  }
</style>
