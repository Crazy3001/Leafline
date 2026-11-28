<script lang="ts">
  import { Coins, PackageOpen, ShoppingBag } from "@lucide/svelte";
  import Ref from "$lib/components/Ref.svelte";
  import { formatNumber } from "$lib/format";
  import { profile } from "$lib/profile.svelte";
  import { live } from "$lib/readings.svelte";
  import TitledCard from "$lib/ui/TitledCard.svelte";

  let { ongo }: { ongo: () => void } = $props();
  const loot = $derived(profile.live ? live.session?.loot : null);
</script>

<TitledCard title="Session pickups" icon={ShoppingBag} more="Session details" onmore={ongo}>
  {#if loot?.watched}
    <ul>
      {#each loot.items.slice(0, 4) as item (item.id)}
        <li><Ref kind="item" id={item.id} name={item.name} /><b>×{formatNumber(item.count)}</b></li>
      {/each}
      <li><span><Coins size={16} /> Mesos</span><b>+{formatNumber(loot.mesos)}</b></li>
    </ul>
  {:else}
    <p><PackageOpen size={20} />Items and mesos appear here when the Pickup Log is read.</p>
  {/if}
</TitledCard>

<style>
  ul { list-style: none; margin: -4px 0; padding: 0; }
  li, li span, p { display: flex; align-items: center; gap: 8px; }
  li { justify-content: space-between; padding: 6px 0; border-bottom: 1px solid var(--border); }
  li:last-child { border: 0; }
  li span :global(svg) { color: var(--accent-text); }
  b { color: var(--good); font-variant-numeric: tabular-nums; }
  p { margin: 0; color: var(--muted); }
  p :global(svg) { flex: none; }
</style>
