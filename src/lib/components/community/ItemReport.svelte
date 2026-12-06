<script lang="ts">
  // "Report a drop" on an item's card, signed in only: pick the monster that dropped it. The current
  // map's monsters and those of maps where the item was picked up this session come first; a search
  // finds any other.
  import { Flag } from "@lucide/svelte";

  import { community, loadMine } from "$lib/communityShare.svelte";
  import { mapMonsters } from "$lib/pickupSource.svelte";
  import { live } from "$lib/readings.svelte";

  import ReportPicker from "./ReportPicker.svelte";

  let { item }: { item: { id: number; name: string } } = $props();

  let open = $state(false);
  let first = $state<{ id: number; name: string; note?: string }[]>([]);
  let mapId = $state<number | null>(null);
  let loading = $state(false);

  async function start() {
    open = !open;
    if (!open) return;
    void loadMine();
    loading = true;
    const session = live.session;
    const here = session?.map ?? null;
    const seen = (session?.loot?.byMap ?? []).filter((m) => m.id === item.id).map((m) => m.map);
    const labels = [...new Set([...(here ? [here] : []), ...seen])].slice(0, 5);
    const places = await Promise.all(labels.map((label) => mapMonsters(label)));
    const list: { id: number; name: string; note?: string }[] = [];
    places.forEach((place, n) => {
      for (const mob of place?.mobs ?? []) {
        if (!list.some((m) => m.id === mob.id)) list.push({ id: mob.id, name: mob.name, note: labels[n] === here ? "here" : undefined });
      }
    });
    mapId = places[0] && here ? places[0].mapId : null;
    first = list;
    loading = false;
  }
</script>

{#if community.token}
  <button class="btn sm report" aria-expanded={open} onclick={start}><Flag size={12} />Report a drop</button>
  {#if open}
    <ReportPicker pick="monster" {item} {mapId} {first} {loading} onclose={() => (open = false)} />
  {/if}
{/if}

<style>
  .report {
    align-self: flex-start;
    margin-top: var(--space-1-5);
  }
</style>
