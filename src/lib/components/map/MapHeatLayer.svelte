<script lang="ts">
  // Where the player stood on this map, over their saved sessions: the heat from their own minimap,
  // drawn on the map's picture, with each separate hot area's own rates on pointing at it. Placed
  // on the assumption that the game's minimap covers the same ground as the whole map picture.
  // Read from the player's own screen; it stays on their PC.
  import { formatCompact, formatSpan } from "$lib/format";
  import { tip } from "$lib/tip.svelte";
  import type { HotArea, MapHeat } from "$lib/types";

  let { heat, crop }: { heat: MapHeat; crop: [number, number, number, number] } = $props();

  const GRID = 32;
  const [cropLeft, cropTop, cropWidth, cropHeight] = $derived(crop);
  /** A minimap fraction across, as a fraction of the cut picture. */
  const ax = (x: number) => (x - cropLeft) / cropWidth;
  const ay = (y: number) => (y - cropTop) / cropHeight;

  const perHour = (value: number, area: HotArea) => (value * 3600) / area.seconds;
</script>

<div class="heat" aria-hidden="true">
  {#each heat.areas as area, i (i)}
    {#each area.cells as cell (`${cell.x},${cell.y}`)}
      <span
        class="cell"
        style:left="{ax(cell.x / GRID) * 100}%"
        style:top="{ay(cell.y / GRID) * 100}%"
        style:width="{100 / GRID / cropWidth}%"
        style:height="{100 / GRID / cropHeight}%"
        style:opacity={0.18 + 0.6 * cell.heat}
      ></span>
    {/each}
  {/each}
</div>
{#each heat.areas as area, i (i)}
  <span
    class="area"
    class:short={!area.enough}
    role="img"
    aria-label="Where you trained: {formatSpan(area.seconds)}"
    style:left="{ax(area.left) * 100}%"
    style:top="{ay(area.top) * 100}%"
    style:width="{((area.right - area.left) / cropWidth) * 100}%"
    style:height="{((area.bottom - area.top) / cropHeight) * 100}%"
    use:tip={areaTip}
  ></span>
  {#snippet areaTip()}
    <span class="tip-title">Where you trained · {formatSpan(area.seconds)}</span>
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
    <span class="tip-sub">From your minimap · stays on this PC</span>
  {/snippet}
{/each}

<style>
  .heat {
    position: absolute;
    inset: 0;
    pointer-events: none;
    mix-blend-mode: screen;
    /* One blur over the whole layer melts the grid into soft patches. */
    filter: blur(6px);
  }
  .cell {
    position: absolute;
    background: var(--warn);
  }
  /* The area's box: invisible until pointed at, so its rates can show. */
  .area {
    position: absolute;
    border: 1px dashed transparent;
    border-radius: 4px;
  }
  .area:hover {
    border-color: color-mix(in srgb, var(--warn) 80%, transparent);
  }
  .area.short:hover {
    border-color: color-mix(in srgb, var(--muted) 70%, transparent);
  }
</style>
