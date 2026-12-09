<script lang="ts">
  // Comparing where the player trained on a map: the whole map and each zone (a separate hot area
  // on the picture) as buttons, and the picked ones side by side with their time and rates. Two
  // or more zones picked add a row for them together. Rates wait for 10 minutes, as everywhere.
  import { formatCompact, formatSpan } from "$lib/format";
  import { tip } from "$lib/tip.svelte";
  import type { HotArea, MapHeat } from "$lib/types";

  let {
    heat,
    picked = [],
    whole = false,
    onpick,
    onwhole,
    onclear,
  }: {
    heat: MapHeat;
    picked?: number[];
    /** The whole map is in the comparison. */
    whole?: boolean;
    onpick?: (index: number) => void;
    onwhole?: () => void;
    onclear?: () => void;
  } = $props();

  /** The zones offered: the busiest few, as a long tail of tiny ones helps nobody. */
  const SHOWN = 8;
  const ENOUGH = 600;

  type Row = { key: string; name: string; area: Pick<HotArea, "seconds" | "exp" | "kills" | "mesos" | "percent">; note?: string };

  function sum(areas: HotArea[]): Row["area"] {
    const add = (f: (a: HotArea) => number) => areas.reduce((n, a) => n + f(a), 0);
    return { seconds: add((a) => a.seconds), exp: add((a) => a.exp), kills: add((a) => a.kills), mesos: add((a) => a.mesos), percent: add((a) => a.percent) };
  }

  const rows = $derived.by(() => {
    const out: Row[] = [];
    if (whole && heat.whole) out.push({ key: "whole", name: "Whole map", area: heat.whole, note: "Every spot, walking between included" });
    for (const i of [...picked].sort((a, b) => a - b)) {
      const area = heat.areas[i];
      if (area) out.push({ key: `zone${i}`, name: `Zone ${i + 1}`, area });
    }
    if (picked.length >= 2) {
      out.push({ key: "together", name: "Picked zones together", area: sum(picked.map((i) => heat.areas[i]).filter(Boolean)) });
    }
    return out;
  });

  /** One rate's cell: per hour (or per minute for kills), or a dash before 10 minutes. */
  const rate = (value: number, area: Row["area"], per: number) => (area.seconds >= ENOUGH && value > 0 ? (value * per) / area.seconds : null);
  const share = (area: Row["area"]) => (heat.whole?.seconds ? Math.round((area.seconds / heat.whole.seconds) * 100) : null);
  const anyExp = $derived(rows.some((r) => r.area.exp > 0));
</script>

<div class="compare">
  <div class="picks" role="group" aria-label="Compare where you trained">
    <span class="lead">Compare</span>
    {#if heat.whole}
      <button class="pick" class:on={whole} aria-pressed={whole} onclick={onwhole}>Whole map · {formatSpan(heat.whole.seconds)}</button>
    {/if}
    {#each heat.areas.slice(0, SHOWN) as area, i (i)}
      <button
        class="pick zone"
        class:on={picked.includes(i)}
        class:short={!area.enough}
        aria-pressed={picked.includes(i)}
        use:tip={area.enough ? "Click to compare this zone" : "Under 10 minutes here: no rates yet"}
        onclick={() => onpick?.(i)}><b class="tabular">{i + 1}</b> {formatSpan(area.seconds)}</button
      >
    {/each}
    {#if rows.length}
      <button class="clear" onclick={onclear}>Clear</button>
    {/if}
  </div>

  {#if rows.length}
    <table class="tabular">
      <thead>
        <tr>
          <th scope="col"></th>
          <th scope="col">Time</th>
          <th scope="col">{anyExp ? "EXP/hr" : "Level/hr"}</th>
          <th scope="col">Kills/min</th>
          <th scope="col">Mesos/hr</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as row (row.key)}
          {@const xp = anyExp ? rate(row.area.exp, row.area, 3600) : rate(row.area.percent, row.area, 3600)}
          {@const kills = rate(row.area.kills, row.area, 60)}
          {@const mesos = rate(row.area.mesos, row.area, 3600)}
          {@const part = row.key === "whole" ? null : share(row.area)}
          <tr class:together={row.key === "together"}>
            <th scope="row" use:tip={row.note ?? null}>{row.name}</th>
            <td>{formatSpan(row.area.seconds)}{#if part != null}<span class="part"> · {part}%</span>{/if}</td>
            <td>{xp == null ? "—" : anyExp ? formatCompact(xp) : `${xp.toFixed(1)}%`}</td>
            <td>{kills == null ? "—" : kills.toFixed(1)}</td>
            <td>{mesos == null ? "—" : formatCompact(mesos)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if rows.some((r) => r.area.seconds < ENOUGH)}
      <p class="note">— under 10 minutes there: not enough time for a rate.</p>
    {/if}
  {:else}
    <p class="note">Pick the whole map or one or more zones, here or on the picture, to see their rates side by side.</p>
  {/if}
</div>

<style>
  .compare {
    display: grid;
    gap: 6px;
    margin-top: 6px;
    font-size: 12px;
  }
  .picks {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }
  .lead {
    margin-right: 2px;
    color: var(--muted);
  }
  .pick,
  .clear {
    padding: 2px 8px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: transparent;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .pick:hover,
  .clear:hover {
    border-color: color-mix(in srgb, #ff5a2a 60%, var(--border));
  }
  .pick.on {
    border-color: #ff5a2a;
    background: color-mix(in srgb, #ff5a2a 22%, transparent);
  }
  .pick.short:not(.on) {
    color: var(--muted);
  }
  .pick b {
    color: #ff7a45;
  }
  .clear {
    color: var(--muted);
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    padding: 3px 6px;
    text-align: right;
    white-space: nowrap;
  }
  thead th {
    color: var(--muted);
    font-weight: 500;
  }
  tbody th {
    text-align: left;
    font-weight: 600;
  }
  tbody tr {
    border-top: 1px solid var(--border);
  }
  tr.together {
    color: var(--muted);
  }
  .part {
    color: var(--muted);
  }
  .note {
    margin: 0;
    color: var(--muted);
  }
</style>
