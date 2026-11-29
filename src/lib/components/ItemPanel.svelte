<script lang="ts">
  // The Items half of the Lookup tab: the last item check, and a search of every item in the map
  // data. Search needs nothing from the game, so it works with live reading off.
  import { clipped } from "$lib/tip.svelte";
  import { ArrowLeft, LoaderCircle } from "@lucide/svelte";
  import { FilterBoxState } from "$lib/filterbox.svelte";
  import { untrack } from "svelte";

  import Card from "./Card.svelte";
  import ItemCard from "./ItemCard.svelte";
  import FilterBox from "./lookup/FilterBox.svelte";
  import GearFinder from "./lookup/GearFinder.svelte";
  import KindTabs from "./lookup/KindTabs.svelte";
  import LookupSplit from "./lookup/LookupSplit.svelte";
  import SearchBar from "./lookup/SearchBar.svelte";
  import Chips from "./lookup/Chips.svelte";
  import MapDataPanel from "./map/MapDataPanel.svelte";
  import TrackedItems from "./item/TrackedItems.svelte";
  import BagCheck from "./item/BagCheck.svelte";
  import { backend } from "$lib/api";
  import Pic from "$lib/ui/Pic.svelte";
  import { JOBS, blankQuery, gearView, gives, itemSlot, itemView, lastLine, watchItems, wearers } from "$lib/items.svelte";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import { live } from "$lib/readings.svelte";
  import { display, hotkey } from "$lib/settings.svelte";
  import type { ItemFilters, ItemKind, ItemPage, ItemRecord, ItemTooltip, MapReading } from "$lib/types";

  let {
    tooltips,
    level = null,
    character = null,
    job = null,
    map = null,
    pinned = false,
    inventoryInDesk = false,
  }: {
    tooltips: ItemTooltip[];
    level?: number | null;
    character?: string | null;
    /** The job the HUD shows. */
    job?: string | null;
    map?: MapReading | null;
    pinned?: boolean;
    inventoryInDesk?: boolean;
  } = $props();

  const KINDS: { id: ItemKind | null; label: string }[] = [
    { id: null, label: "All" },
    { id: "equip", label: "Equip" },
    { id: "use", label: "Use" },
    { id: "scroll", label: "Scrolls" },
    { id: "setup", label: "Set-up" },
    { id: "etc", label: "Etc" },
  ];
  const SORTS = ["Attack", "Magic", "STR", "DEX", "INT", "LUK", "Weapon Def.", "Magic Def."];
  /** Long enough to skip the keys between letters, short enough to feel immediate. */
  const SEARCH_DELAY = 120;

  watchItems();
  watchMapData();

  const ready = $derived(mapData.status?.ready ?? false);
  const query = $derived(itemView.query);

  let filters = $state<ItemFilters | null>(null);
  const filterBox = new FilterBoxState("items");
  let page = $state<ItemPage | null>(null);
  let searching = $state(false);
  let record = $state<ItemRecord | null>(null);
  /** The item check was put away with Back; the next read from the hotkey brings it back. */
  let checkClosed = $state(false);
  let opened = untrack(() => itemView.readOpen);

  $effect(() => {
    const request = itemView.readOpen;
    const read = live.itemRead;
    if (request !== opened || read?.found) checkClosed = false;
    opened = request;
  });

  const checks = $derived(checkClosed ? [] : tooltips);

  const narrowed = $derived(
    [query.slot, query.class, query.levelMin, query.levelMax, query.sort, query.mine || null, query.stat, query.chance].filter(
      (v) => v != null,
    ).length,
  );
  const browsing = $derived(query.text.trim() !== "" || query.kind != null || narrowed > 0);
  /** Equipment is shown for the character until they search by name or ask for everything. */
  const finding = $derived(query.kind === "equip" && gearView.forMe && query.text.trim() === "");
  const equipment = $derived(query.kind == null || query.kind === "equip");
  const slotted = $derived(equipment || query.kind === "scroll");
  const asked = $derived(JSON.stringify([query, level, character]));

  $effect(() => {
    void mapData.status?.dataUpdatedAt;
    if (ready) backend.itemFilters().then((f) => (filters = f));
  });

  // Follows the query alone: every live reading brings new objects with the same content.
  $effect(() => {
    const key = asked;
    if (!browsing || finding || !ready) {
      page = null;
      return;
    }
    searching = true;
    const timer = setTimeout(() => {
      untrack(() => backend.searchItems({ ...query, offset: 0 }, level, character))
        .then((result) => {
          if (key === asked) page = result;
        })
        .finally(() => {
          if (key === asked) searching = false;
        });
    }, SEARCH_DELAY);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    const id = itemView.id;
    record = null;
    if (id != null) {
      backend.itemRecord(id).then((found) => {
        if (itemView.id === id) record = found;
      });
    }
  });

  async function more() {
    if (!page) return;
    const key = asked;
    const next = await backend.searchItems({ ...query, offset: page.items.length }, level, character);
    if (key === asked && page) page.items.push(...next.items);
  }

  function setQuery(change: Partial<typeof query>) {
    // What a scroll raises depends on what it goes on, so a new slot starts the stat over.
    if ("slot" in change && !("stat" in change)) change = { ...change, stat: null };
    itemView.query = { ...itemView.query, ...change, offset: 0 };
    itemView.id = null;
  }

  function clear() {
    itemView.query = blankQuery();
    itemView.id = null;
  }

  const number = (value: string) => (value === "" ? null : Math.max(0, Math.floor(Number(value) || 0)));

  /** What a row says under the name. */
  function line(item: ItemRecord) {
    if (item.kind === "equip") {
      const parts = [item.weaponType ?? item.slot, item.reqLevel ? `Lv ${item.reqLevel}` : null, wearers(item), gives(item)];
      return parts.filter(Boolean).join(" · ");
    }
    if (item.scroll) return lastLine(item).replace("Success rate: ", "");
    return lastLine(item) || itemSlot(item);
  }

  /** The chips under a kind other than equipment: what scrolls go on, or the other kinds' groups. */
  function groupsOf(kind: Exclude<ItemKind, "equip">): string[] {
    if (!filters) return [];
    const groups = { scroll: filters.scrollSlots, use: filters.useGroups, setup: filters.setupGroups, etc: filters.etcGroups };
    return groups[kind];
  }

  const gender = (item: ItemRecord) => (item.gender ? item.gender[0].toUpperCase() : null);
</script>

{#if !ready}
  {#each tooltips as item, i}
    <ItemCard {item} title={i === 0 ? "Item check" : "Compared item"} plain={pinned && i === 0} />
  {/each}
  <Card title="Item search" plain={pinned}>
    <p class="lead">Search every item once the map data is downloaded.</p>
    <MapDataPanel compact />
  </Card>
{:else}
  <div class="controls" class:pinned>
  <SearchBar
    value={query.text}
    placeholder="Search items"
    label="Search items"
    {narrowed}
    bind:filters={filterBox.open}
    filterable={!finding}
    clearable={browsing || itemView.id != null}
    oninput={(text) => setQuery({ text })}
    onclear={clear}
  />

  {#if itemView.id == null}
    <KindTabs label="Kind of item" options={KINDS} value={query.kind} onselect={(kind) => setQuery({ kind, slot: null, chance: null })} />
    {#if query.kind === "equip" && !finding}
      <button class="for-me" onclick={() => (gearView.forMe = true)}>Show only gear for me</button>
      <Chips label="Slot" options={filters?.slots ?? []} value={query.slot} onselect={(slot) => setQuery({ slot })} />
    {:else if query.kind != null && query.kind !== "equip"}
      <Chips
        label={query.kind === "scroll" ? "Goes on" : "Group"}
        caption={query.kind === "scroll" ? "On" : null}
        options={groupsOf(query.kind)}
        value={query.slot}
        onselect={(slot) => setQuery({ slot })}
      />
      {#if query.kind === "scroll"}
        <Chips label="Chance" caption="Chance" options={filters?.scrollChances ?? []} value={query.chance} onselect={(chance) => setQuery({ chance })} />
        {#if query.slot}
          <Chips
            label="Raises"
            caption="Raises"
            options={filters?.scrollStats[query.slot] ?? []}
            value={query.stat}
            onselect={(stat) => setQuery({ stat })}
          />
        {/if}
      {/if}
    {/if}
  {/if}

  {#if filterBox.open && !finding}
    <FilterBox>
      {#if slotted}
        <label>
          <span>Slot</span>
          <select value={query.slot ?? ""} onchange={(e) => setQuery({ slot: e.currentTarget.value || null })}>
            <option value="">Any</option>
            {#each filters?.slots ?? [] as slot (slot)}<option value={slot}>{slot}</option>{/each}
            <optgroup label="Weapon type">
              {#each filters?.weapons ?? [] as weapon (weapon)}<option value={weapon}>{weapon}</option>{/each}
            </optgroup>
          </select>
        </label>
      {/if}
      {#if equipment}
        <label>
          <span>Job</span>
          <select value={query.class ?? ""} onchange={(e) => setQuery({ class: e.currentTarget.value || null })}>
            <option value="">Any</option>
            {#each JOBS as job (job)}<option value={job}>{job}</option>{/each}
          </select>
        </label>
        <div class="levels">
          <span>Level</span>
          <input class="tabular" type="number" min="0" placeholder="any" aria-label="Lowest level" value={query.levelMin ?? ""} oninput={(e) => setQuery({ levelMin: number(e.currentTarget.value) })} />
          <span class="to">to</span>
          <input class="tabular" type="number" min="0" placeholder="any" aria-label="Highest level" value={query.levelMax ?? ""} oninput={(e) => setQuery({ levelMax: number(e.currentTarget.value) })} />
        </div>
        <label class="check">
          <input type="checkbox" checked={query.mine} onchange={(e) => setQuery({ mine: e.currentTarget.checked })} />
          <span>Only what my build can wear now</span>
        </label>
      {/if}
      <label>
        <span>Sort</span>
        <select value={query.sort ?? ""} onchange={(e) => setQuery({ sort: e.currentTarget.value || null })}>
          <option value="">{equipment ? "Level" : "Best match"}</option>
          <option value="name">Name</option>
          {#if equipment}
            {#each SORTS as label (label)}<option value={label}>Highest {label}</option>{/each}
          {/if}
        </select>
      </label>
    </FilterBox>
  {/if}
  </div>

  {#if browsing}
    <LookupSplit open={itemView.id != null} onback={() => (itemView.id = null)} {pinned}>
      {#snippet detail()}
        {#if record}<ItemCard item={null} {record} {map} plain={pinned} />{/if}
      {/snippet}
      {#snippet empty()}<p class="pick">Pick an item to see it here.</p>{/snippet}
      {#snippet list()}
    {#if finding}
    <div class="list" class:pinned>
      <GearFinder {level} {character} {job} slots={filters?.slots ?? []} slot={query.slot} onslot={(slot) => setQuery({ slot })} />
    </div>
    {:else}
    <div class="list" class:pinned>
    {#if page}
      {#if page.closest}<p class="quiet">Nothing by that name. The closest:</p>{/if}
      {#if page.items.length}
        <p class="count tabular">{page.total.toLocaleString()} {page.total === 1 ? "item" : "items"}</p>
        <ul class="results">
          {#each page.items as item (item.id)}
            <li>
              <button class="nav-row" class:on={itemView.id === item.id} aria-current={itemView.id === item.id} onclick={() => (itemView.id = item.id)}>
                <span class="row-name"
                  ><Pic kind="item" id={item.id} size={18} class="row-pic" />{item.name}{#if gender(item)}<small>{gender(item)}</small>{/if}</span
                >
                <span use:clipped class="row-line">{line(item)}</span>
              </button>
            </li>
          {/each}
        </ul>
        {#if page.items.length < page.total}
          <button class="back" onclick={more}>Show more</button>
        {/if}
      {:else}
        <p class="quiet">No items match.</p>
      {/if}
    {:else if searching}
      <p class="quiet"><span class="spin"><LoaderCircle size={13} /></span> Searching…</p>
    {/if}
    </div>
    {/if}
      {/snippet}
    </LookupSplit>
  {:else if itemView.id != null}
    {#if record}<ItemCard item={null} {record} {map} plain={pinned} />{/if}
  {:else}
    {#if checks.length}
      <button class="back" class:pinned onclick={() => (checkClosed = true)}
        ><ArrowLeft size={12} />Back to search</button
      >
    {/if}
    {#each checks as item, i}
      <ItemCard {item} {map} title={i === 0 ? "Item check" : "Compared item"} plain={pinned && i === 0} />
    {:else}
      <p class="empty">
        {#if __LEAFLINE_WEB__}
          Search above, or while Leafline reads the game, rest the mouse on an item in game to bring up its card.
        {:else if display.live.itemTooltips}
          Search above, or while Leafline reads the game, rest the mouse on an item in game to bring up its
          card{hotkey("ReadItem") ? `, or press ${hotkey("ReadItem")} over it` : ""}.
        {:else}
          Search above, or hover an item in game and {hotkey("ReadItem") ? `press ${hotkey("ReadItem")}` : "use the Read item hotkey"} to check that copy.
        {/if}
        Star an item with <strong>Track it</strong> to keep it in a list here, with who drops it and where.
      </p>
    {/each}
    {#if ready && !inventoryInDesk}<BagCheck plain={pinned} />{/if}
    {#if ready}<TrackedItems {map} plain={pinned} />{/if}
  {/if}
{/if}

<style>
  .lead {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }

  /* A card pads itself; these sit beside cards, so they match it. A pinned window pads its body. */
  .controls {
    padding: var(--space-2) var(--space-3) 0;
  }

  .list {
    padding: 0 var(--space-3) var(--space-2);
  }

  .controls.pinned,
  .list.pinned {
    padding: 0;
  }

  .for-me {
    margin: -2px 0 var(--space-1-5);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent-text-strong);
    font-size: var(--text-md);
    cursor: pointer;
  }

  .for-me:hover,
  .for-me:focus-visible {
    text-decoration: underline;
    outline: none;
  }

  .count {
    margin: 0 0 var(--space-1);
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .results {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .results li + li {
    border-top: 1px solid var(--border);
  }

  .results button {
    display: grid;
    gap: 1px;
    width: 100%;
    padding: var(--space-1-5) var(--space-6) var(--space-1-5) var(--space-1-5);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    text-align: left;
    cursor: pointer;
  }

  .results button:hover,
  .results button:focus-visible {
    background: var(--surface-3);
    outline: none;
  }

  .results button.on {
    background: var(--accent-soft);
  }

  .pick {
    margin: 0;
    padding: var(--space-8) var(--space-3);
    color: var(--faint);
    font-size: var(--text-md);
    text-align: center;
  }

  .row-name :global(.row-pic) {
    margin-right: var(--space-1-5);
  }

  .row-name {
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .row-name small {
    margin-left: var(--space-1-5);
    color: var(--faint);
    font-size: var(--text-xs);
    font-weight: var(--weight-body);
  }

  .row-line {
    overflow: hidden;
    color: var(--muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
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

  .list .back,
  .back.pinned {
    margin-inline: 0;
  }

  .quiet {
    margin: 0 0 var(--space-1-5);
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

  .empty {
    margin: 0;
    padding: var(--space-4) var(--space-3);
    color: var(--faint);
    font-size: var(--text-md);
    text-align: center;
  }

</style>
