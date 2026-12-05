<script lang="ts">
  // How many of one item to hold back, and why; the rest is what ticking it counts to sell.
  import { LEVELS_AHEAD, askedBy, choose, holdOf, recipesUsing, type QuestAmount } from "$lib/holdBack.svelte";
  import { formatNumber } from "$lib/format";
  import type { BagItem } from "$lib/types";

  let { item, character, held }: { item: BagItem; character: string | null; held: number } = $props();

  const hold = $derived(holdOf(item, character));
  const recipes = $derived(recipesUsing(item));
  const kept = $derived(Math.min(hold.total, held));
  const sum = (list: QuestAmount[]) => list.reduce((total, quest) => total + quest.count, 0);
  const listed = (list: QuestAmount[]) => list.map((quest) => `${quest.name} ${formatNumber(quest.count)}`).join(", ");
  const set = (change: Parameters<typeof choose>[2]) => choose(character, item.name, change);
  const whole = (value: string) => Math.max(0, Math.floor(Number(value) || 0));
</script>

<div class="hold">
  <p class="line">
    <strong>{formatNumber(held)} held</strong> · keep {formatNumber(kept)} · {formatNumber(held - kept)} spare
    {#if hold.total > held}<span class="short">{formatNumber(hold.total - held)} short</span>{/if}
  </p>

  {#each [{ key: "current", label: "Current quests", list: hold.current }, { key: "future", label: "Future quests", list: hold.future }] as row (row.key)}
    {#if row.list.length}
      <label class="row">
        <input type="checkbox" checked={hold.choice[row.key as "current" | "future"]}
          onchange={(event) => set({ [row.key]: event.currentTarget.checked })} />
        <span>{row.label}<small>{listed(row.list)}{row.key === "future" ? ` (up to ${LEVELS_AHEAD} levels ahead)` : ""}</small></span>
        <b>{formatNumber(sum(row.list))}</b>
      </label>
    {/if}
  {/each}

  {#if recipes.length}
    <div class="row craft">
      <span></span>
      <span>
        Crafting
        <select aria-label="Recipe to keep {item.name} for" value={hold.choice.recipe ?? ""}
          onchange={(event) => set({ recipe: Number(event.currentTarget.value) || null, crafts: hold.choice.crafts || 1 })}>
          <option value="">No recipe</option>
          {#each recipes as recipe (recipe.id)}
            <option value={recipe.id}>{recipe.output.name} ({askedBy(recipe, item)} each)</option>
          {/each}
        </select>
        {#if hold.choice.recipe != null}
          <small>
            Crafts
            <input type="number" min="0" value={hold.choice.crafts} aria-label="How many to craft"
              onchange={(event) => set({ crafts: whole(event.currentTarget.value) })} />
          </small>
        {/if}
      </span>
      <b>{formatNumber(hold.crafting)}</b>
    </div>
  {/if}

  <label class="row">
    <span></span>
    <span>My own amount</span>
    <input type="number" min="0" value={hold.choice.own || ""} placeholder="0"
      onchange={(event) => set({ own: whole(event.currentTarget.value) })} />
  </label>
</div>

<style>
  .hold { display: grid; gap: var(--space-1-5); margin-top: var(--space-3); font-size: var(--text-sm); }
  .line { margin: 0; }
  .short { margin-left: var(--space-2); color: var(--warn); }
  .row { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; align-items: start; gap: var(--space-2); }
  .row > input[type="checkbox"] { width: 16px; height: 16px; margin: 0; accent-color: var(--accent); }
  small { display: block; color: var(--muted); font-size: var(--text-xs); overflow-wrap: anywhere; }
  b { font-variant-numeric: tabular-nums; }
  select,
  input[type="number"] {
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  select { display: block; max-width: 100%; margin-top: 2px; }
  input[type="number"] { width: 5.5rem; padding: 2px var(--space-1-5); text-align: right; }
</style>
