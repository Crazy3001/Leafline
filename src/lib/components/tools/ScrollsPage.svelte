<script lang="ts">
  // Tools → Scroll odds: the item card's calculator, without having to find the card first. It can
  // start from a scroll (its success rate) or a piece of gear (its slots), or from nothing.
  import { X } from "@lucide/svelte";

  import ScrollOdds from "$lib/components/item/ScrollOdds.svelte";
  import MapDataPanel from "$lib/components/map/MapDataPanel.svelte";
  import { backend } from "$lib/api";
  import { picks, savePicks } from "$lib/calcpicks.svelte";
  import { blankQuery } from "$lib/items.svelte";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import type { ItemRecord } from "$lib/types";
  import DataPicker from "./DataPicker.svelte";

  watchMapData();

  const ready = $derived(mapData.status?.ready ?? false);
  const usable = (i: ItemRecord) => (i.kind === "scroll" && i.scroll?.successRate != null) || (i.kind === "equip" && !!i.upgradeSlots);
  const search = async (text: string) => (await backend.searchItems({ ...blankQuery(), text }, null, null)).items.filter(usable);
  const aside = (i: ItemRecord) => (i.kind === "scroll" ? `${i.scroll?.successRate}% scroll` : `${i.upgradeSlots} slots`);

  function pick(item: ItemRecord) {
    const raise = item.kind === "scroll" ? item.stats.find((s) => s.value > 0) : null;
    picks.scroll = {
      id: item.id,
      name: item.name,
      slots: item.kind === "equip" ? item.upgradeSlots : null,
      rate: item.kind === "scroll" ? (item.scroll?.successRate ?? null) : null,
      stat: raise?.value ?? null,
      statLabel: raise?.label ?? null,
    };
    savePicks();
  }

  function clear() {
    picks.scroll = null;
    savePicks();
  }

  const of = $derived(picks.scroll);
</script>

<section class="card page">
  {#if ready}
    <DataPicker label="Start from a scroll or a piece of gear" placeholder="Start from a scroll or a piece of gear…" picture="item" {search} {aside} onpick={pick} />
  {:else if mapData.status}
    <MapDataPanel compact />
  {/if}
  {#if of}
    <p class="about">For <strong>{of.name}</strong><button class="icon-btn xs" aria-label="Clear {of.name}" onclick={clear}><X size={12} /></button></p>
  {/if}
  {#key of?.id ?? 0}
    <ScrollOdds slots={of?.slots ?? 7} rate={of?.rate ?? null} stat={of?.stat ?? 1} statLabel={of?.statLabel ?? null} />
  {/key}
  <p class="hedge">Community formulas; Classic's rules may differ. Every number can be changed.</p>
</section>

<style>
  .page {
    display: grid;
    gap: var(--space-3);
    margin: 0 var(--space-3) var(--space-2);
    padding: var(--space-3) var(--space-4);
  }

  .about {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
  }

  .hedge {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }
</style>
