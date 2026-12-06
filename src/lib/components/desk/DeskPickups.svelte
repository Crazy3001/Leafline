<script lang="ts">
  import { Coins, PackageOpen, ShoppingBag } from "@lucide/svelte";
  import PickupWhere from "$lib/components/PickupWhere.svelte";
  import CommunityOffer from "$lib/components/community/CommunityOffer.svelte";
  import Ref from "$lib/components/Ref.svelte";
  import { formatNumber, formatTimeOfDay, sessionCoverage } from "$lib/format";
  import { clearMark, markOf, setMark, sinceMark } from "$lib/pickupMark.svelte";
  import { profile } from "$lib/profile.svelte";
  import { live } from "$lib/readings.svelte";
  import { tip } from "$lib/tip.svelte";
  import type { PickupEntry } from "$lib/types";
  import TitledCard from "$lib/ui/TitledCard.svelte";

  let { ongo }: { ongo: () => void } = $props();
  const session = $derived(profile.live ? live.session : null);
  const loot = $derived(session?.loot ?? null);
  const cover = $derived(sessionCoverage(session));
  // "Count from here": after selling and restocking, the card counts on from a mark while the
  // session (and the Training log) keeps everything.
  const mark = $derived(markOf(session?.startedAt));
  const shown = $derived(loot && mark ? sinceMark(loot, mark) : loot);
  const pausedMesos = $derived(loot?.pausedMesos ?? 0);
  /** Each item's latest pickup (since the mark, if one is set), for when and where. */
  const latest = $derived.by(() => {
    const found = new Map<number, PickupEntry>();
    for (const entry of loot?.recent ?? []) {
      if (mark && entry.at * 1000 < mark.at) continue;
      if (!found.has(entry.id)) found.set(entry.id, entry);
    }
    return found;
  });
</script>

<TitledCard title="Session pickups" icon={ShoppingBag} more="Session details" onmore={ongo}>
  {#if loot?.watched && shown}
    <CommunityOffer />
    {#if cover || mark}
      <p class="cover">
        {#if mark}Since {formatTimeOfDay(mark.at / 1000)}{:else if cover}{cover.line}{/if}
      </p>
    {/if}
    <ul>
      {#each shown.items.slice(0, 4) as item (item.id)}
        {@const last = latest.get(item.id)}
        <li>
          <div class="what">
            <Ref kind="item" id={item.id} name={item.name} />
            {#if last}<PickupWhere entry={last} />{/if}
          </div>
          <b>×{formatNumber(item.count)}</b>
        </li>
      {/each}
      <li>
        <span><Coins size={16} /> Mesos</span>
        <b use:tip={pausedMesos > 0 && !mark ? `${formatNumber(pausedMesos)} of these came while the clock was paused (town, a break), so they're left out of the mesos rate` : null}
          >+{formatNumber(shown.mesos)}</b
        >
      </li>
    </ul>
    {#if session?.startedAt != null}
      <div class="mark">
        {#if mark}
          <button type="button" class="link" onclick={() => clearMark(session.startedAt!)}>Whole session</button>
        {:else}
          <button type="button" class="link" onclick={() => setMark(session.startedAt!, loot)}
            use:tip={"Counts pickups from now on, say after selling and restocking in town. The session and the Training log still keep everything."}>Count from here</button>
        {/if}
      </div>
    {/if}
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
  .what { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; min-width: 0; }
  b { color: var(--good); font-variant-numeric: tabular-nums; }
  p { margin: 0; color: var(--muted); }
  p.cover { margin: -4px 0 6px; font-size: 0.86em; }
  .mark { display: flex; justify-content: flex-end; margin-top: 4px; }
  .link { background: none; border: 0; padding: 2px 0; color: var(--accent-text); font: inherit; font-size: 0.86em; cursor: pointer; }
  .link:hover { text-decoration: underline; }
  p :global(svg) { flex: none; }
</style>
