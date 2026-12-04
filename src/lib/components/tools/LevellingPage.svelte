<script lang="ts">
  // Tools → Craft levelling: pick a discipline and plan its levels, without going through the
  // recipe list first.
  import CraftLevelling from "$lib/components/item/CraftLevelling.svelte";
  import MapDataPanel from "$lib/components/map/MapDataPanel.svelte";
  import { backend } from "$lib/api";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import type { Recipe } from "$lib/types";

  /** The Crafting page's key: the discipline picked there is picked here. */
  const KEY = "leafline.crafting.discipline";

  watchMapData();

  const ready = $derived(mapData.status?.ready ?? false);
  let recipes = $state<Recipe[] | null>(null);
  let picked = $state(stored());

  function stored() {
    try {
      return localStorage.getItem(KEY) ?? "";
    } catch {
      return "";
    }
  }

  function pick(next: string) {
    picked = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // A convenience only.
    }
  }

  $effect(() => {
    void mapData.status?.dataUpdatedAt;
    if (!ready) return;
    backend
      .craftingRecipes({ discipline: null, search: null, maxLevel: null })
      .then((result) => (recipes = result.recipes))
      .catch(() => (recipes = []));
  });

  const disciplines = $derived([...new Set((recipes ?? []).map((r) => r.discipline))].sort((a, b) => a.localeCompare(b)));
  const discipline = $derived(disciplines.includes(picked) ? picked : "");
</script>

<section class="card page">
  {#if !ready}
    {#if mapData.status}<MapDataPanel compact />{/if}
  {:else if !recipes}
    <p class="quiet">Loading recipes…</p>
  {:else if !disciplines.length}
    <p class="quiet">The map data has no recipes yet. It comes with the next map data download.</p>
  {:else}
    <div class="chips" role="radiogroup" aria-label="Discipline">
      {#each disciplines as name (name)}
        <button role="radio" aria-checked={discipline === name} onclick={() => pick(name)}>{name}</button>
      {/each}
    </div>
    {#if discipline}
      {#key discipline}
        <CraftLevelling {discipline} recipes={recipes.filter((r) => r.discipline === discipline)} />
      {/key}
    {:else}
      <p class="quiet">Pick the discipline you're levelling.</p>
    {/if}
  {/if}
</section>

<style>
  .page {
    display: grid;
    gap: var(--space-3);
    margin: 0 var(--space-3) var(--space-2);
    padding: var(--space-3) var(--space-4);
  }

  .quiet {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1-5);
  }

  .chips button {
    padding: var(--space-1) var(--space-3);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-pill);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--text-md);
    cursor: pointer;
  }

  .chips button[aria-checked="true"] {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--accent-ink);
  }
</style>
