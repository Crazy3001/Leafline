<script lang="ts">
  // The loot one session picked up, as the game's Pickup Log showed it: each item and how many,
  // with what they are worth (the player's own price when they logged one, else the NPC price),
  // and the mesos picked up. A line Leafline couldn't read is left out, so the totals can come out
  // short but never over.
  import { ChevronRight } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import PickupWhere from "$lib/components/PickupWhere.svelte";
  import CommunityOffer from "$lib/components/community/CommunityOffer.svelte";
  import ReportPicker from "$lib/components/community/ReportPicker.svelte";
  import { community } from "$lib/communityShare.svelte";
  import { mapMonsters } from "$lib/pickupSource.svelte";
  import Ref from "$lib/components/Ref.svelte";
  import { formatCompact, formatDuration, formatNumber, formatTimeOfDay } from "$lib/format";
  import { lootPerHour, lootValue, valued, wantPrices } from "$lib/loot.svelte";
  import { tip } from "$lib/tip.svelte";
  import type { LootSummary, SessionLoot } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";

  let {
    loot,
    collapsible = true,
    reading = false,
    preview = false,
  }: {
    loot: LootSummary | SessionLoot | null | undefined;
    /** Folds behind a one-line summary, as on the Train tab. */
    collapsible?: boolean;
    /** Live reading is on, so an unseen log is worth a word. */
    reading?: boolean;
    /** Folded, still shows the mesos picked up and the items worth most. */
    preview?: boolean;
  } = $props();

  const OPEN_KEY = "leafline.train.lootOpen";
  let opened = $state(stored() === "true");
  const open = $derived(!collapsible || opened);
  let exported = $state<string | null>(null);

  function stored() {
    try {
      return localStorage.getItem(OPEN_KEY);
    } catch {
      return null;
    }
  }

  function toggle() {
    opened = !opened;
    try {
      localStorage.setItem(OPEN_KEY, String(opened));
    } catch {
      // A convenience only.
    }
  }

  const seen = $derived(loot != null && ("watched" in loot ? loot.watched : true));
  const items = $derived(loot?.items ?? []);
  $effect(() => wantPrices(items));
  const rows = $derived(valued(items));
  const worth = $derived(lootValue(items));
  // Live loot rates leave out what was picked up while the clock stood still (town, a break).
  const perHour = $derived(loot ? lootPerHour("rateItems" in loot ? (loot.rateItems ?? items) : items, loot.seconds) : null);
  const priced = $derived(rows.filter((r) => r.total != null).length);
  const TOP = 4;
  const best = $derived([...rows].sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || b.count - a.count).slice(0, TOP));
  const glance = $derived(preview && !open && seen && (rows.length > 0 || (loot?.mesos ?? 0) > 0));
  const missed = $derived((loot?.unread ?? 0) + (loot?.unnamed ?? 0));
  /** Each item picked up, newest first: when, where and likely from what. Live sessions only. */
  const recent = $derived(loot && "recent" in loot ? (loot.recent ?? []) : []);
  const FEW = 8;
  let allRecent = $state(false);
  /** The pickup whose "Which monster?" is open, and that map's monsters once looked up. */
  let asking = $state<string | null>(null);
  let askPlace = $state<{ mapId: number; mobs: { id: number; name: string }[] } | null | undefined>(undefined);
  const entryKey = (entry: { at: number; id: number; map: string | null }) => `${entry.at}:${entry.id}:${entry.map}`;
  function ask(entry: { at: number; id: number; map: string | null }) {
    const key = entryKey(entry);
    if (asking === key) {
      asking = null;
      return;
    }
    asking = key;
    askPlace = undefined;
    if (entry.map) void mapMonsters(entry.map).then((found) => asking === key && (askPlace = found));
  }
  const shownRecent = $derived(allRecent ? recent : recent.slice(0, FEW));

  async function exportCsv() {
    exported = null;
    try {
      const count = await backend.exportCsv("loot");
      if (count != null) exported = `${formatNumber(count)} row${count === 1 ? "" : "s"} saved.`;
    } catch (e) {
      exported = String(e);
    }
  }
</script>

<div class="loot">
  {#if collapsible}
    <button class="head" aria-expanded={open} onclick={toggle}>
      <span class="chevron" class:open><ChevronRight size={12} /></span>
      <span class="title">Loot</span>
      <span class="grow"></span>
      {#if seen && perHour != null}
        <span class="sum tabular">{formatCompact(perHour)} <span class="muted">mesos / hr in items</span></span>
      {:else if seen}
        <span class="muted">{items.length ? `${items.length} kind${items.length === 1 ? "" : "s"}` : "Nothing yet"}</span>
      {:else}
        <span class="muted">{reading ? "Pick something up to start" : "Counted while reading"}</span>
      {/if}
    </button>
  {/if}

  {#if glance}
    <ul class="glance tabular">
      <li><span>Mesos picked up</span><strong>{formatNumber(loot?.mesos ?? 0)}</strong></li>
      {#each best as row (row.id)}
        <li>
          <span class="what"><Ref kind="item" id={row.id} name={row.name} /><span class="muted">×{formatNumber(row.count)}</span></span>
          <span class:muted={row.total == null}>{row.total != null ? formatNumber(row.total) : "unpriced"}</span>
        </li>
      {/each}
    </ul>
    {#if rows.length > TOP}<button type="button" class="link all" onclick={toggle}>All {rows.length} items</button>{/if}
  {/if}

  {#if open}
    <div class="body">
      {#if !seen}
        <p class="muted">
          {#if reading}
            Leafline counts loot from the lines at the bottom right of the game that say what you picked up. It hasn't
            seen them yet: pick something up and they show.
          {:else}
            Loot is counted from the game's Pickup Log while live reading is on.
          {/if}
        </p>
      {:else}
        <div class="totals tabular">
          <span><span class="muted">Mesos picked up</span> <strong>{formatNumber(loot?.mesos ?? 0)}</strong></span>
          <span
            ><span class="muted">Items worth</span>
            <strong>{formatNumber(worth)}</strong>{#if priced < rows.length}<span class="muted">
                · {rows.length - priced} unpriced</span
              >{/if}</span
          >
        </div>
        {#if rows.length}
          <table>
            <thead><tr><th>Item</th><th>Count</th><th>Each</th><th>Worth</th></tr></thead>
            <tbody>
              {#each rows as row (row.id)}
                <tr>
                  <td><Ref kind="item" id={row.id} name={row.name} /></td>
                  <td class="tabular">{formatNumber(row.count)}</td>
                  <td class="tabular" class:own={row.source === "own"}>
                    {#if row.each != null}
                      <span use:tip={row.source === "own" ? "The middle of the prices you logged" : "What an NPC pays, going by the item data"}
                        >{formatNumber(row.each)}</span
                      >
                    {:else}
                      <span class="muted">—</span>
                    {/if}
                  </td>
                  <td class="tabular">{row.total != null ? formatNumber(row.total) : "—"}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <p class="muted">No items picked up yet.</p>
        {/if}
        {#if recent.length}
          <div class="recent">
            <CommunityOffer />
            <h4>Picked up</h4>
            <ul>
              {#each shownRecent as entry (`${entry.at}:${entry.id}:${entry.map}`)}
                <li>
                  <span class="when tabular">{formatTimeOfDay(entry.at)}</span>
                  <span class="what">
                    <span class="item"><Ref kind="item" id={entry.id} name={entry.name} />{#if entry.count > 1}<span class="count tabular">×{formatNumber(entry.count)}</span>{/if}</span>
                    {#if entry.map}<PickupWhere {entry} time={false} />{/if}
                    {#if asking === entryKey(entry)}
                      <ReportPicker
                        pick="monster"
                        item={{ id: entry.id, name: entry.name }}
                        mapId={askPlace?.mapId ?? null}
                        first={askPlace?.mobs.map((m) => ({ id: m.id, name: m.name })) ?? []}
                        search={false}
                        loading={askPlace === undefined}
                        onclose={() => (asking = null)}
                      />
                    {/if}
                  </span>
                  {#if community.token && entry.map}
                    <button type="button" class="link which" aria-expanded={asking === entryKey(entry)} onclick={() => ask(entry)}>Which monster?</button>
                  {/if}
                </li>
              {/each}
            </ul>
            {#if recent.length > FEW}
              <button type="button" class="link" onclick={() => (allRecent = !allRecent)}
                >{allRecent ? "Show fewer" : `Show all ${recent.length}`}</button
              >
            {/if}
          </div>
        {/if}
        <p class="small muted">
          Over {formatDuration(loot?.seconds ?? 0)} of play.{#if missed > 0}
            {missed} line{missed === 1 ? "" : "s"} couldn't be read or named and {missed === 1 ? "isn't" : "aren't"} counted.{/if}
          Items are worth your own logged price, else the NPC price.
        </p>
        {#if !collapsible}
          <div class="actions">
            <Button variant="ghost" size="sm" onclick={exportCsv}>Export loot CSV</Button>
            {#if exported}<span class="muted small">{exported}</span>{/if}
          </div>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  .loot {
    display: flex;
    flex-direction: column;
    gap: var(--space-1-5);
  }

  .glance {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0 0 0 var(--space-4);
    list-style: none;
    font-size: var(--text-md);
  }

  .glance li {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-1) 0;
    border-top: 1px solid var(--border);
  }

  .glance .what {
    display: inline-flex;
    flex-direction: row;
    align-items: baseline;
    gap: var(--space-1-5);
    min-width: 0;
  }

  .all {
    align-self: flex-start;
    margin-left: var(--space-4);
  }

  .head {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    width: 100%;
    padding: var(--space-1) 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-md);
    text-align: left;
    cursor: pointer;
  }

  .head:hover .title {
    color: var(--accent-text-strong);
  }

  .title {
    font-weight: var(--weight-strong);
  }

  .chevron {
    display: inline-grid;
    color: var(--faint);
    transition: transform 0.12s ease;
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  .grow {
    flex: 1;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .muted {
    color: var(--muted);
  }

  p {
    margin: 0;
    font-size: var(--text-md);
  }

  .small {
    font-size: var(--text-xs);
  }

  .totals {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--text-md);
  }

  .totals strong {
    font-weight: var(--weight-strong);
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-md);
  }

  th {
    padding: 0 0 var(--space-1);
    font-size: var(--text-xs);
    font-weight: var(--weight-body);
    color: var(--faint);
    text-align: right;
  }

  td {
    padding: var(--space-0-5) 0;
    border-top: 1px solid var(--border);
    text-align: right;
  }

  th:first-child,
  td:first-child {
    text-align: left;
  }

  td.own {
    color: var(--accent-text-strong);
  }

  .recent {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .recent h4 {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-body);
    color: var(--faint);
  }

  .recent ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .recent li {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    padding: var(--space-0-5) 0;
    border-top: 1px solid var(--border);
    font-size: var(--text-md);
  }

  .which {
    flex: none;
    margin-left: auto;
    font-size: var(--text-xs);
  }

  .what {
    flex: 1;
  }

  .when {
    flex: none;
    min-width: 5.5em;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .what {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .item {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }

  .count {
    color: var(--muted);
  }

  .link {
    align-self: flex-start;
    padding: 2px 0;
    border: 0;
    background: none;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-xs);
    cursor: pointer;
  }

  .link:hover {
    text-decoration: underline;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
</style>
