<script lang="ts">
  // Comparing where the player trained on a map: the whole map, their kept spots and each zone (a
  // separate hot area on the picture) as buttons, and the picked ones side by side with their time
  // and rates. Two or more picked add a row for them together, and can be kept as one named spot,
  // for a loop between platforms. A kept spot can be renamed or split back. Rates wait for 10
  // minutes, as everywhere.
  import { formatCompact, formatSpan } from "$lib/format";
  import { freshName, keepSpot, renameSpot, splitSpot, together, type HeatUnit } from "$lib/heatSpots.svelte";
  import { tip } from "$lib/tip.svelte";
  import type { HotArea, MapHeat } from "$lib/types";

  let {
    heat,
    map,
    units,
    picked = [],
    whole = false,
    onpick,
    onwhole,
    onclear,
    onkept,
  }: {
    heat: MapHeat;
    /** The map's label, where spots are kept. */
    map: string;
    units: HeatUnit[];
    picked?: string[];
    /** The whole map is in the comparison. */
    whole?: boolean;
    onpick?: (key: string) => void;
    onwhole?: () => void;
    onclear?: () => void;
    /** Spots changed: what to pick now. */
    onkept?: (picked: string[]) => void;
  } = $props();

  /** The zones offered: the busiest few, as a long tail of tiny ones helps nobody. Spots always show. */
  const SHOWN = 8;
  const ENOUGH = 600;

  type Row = { key: string; name: string; area: Pick<HotArea, "seconds" | "exp" | "kills" | "mesos" | "percent">; note?: string };

  const offered = $derived([...units.filter((u) => u.spot), ...units.filter((u) => !u.spot).slice(0, SHOWN)]);
  const chosen = $derived(units.filter((u) => picked.includes(u.key)));
  /** The one kept spot picked alone, which can be renamed or split. */
  const lone = $derived(chosen.length === 1 && chosen[0].spot ? chosen[0] : null);

  const rows = $derived.by(() => {
    const out: Row[] = [];
    if (whole && heat.whole) out.push({ key: "whole", name: "Whole map", area: heat.whole, note: "Every spot, walking between included" });
    for (const u of chosen) out.push({ key: u.key, name: u.name, area: u.area });
    if (chosen.length >= 2) out.push({ key: "together", name: "Picked together", area: together(chosen.map((u) => u.area)) });
    return out;
  });

  // Naming: a new spot from what is picked, or a new name for a kept one.
  let naming = $state<"keep" | "rename" | null>(null);
  let name = $state("");
  let field = $state<HTMLInputElement | null>(null);
  $effect(() => {
    if (naming) field?.select();
  });
  $effect(() => {
    // A change of pick or map ends any naming.
    void picked;
    void map;
    naming = null;
  });
  const startKeep = () => {
    name = freshName(map);
    naming = "keep";
  };
  const startRename = () => {
    name = lone?.name ?? "";
    naming = "rename";
  };
  function finish() {
    if (naming === "keep") {
      const key = keepSpot(map, name, chosen);
      naming = null;
      onkept?.([key]);
    } else if (naming === "rename" && lone?.spot) {
      renameSpot(map, lone.spot.id, name);
      naming = null;
    }
  }
  function split() {
    if (!lone?.spot) return;
    const zones = lone.members;
    splitSpot(map, lone.spot.id);
    onkept?.(zones.map((i) => `zone:${i}`));
  }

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
    {#each offered as unit (unit.key)}
      <button
        class="pick"
        class:kept={unit.spot}
        class:on={picked.includes(unit.key)}
        class:short={!unit.area.enough}
        aria-pressed={picked.includes(unit.key)}
        use:tip={!unit.area.enough ? "Under 10 minutes here: no rates yet" : unit.spot ? "Click to compare your spot" : "Click to compare this zone"}
        onclick={() => onpick?.(unit.key)}
        >{#if unit.spot}{unit.name}{:else}<b class="tabular">{unit.zone}</b>{/if} {formatSpan(unit.area.seconds)}</button
      >
    {/each}
    {#if rows.length}
      <button class="clear" onclick={onclear}>Clear</button>
    {/if}
  </div>

  {#if naming}
    <form
      class="naming"
      onsubmit={(e) => {
        e.preventDefault();
        finish();
      }}
    >
      <label for="spot-name">{naming === "keep" ? "Name this spot" : "New name"}</label>
      <input id="spot-name" bind:this={field} bind:value={name} maxlength="40" autocomplete="off" onkeydown={(e) => e.key === "Escape" && (naming = null)} />
      <button type="submit" class="act main">{naming === "keep" ? "Keep" : "Rename"}</button>
      <button type="button" class="act" onclick={() => (naming = null)}>Cancel</button>
    </form>
  {:else if lone}
    <div class="acts">
      <button class="act" onclick={startRename}>Rename</button>
      <button class="act" use:tip={"Show its zones on their own again"} onclick={split}>Split apart</button>
    </div>
  {:else if chosen.length}
    <div class="acts">
      <button
        class="act main"
        use:tip={chosen.length >= 2 ? "Keep these as one training spot, for a loop between platforms: its time and rates add up from every session" : "Keep this zone as a named training spot"}
        onclick={startKeep}>{chosen.length >= 2 ? "Keep as one spot" : "Name this spot"}</button
      >
    </div>
  {/if}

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
    <p class="note">Pick the whole map, a spot or zones, here or on the picture, to see their rates side by side. Zones you loop between can be kept as one spot.</p>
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
  .pick.kept {
    border-style: dashed;
    border-color: color-mix(in srgb, #ffd27a 70%, var(--border));
  }
  .pick.kept.on {
    border-style: solid;
    border-color: #ff5a2a;
  }
  .acts,
  .naming {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .naming label {
    color: var(--muted);
  }
  .naming input {
    width: 14em;
    padding: 2px 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface, transparent);
    color: var(--text);
    font: inherit;
  }
  .naming input:focus {
    border-color: #ff5a2a;
    outline: none;
  }
  .act {
    padding: 2px 10px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: transparent;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .act:hover {
    border-color: color-mix(in srgb, #ff5a2a 60%, var(--border));
  }
  .act.main {
    border-color: #ff5a2a;
    background: color-mix(in srgb, #ff5a2a 22%, transparent);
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
