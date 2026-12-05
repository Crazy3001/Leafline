<script lang="ts">
  // One worn copy's own stats, each beside the item's usual number where they differ.
  import { backend } from "$lib/api";
  import { copyRows } from "$lib/items.svelte";
  import type { GearPiece, ItemRecord } from "$lib/types";
  import StatValue from "$lib/ui/StatValue.svelte";

  let { piece }: { piece: GearPiece } = $props();

  let record = $state<ItemRecord | null>(null);
  const id = $derived(piece.item);
  $effect(() => {
    const asked = id;
    record = null;
    if (asked == null) return;
    backend
      .itemRecord(asked)
      .then((found) => {
        if (asked === id) record = found;
      })
      .catch(() => {});
  });
  const rows = $derived(copyRows(piece, record));
</script>

{#if rows.length || piece.slotsLeft != null}
  <dl class="copy">
    {#each rows as row (row.label)}
      <div><dt>{row.label}</dt><dd><StatValue value={row.value} base={row.base} signed /></dd></div>
    {/each}
    {#if piece.upgrades}
      <div><dt>Scrolls passed</dt><dd class="tabular">{piece.upgrades}</dd></div>
    {/if}
    {#if piece.slotsLeft != null}
      <div><dt>Slots left</dt><dd class="tabular">{piece.slotsLeft}{piece.slots != null ? ` of ${piece.slots}` : ""}</dd></div>
    {/if}
  </dl>
{/if}

<style>
  .copy {
    display: grid;
    max-width: 300px;
    margin: var(--space-1) 0 0;
    font-size: var(--text-sm);
  }

  .copy div {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--space-3);
    padding: 2px 0;
  }

  dt {
    color: var(--muted);
  }

  dd {
    margin: 0;
    font-weight: var(--weight-strong);
  }
</style>
