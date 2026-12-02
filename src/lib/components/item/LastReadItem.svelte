<script lang="ts">
  import { ChevronRight, ScanLine } from "@lucide/svelte";
  import Card from "../Card.svelte";
  import ItemCard from "../ItemCard.svelte";
  import { watchMapData } from "$lib/mapdata.svelte";
  import type { ItemTooltip } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";

  let { item, onlookup }: { item: ItemTooltip | null; onlookup: () => void } = $props();

  watchMapData();
</script>

{#if item}
  <ItemCard {item} title="Last read item" icon={ScanLine} preview>
    {#snippet action()}
      <Button size="sm" variant="ghost" onclick={onlookup}>Look up<ChevronRight size={13} /></Button>
    {/snippet}
  </ItemCard>
{:else}
  <Card title="Last read item" icon={ScanLine}>
    <p class="hint">
      Rest your mouse on an item while Leafline is reading the game to see its details here.
    </p>
  </Card>
{/if}

<style>
  .hint {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }
</style>
