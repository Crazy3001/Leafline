<script lang="ts">
  // The Lookup tab: items, monsters, maps, NPCs and crafting recipes, each searched from the map data. None needs
  // anything from the game, so all work with live reading off.
  import { untrack } from "svelte";

  import CraftingPanel from "./item/CraftingPanel.svelte";
  import ItemPanel from "./ItemPanel.svelte";
  import MapLookup from "./lookup/MapLookup.svelte";
  import NpcLookup from "./lookup/NpcLookup.svelte";
  import SkillLookup from "./lookup/SkillLookup.svelte";
  import MonsterPanel from "./MonsterPanel.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import { backend } from "$lib/api";
  import { lookup } from "$lib/items.svelte";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import { watchMonsters } from "$lib/monsters.svelte";
  import { watchPlaces } from "$lib/places.svelte";
  import type { ItemTooltip, MapMatch, MapReading, QuestReading, SessionSummary } from "$lib/types";

  let {
    tooltips,
    level = null,
    character = null,
    job = null,
    map = null,
    quest = null,
    session = null,
    pinned = false,
    inventoryInDesk = false,
    modes = true,
  }: {
    tooltips: ItemTooltip[];
    level?: number | null;
    character?: string | null;
    /** The job the HUD shows. */
    job?: string | null;
    map?: MapReading | null;
    quest?: QuestReading | null;
    session?: SessionSummary | null;
    pinned?: boolean;
    inventoryInDesk?: boolean;
    /** Whether to show the row of kinds; the search sheet has its own. */
    modes?: boolean;
  } = $props();

  const MODES = [
    { id: "items", label: "Items" },
    { id: "monsters", label: "Monsters" },
    { id: "maps", label: "Maps" },
    { id: "npcs", label: "NPCs" },
    { id: "skills", label: "Skills" },
    { id: "crafting", label: "Crafting" },
  ] as const;

  watchMonsters();
  watchPlaces();
  watchMapData();

  /** The map the minimap header matched. */
  let here = $state<MapMatch | null>(null);

  const ready = $derived(mapData.status?.ready ?? false);
  const mapName = $derived(map?.name ?? null);
  const mapTwin = $derived(map?.twin ?? null);

  // Follows the text alone: every live reading brings new objects with the same content.
  $effect(() => {
    const name = mapName;
    const twin = mapTwin;
    here = null;
    if (!name || !ready) return;
    backend.findMap(name, untrack(() => map?.street ?? null), twin).then((match) => {
      if (mapName === name && mapTwin === twin) here = match;
    });
  });
</script>

{#if modes}
  <div class="modes" class:pinned>
    <Segmented label="What to look up" options={[...MODES]} value={lookup.mode} size="sm" onchange={(mode) => (lookup.mode = mode)} />
  </div>
{/if}

{#if lookup.mode === "monsters"}
  <MonsterPanel {here} {map} {level} {quest} {session} {pinned} />
{:else if lookup.mode === "maps"}
  <MapLookup {here} {level} {pinned} />
{:else if lookup.mode === "npcs"}
  <NpcLookup {here} {map} {pinned} />
{:else if lookup.mode === "skills"}
  <SkillLookup own={job} {pinned} />
{:else if lookup.mode === "crafting"}
  <CraftingPanel {pinned} />
{:else}
  <ItemPanel {tooltips} {level} {character} {job} {map} {pinned} {inventoryInDesk} />
{/if}

<style>
  .modes {
    display: flex;
    margin: var(--space-3) var(--space-3) 0;
  }

  /* In a narrow column the kinds wrap instead of running off the side. */
  .modes :global(.seg) {
    flex: 0 1 auto;
    min-width: 0;
  }

  /* A pinned window keeps the kinds on one line, sliding sideways, so the search stays near the top. */
  .modes.pinned {
    margin: 0 calc(-1 * var(--space-3)) var(--space-2);
    padding: 0 var(--space-3);
    overflow-x: auto;
    scrollbar-width: none;
  }

  .modes.pinned :global(.seg) {
    flex: none;
    flex-wrap: nowrap;
  }
</style>
