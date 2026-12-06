<script lang="ts">
  // What players have shared for a map or reported for a monster, from the community drop lists.
  // Open to everyone, signed in or not. Kept apart from the wiki's drop list, with its own credit
  // (CC BY-SA). A drop only one or two players have seen shows faded until more agree. A map also
  // shows shared training rates per 5-level band, solo and party apart: a middle value and the range
  // most players fall in, never one exact figure.
  import { ExternalLink, Flag } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import Ref from "$lib/components/Ref.svelte";
  import { DROPS_ATTRIBUTION, type BandRates, type MapItemTotal, type MapTotals, type MonsterItemTotal, type MonsterTotals } from "$lib/communityDrops";
  import { community, loadMine, mapTotals, monsterTotals } from "$lib/communityShare.svelte";
  import { formatCompact, formatNumber } from "$lib/format";
  import { tip } from "$lib/tip.svelte";
  import type { MonsterDrops } from "$lib/types";

  import ReportPicker from "./ReportPicker.svelte";

  let {
    kind,
    id,
    name,
    drops = null,
  }: {
    kind: "map" | "monster";
    id: number;
    name: string;
    /** A monster's known drops, offered first when reporting. */
    drops?: MonsterDrops | null;
  } = $props();

  let totals = $state<MapTotals | MonsterTotals | null | undefined>(undefined);
  let names = $state<Record<number, string>>({});
  let reporting = $state(false);
  let known = $state<{ id: number; name: string }[]>([]);

  $effect(() => {
    const which = id;
    totals = undefined;
    reporting = false;
    const ask = kind === "map" ? mapTotals(which) : monsterTotals(which);
    void ask.then(async (found) => {
      if (which !== id) return;
      totals = found;
      const missing = (found?.items ?? []).map((i) => i.itemId).filter((i) => !(i in names));
      const records = await Promise.all(missing.map((i) => backend.itemRecord(i).catch(() => null)));
      records.forEach((r, n) => r && (names[missing[n]] = r.name));
    });
  });

  $effect(() => {
    if (community.token) void loadMine();
  });

  const items = $derived<(MapItemTotal | MonsterItemTotal)[]>(totals?.items ?? []);
  const mapHead = $derived(totals?.kind === "map" ? totals : null);
  const rates = $derived<BandRates[]>(mapHead?.rates ?? []);

  const bandName = (b: BandRates) => `Lv ${b.levelBand}–${b.levelBand === 1 ? 4 : b.levelBand + 4}`;
  const range = (s: { low: number; high: number }, f = formatCompact) => `${f(s.low)}–${f(s.high)}`;

  function line(item: MapItemTotal | MonsterItemTotal): string {
    const players = `${item.reporters} ${item.reporters === 1 ? "player" : "players"}`;
    if (!("seenPercent" in item)) return players;
    const parts = [`in ${Math.round(item.seenPercent)}% of sessions`];
    if (item.perKills != null) parts.push(`about 1 per ${formatNumber(Math.round(item.perKills))} kills`);
    parts.push(players);
    return parts.join(" · ");
  }

  async function openReport() {
    reporting = !reporting;
    if (!reporting || !drops) return;
    // The monster's known drops first: their IDs come from an item search by name.
    const list = drops.drops.filter((d) => d.category !== "meso").slice(0, 12);
    const found = await Promise.all(
      list.map((d) =>
        backend
          .searchItems({ text: d.item, kind: null, slot: null, class: null, levelMin: null, levelMax: null, sort: null, mine: false, stat: null, chance: null, offset: 0 }, null, null)
          .then((page) => page.items.find((i) => i.name.toLowerCase() === d.item.toLowerCase()) ?? null)
          .catch(() => null),
      ),
    );
    known = found.filter((i) => i != null).map((i) => ({ id: i.id, name: i.name }));
  }
</script>

<div class="community">
  {#if totals === undefined}
    <p class="note">Loading…</p>
  {:else if totals === null}
    <p class="note">The community lists can't be reached right now.</p>
  {:else if !items.length && !rates.length}
    <p class="note">{kind === "map" ? "Nobody has shared drops from this map yet." : "Nobody has reported drops for this monster yet."}</p>
  {:else}
    {#if mapHead?.sessions}
      <p class="note">
        From {formatNumber(mapHead.sessions)} shared {mapHead.sessions === 1 ? "session" : "sessions"}{#if mapHead.reporters}{" "}by
          {formatNumber(mapHead.reporters)} {mapHead.reporters === 1 ? "player" : "players"}{/if}.
      </p>
    {/if}
    <ul>
      {#each items as item (item.itemId)}
        <li class:reported={item.status === "reported"}>
          <Ref kind="item" id={item.itemId} name={names[item.itemId] ?? `Item ${item.itemId}`} />
          {#if item.status === "reported"}
            <span class="badge" use:tip={"Seen by too few players to be sure yet"}>reported</span>
          {:else if !item.inDropTable}
            <span class="badge" use:tip={"Players agree on it, but the wiki's drop list doesn't have it"}>not on the wiki</span>
          {/if}
          <span class="stat tabular">{line(item)}</span>
        </li>
      {/each}
    </ul>
    {#if rates.length}
      <div class="rates">
        <span class="rates-head">Training here</span>
        <table class="tabular">
          <thead>
            <tr><th></th><th>EXP/hr</th><th>Kills/hr</th><th>Mesos/hr</th><th>Mesos/kill</th></tr>
          </thead>
          <tbody>
            {#each rates as band (`${band.levelBand}:${band.party}`)}
              <tr>
                <th scope="row">
                  {bandName(band)}
                  <span class="sub">{band.party ? "party" : "solo"} · {band.reporters} players</span>
                </th>
                <td>{formatCompact(band.expPerHour.mid)}<span class="sub" use:tip={`Most players: ${range(band.expPerHour)}`}>{range(band.expPerHour)}</span></td>
                <td>
                  {#if band.killsPerHour}{formatNumber(band.killsPerHour.mid)}<span class="sub" use:tip={`Most players: ${range(band.killsPerHour, formatNumber)}`}>{range(band.killsPerHour, formatNumber)}</span>{:else}<span class="sub">—</span>{/if}
                </td>
                <td>{formatCompact(band.mesosPerHour.mid)}<span class="sub" use:tip={`Most players: ${range(band.mesosPerHour)}`}>{range(band.mesosPerHour)}</span></td>
                <td>
                  {#if band.mesosPerKill}{formatNumber(band.mesosPerKill.overall)}<span class="sub" use:tip={`Most players: ${range(band.mesosPerKill.sessions, formatNumber)}`}>{range(band.mesosPerKill.sessions, formatNumber)}</span>{:else}<span class="sub">—</span>{/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
        <p class="note">The middle of shared sessions, with the range most players fall in under it. Quest EXP is never counted. Kills and mesos a kill are solo play only.</p>
      </div>
    {/if}
  {/if}

  {#if kind === "monster" && community.token}
    <button class="btn report" aria-expanded={reporting} onclick={openReport}><Flag size={12} />Report a drop</button>
    {#if reporting}
      <ReportPicker pick="item" monster={{ id, name }} first={known} onclose={() => (reporting = false)} />
    {/if}
  {/if}

  <p class="credit">
    {DROPS_ATTRIBUTION}.
    <button class="out" onclick={() => backend.openLink("https://creativecommons.org/licenses/by-sa/4.0/")}><ExternalLink size={11} />Licence</button>
  </p>
</div>

<style>
  .community {
    display: flex;
    flex-direction: column;
    gap: var(--space-1-5);
  }

  ul {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--space-2);
    padding: var(--space-1) 0;
    border-top: 1px solid var(--border);
  }

  li:first-child {
    border-top: 0;
  }

  li.reported {
    opacity: 0.55;
  }

  .stat {
    margin-left: auto;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .note,
  .credit {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .credit {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
    color: var(--faint);
  }

  .out {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
  }

  .out:hover {
    color: var(--text);
  }

  .report {
    align-self: flex-start;
  }

  .rates {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin-top: var(--space-1);
    overflow-x: auto;
  }

  .rates-head {
    color: var(--text);
    font-size: var(--text-sm);
  }

  table {
    border-collapse: collapse;
    font-size: var(--text-sm);
  }

  th,
  td {
    padding: var(--space-1) var(--space-2) var(--space-1) 0;
    border-top: 1px solid var(--border);
    text-align: left;
    vertical-align: top;
    white-space: nowrap;
  }

  thead th {
    border-top: 0;
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: normal;
  }

  tbody th {
    font-weight: normal;
  }

  .sub {
    display: block;
    color: var(--faint);
    font-size: var(--text-xs);
  }
</style>
