<script lang="ts">
  // Where the player stood on this map, over their saved sessions: the heat from their own minimap,
  // drawn on the map's picture as soft spots about the size of the player, light orange
  // where they spent a little time and bright red where they spent a lot. Each separate hot area
  // (a zone) can be pointed at for its rates and clicked to pick it for comparing; while some are
  // picked, the rest of the heat fades. A training spot the player kept (several zones as one) has
  // one named outline around all its zones. Kept in squares of the game's own pixels, so it lines up
  // with the picture on every map. Read from the player's own screen; it stays on their PC.
  import { formatCompact, formatSpan } from "$lib/format";
  import { tip } from "$lib/tip.svelte";
  import type { HeatUnit } from "$lib/heatSpots.svelte";
  import type { HeatSpot, HotArea, MapHeat } from "$lib/types";

  let {
    heat,
    frame,
    units = [],
    picked = [],
    onpick,
    players = false,
  }: {
    heat: MapHeat;
    /** The picture's shown part in game pixels: left, top, width, height. */
    frame: [number, number, number, number];
    /** What can be picked: the player's spots and the zones in none. */
    units?: HeatUnit[];
    /** The spots and zones picked for comparing, by key. */
    picked?: string[];
    /** A spot or zone was clicked: pick it, or put it back. */
    onpick?: (key: string) => void;
    /** Everyone's shared heat rather than the player's own: drawn in cool blues, with no zones. */
    players?: boolean;
  } = $props();

  /** A heat square's side in game pixels, the same on every map. */
  const SQUARE = 32;
  /** A spot's width in game pixels: about a character's, a little over two squares, so neighbours blend. */
  const SPOT = 72;
  const [frameLeft, frameTop, frameWidth, frameHeight] = $derived(frame);
  /** A game pixel, as a fraction of the shown picture. */
  const ax = (x: number) => (x - frameLeft) / frameWidth;
  const ay = (y: number) => (y - frameTop) / frameHeight;

  /** Every cell with time: the whole map's, or the zones' alone from a backend without it. */
  const spots = $derived<HeatSpot[]>(heat.whole?.cells ?? heat.areas.flatMap((a) => a.cells));
  /** Which spot or zone each cell is in, by "x,y". */
  const unitOf = $derived(new Map(units.flatMap((u) => u.members.flatMap((i) => heat.areas[i]?.cells.map((c) => [`${c.x},${c.y}`, u.key] as const) ?? []))));
  const isPicked = (cell: HeatSpot) => {
    const unit = unitOf.get(`${cell.x},${cell.y}`);
    return unit != null && picked.includes(unit);
  };
  /** A box a little bigger than its zones, so a spot's outline sits around theirs. */
  const PAD = 10;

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
      style:left="{ax((cell.x + 0.5) * SQUARE) * 100}%"
      style:top="{ay((cell.y + 0.5) * SQUARE) * 100}%"
      style:width="{(SPOT * 100) / frameWidth}%"
      style:height="{(SPOT * 100) / frameHeight}%"
      style:--spot={colour(h)}
      style:--strength={0.5 + 0.45 * h}
    ></span>
  {/each}
</div>
{#each players ? [] : units as unit (unit.key)}
  {@const area = unit.area}
  {@const on = picked.includes(unit.key)}
  {@const pad = unit.spot ? PAD : 0}
  <button
    class="area"
    class:spot-box={unit.spot}
    class:short={!area.enough}
    class:picked={on}
    aria-pressed={on}
    aria-label="{unit.name}, where you trained {formatSpan(area.seconds)}{on ? ', picked to compare' : ''}"
    style:left="{ax(area.left - pad) * 100}%"
    style:top="{ay(area.top - pad) * 100}%"
    style:width="{((area.right - area.left + 2 * pad) / frameWidth) * 100}%"
    style:height="{((area.bottom - area.top + 2 * pad) / frameHeight) * 100}%"
    use:tip={areaTip}
    onclick={(e) => {
      e.stopPropagation();
      onpick?.(unit.key);
    }}
  >
    {#if unit.spot}<span class="name">{unit.name}</span>{:else if on}<span class="badge tabular">{unit.zone}</span>{/if}
  </button>
  {#snippet areaTip()}
    <span class="tip-title">{unit.name} · {formatSpan(area.seconds)}</span>
    {#if unit.spot}<span class="tip-sub">Your spot: {unit.members.length === 1 ? "one zone" : `${unit.members.length} zones together`}</span>{/if}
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
    <span class="tip-sub">{on ? "Click to take it out of the comparison" : "Click to compare it"} · from your minimap, stays on this PC</span>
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
  /* A kept spot: always outlined and named, as the player made it; it lies under the zones' own boxes. */
  .area.spot-box {
    z-index: 0;
    border: 1.5px dashed color-mix(in srgb, #ffd27a 75%, transparent);
    border-radius: 8px;
  }
  .area.spot-box:hover {
    border-color: #ffd27a;
  }
  .area.spot-box.picked {
    border: 2px solid #ff5a2a;
  }
  .name {
    position: absolute;
    bottom: calc(100% + 2px);
    left: 4px;
    max-width: 16em;
    overflow: hidden;
    padding: 0 6px;
    border-radius: 8px;
    background: rgba(20, 16, 12, 0.78);
    color: #ffe2a8;
    font-size: 10px;
    font-weight: 600;
    line-height: 16px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .picked .name {
    background: #ff5a2a;
    color: #fff;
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
