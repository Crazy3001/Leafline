<script lang="ts">
  // Look up: one box and one row of kinds. Under All, everything is searched at once, the closest
  // names first, and with nothing typed there's a page of shortcuts. Picking a kind searches that
  // one alone, with its filters, and a result opens beside the list it was found in. The arrow
  // keys move through whatever rows are showing and Enter opens one.
  import { LoaderCircle, ScanLine, Search, X } from "@lucide/svelte";
  import { onMount, setContext, untrack } from "svelte";

  import { backend } from "$lib/api";
  import LookupHome from "$lib/components/lookup/LookupHome.svelte";
  import LookupRow from "$lib/components/lookup/LookupRow.svelte";
  import LookupPanel from "$lib/components/LookupPanel.svelte";
  import { SEARCH_FOLD, type FoldedField, type SearchFold } from "$lib/components/lookup/SearchBar.svelte";
  import { showItemRead, lookup } from "$lib/items.svelte";
  import { listFor, lookupPage, openId, openResult, pickKind, remember, showKind, type LookupKind, type PageKind } from "$lib/lookupNav.svelte";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import { mapView } from "$lib/places.svelte";
  import { characters } from "$lib/characters.svelte";
  import { shownCharacter } from "$lib/profile.svelte";
  import { blankSearch, questView } from "$lib/quests.svelte";
  import { live } from "$lib/readings.svelte";
  import { searchEverything, type FoundGroup, type FoundRow } from "$lib/search";
  import { skillById } from "$lib/skills.svelte";
  import type { ItemTooltip } from "$lib/types";
  import Segmented from "$lib/ui/Segmented.svelte";

  import { TOOLS, type ToolInfo } from "./tabs";

  let {
    focus = false,
    deskTooltips,
    ontool,
  }: {
    /** Put the cursor in the box on opening: for the search button, not for a result that opens by itself. */
    focus?: boolean;
    /** The web Desk keeps its last successful read for Look up. */
    deskTooltips?: ItemTooltip[];
    ontool: (tool: ToolInfo) => void;
  } = $props();

  /** How many of each kind show before "See all". */
  const FEW = 4;
  const KINDS: { id: LookupKind | "all"; label: string }[] = [
    { id: "all", label: "All" },
    { id: "items", label: "Items" },
    { id: "monsters", label: "Monsters" },
    { id: "maps", label: "Maps" },
    { id: "npcs", label: "NPCs" },
    { id: "skills", label: "Skills" },
    { id: "crafting", label: "Crafting" },
  ];

  let root = $state<HTMLElement>();
  let box = $state<HTMLInputElement>();
  let found = $state<FoundGroup[] | null>(null);
  let searching = $state(false);
  let asked = 0;

  // A kind's list takes its words from this box; see SearchBar.
  let field = $state<FoldedField | null>(null);
  setContext<SearchFold>(SEARCH_FOLD, {
    attach(next) {
      field = next;
      return () => {
        if (field === next) field = null;
      };
    },
  });

  const all = $derived(lookupPage.all);
  /** A kind is showing: the box types into its list. */
  const listing = $derived(!all && field != null);
  const shownText = $derived(listing && field ? field.value : lookupPage.text);
  const placeholder = $derived(listing && field ? field.placeholder : "Items, monsters, maps, NPCs, quests, skills, tools");
  const words = $derived(lookupPage.text.trim());

  const ready = $derived(mapData.status?.ready ?? false);
  // Read now, or last seen: enough to suggest what is near the character.
  const level = $derived(live.analysis?.hud?.level ?? live.session?.level ?? null);
  const nearLevel = $derived(level ?? (characters.all ? null : shownCharacter().level.value));
  const character = $derived(live.analysis?.hud?.name ?? null);
  const job = $derived(live.analysis?.hud?.job ?? (characters.all ? null : shownCharacter().job.value));
  const lastItem = $derived(deskTooltips?.[0] ?? null);

  watchMapData();
  onMount(() => {
    if (focus) box?.focus();
  });

  // Everything, a moment after the typing stops.
  $effect(() => {
    const q = words;
    const ok = ready;
    if (!all || !q) {
      found = null;
      searching = false;
      return;
    }
    const mine = ++asked;
    searching = true;
    const timer = setTimeout(async () => {
      const groups = await untrack(() => searchEverything(q, { ready: ok, level, character }));
      if (mine !== asked) return;
      found = groups;
      searching = false;
    }, 160);
    return () => clearTimeout(timer);
  });

  /** The name of a page, for the list of those opened lately. */
  async function nameOf(kind: PageKind, id: number): Promise<string | null> {
    if (kind === "items") return (await backend.itemRecord(id))?.name ?? null;
    if (kind === "monsters") return (await backend.monsterSheet(id, null, null, null, []))?.sheet.name ?? null;
    if (kind === "maps") return (await backend.mapCard(id))?.map.name ?? null;
    if (kind === "npcs") return (await backend.npcSheet(id, null, null, null))?.sheet.name ?? null;
    return skillById(id)?.name ?? null;
  }

  $effect(() => {
    const id = openId();
    const kind = lookup.mode;
    // A map page that follows the player moves by itself: that isn't opening anything.
    if (id == null || kind === "crafting" || !ready || (kind === "maps" && untrack(() => mapView.follow))) return;
    untrack(() => {
      nameOf(kind, id)
        .then((name) => name && remember({ kind, id, name }))
        .catch(() => {});
    });
  });

  function type(value: string) {
    lookupPage.text = value;
    if (all) return;
    if (field) field.input(value);
    else lookupPage.all = true;
  }

  function clear() {
    type("");
    box?.focus();
  }

  function choose(kind: LookupKind | "all") {
    const typed = shownText;
    if (kind === "all") {
      lookupPage.text = typed;
      lookupPage.all = true;
    } else pickKind(kind, typed);
  }

  function openLastItem() {
    showItemRead();
    lookupPage.text = "";
    showKind();
  }

  function open(row: FoundRow) {
    if (row.kind === "tools") ontool(TOOLS[row.id]);
    else if (row.kind === "quests") {
      questView.id = row.id;
      questView.seen += 1;
    } else openResult(row.kind, row.id, words);
  }

  /** Hands the words to a kind's own list, where its filters are. */
  function seeAll(kind: FoundRow["kind"]) {
    if (kind === "quests") {
      questView.search = { ...blankSearch(), text: words };
      questView.view = "all";
      questView.id = null;
      questView.seen += 1;
    } else if (kind !== "tools") listFor(kind, words);
  }

  /** The arrow keys move through the rows showing; Enter in the box opens the first. */
  function keys(event: KeyboardEvent) {
    const at = event.target as HTMLElement;
    const inBox = at === box;
    if (!inBox && !at.classList.contains("nav-row")) return;
    const rows = [...(root?.querySelectorAll<HTMLElement>(".nav-row") ?? [])].filter((row) => !row.closest(".detail-side"));
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!rows.length) return;
      event.preventDefault();
      const next = rows.indexOf(at) + (event.key === "ArrowDown" ? 1 : -1);
      if (next < 0) box?.focus();
      else rows[Math.min(next, rows.length - 1)].focus();
    } else if (event.key === "Enter" && inBox && shownText.trim() && !searching) {
      event.preventDefault();
      rows[0]?.click();
    } else if (event.key === "Escape" && inBox && shownText) {
      event.preventDefault();
      clear();
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={root} onkeydown={keys}>
  <div class="search">
    <label class="box">
      <Search size={15} />
      <input
        bind:this={box}
        type="search"
        {placeholder}
        aria-label={listing ? placeholder : "Search everything"}
        value={shownText}
        oninput={(e) => type(e.currentTarget.value)}
      />
      {#if searching}<span class="spin" aria-hidden="true"><LoaderCircle size={14} /></span>{/if}
    </label>
    {#if shownText}
      <button class="clear" aria-label="Clear the search" onclick={clear}><X size={14} /></button>
    {/if}
    {#if lastItem && !(all && !words)}
      <button class="last-item" onclick={openLastItem}><ScanLine size={14} />Last read item</button>
    {/if}
  </div>

  <div class="kinds">
    <Segmented label="What to look up" options={KINDS} value={all ? "all" : lookup.mode} size="sm" onchange={choose} />
  </div>

  {#if !all}
    <LookupPanel
      tooltips={deskTooltips ?? live.analysis?.tooltips ?? []}
      inventoryInDesk={deskTooltips != null}
      level={nearLevel}
      {character}
      {job}
      map={live.analysis?.map ?? null}
      quest={live.analysis?.quest ?? null}
      session={live.session}
      modes={false}
    />
  {:else if !words}
    <LookupHome level={nearLevel} map={live.analysis?.map ?? null} {lastItem} onlast={openLastItem} />
  {:else}
    <div class="results" aria-live="polite">
      {#if !ready}
        <p class="quiet">Items, monsters, maps, NPCs and quests need the map data. Open one of the kinds above to download it.</p>
      {/if}
      {#if found}
        {#each found as group (group.kind)}
          <div class="group-head">
            <h3>{group.label}</h3>
            {#if group.total > FEW && group.kind !== "tools"}
              <button class="all" onclick={() => seeAll(group.kind)}>See all {group.total.toLocaleString()}</button>
            {/if}
          </div>
          <ul>
            {#each group.rows.slice(0, group.kind === "tools" ? undefined : FEW) as row (row.id)}
              <li>
                <LookupRow
                  name={row.name}
                  picture={row.picture ? { kind: row.picture, id: row.id } : null}
                  line={row.line}
                  aside={row.aside}
                  onclick={() => open(row)}
                />
              </li>
            {/each}
          </ul>
        {:else}
          {#if !searching}<p class="quiet">Nothing matches “{words}”.</p>{/if}
        {/each}
      {/if}
    </div>
  {/if}
</div>

<style>
  .search {
    display: flex;
    gap: var(--space-1-5);
    padding: var(--space-3) var(--space-3) 0;
  }

  .box {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    height: 38px;
    padding: 0 var(--space-3);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--faint);
    cursor: text;
  }

  .box:focus-within {
    border-color: var(--accent);
    outline: 2px solid color-mix(in srgb, var(--accent) 35%, transparent);
    outline-offset: 0;
  }

  input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-lg);
  }

  input::placeholder {
    color: var(--faint);
  }

  input::-webkit-search-cancel-button {
    display: none;
  }

  .clear {
    display: grid;
    flex: none;
    place-items: center;
    width: 38px;
    height: 38px;
    padding: 0;
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--muted);
    cursor: pointer;
  }

  .last-item {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    padding: 0 var(--space-2);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--muted);
    font-size: var(--text-sm);
    cursor: pointer;
  }

  .clear:hover,
  .last-item:hover {
    background: var(--surface-2);
    color: var(--text);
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

  .kinds {
    display: flex;
    padding: var(--space-2) var(--space-3) 0;
  }

  .kinds :global(.seg) {
    flex: 1;
    min-width: 0;
  }

  .results {
    padding: var(--space-1) var(--space-3) var(--space-3);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .group-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    margin: var(--space-3) var(--space-0-5) var(--space-1);
  }

  h3 {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .all {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    cursor: pointer;
  }

  .all:hover {
    color: var(--accent-text-strong);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .quiet {
    margin: var(--space-3) var(--space-0-5) 0;
    color: var(--faint);
    font-size: var(--text-md);
  }
</style>
