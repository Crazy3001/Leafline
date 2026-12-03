<script lang="ts">
  // When and where an item was picked up, and the monsters there that likely dropped it:
  // "3:42 PM · Henesys Hunting Ground I · Green Mushroom". The source is a guess from the drop
  // list, since the Pickup Log doesn't say, and shows only when a monster on that map drops it.
  import Ref from "$lib/components/Ref.svelte";
  import { formatTimeOfDay } from "$lib/format";
  import { droppers, mapName } from "$lib/pickupSource.svelte";
  import { tip } from "$lib/tip.svelte";
  import type { PickupEntry } from "$lib/types";

  let { entry, time = true }: { entry: PickupEntry; time?: boolean } = $props();

  const from = $derived(droppers(entry.map, entry.name));
  const others = $derived(from.slice(1).map((m) => m.name));
  const guess = $derived(
    from.length === 1
      ? `${from[0].name} drops it and lives on this map. The Pickup Log doesn't say where an item came from.`
      : `Monsters on this map that drop it: ${from.map((m) => m.name).join(", ")}. The Pickup Log doesn't say which.`,
  );
</script>

<span class="where">
  {#if time}<span class="tabular">{formatTimeOfDay(entry.at)}</span>{/if}
  {#if entry.map}{#if time}<span class="dot" aria-hidden="true">·</span>{/if}<Ref kind="map" name={entry.map} icon={false}>{mapName(entry.map)}</Ref>{/if}
  {#if from.length}
    {#if time || entry.map}<span class="dot" aria-hidden="true">·</span>{/if}
    <span class="from" use:tip={guess}>
      <Ref kind="mob" id={from[0].id} name={from[0].name} />{#if others.length}<span class="more"
          >{others.length === 1 ? ` or ${others[0]}` : ` +${others.length}`}</span
        >{/if}
    </span>
  {/if}
</span>

<style>
  .where {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-1, 4px);
    min-width: 0;
    color: var(--muted);
    font-size: var(--text-xs, 0.86em);
  }

  .dot {
    color: var(--faint);
  }

  .from {
    display: inline-flex;
    align-items: center;
    min-width: 0;
  }

  .more {
    white-space: pre;
  }
</style>
