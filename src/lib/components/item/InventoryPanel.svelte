<script lang="ts">
  import { LoaderCircle } from "@lucide/svelte";
  import Card from "../Card.svelte";
  import Ref from "../Ref.svelte";
  import { backend } from "$lib/api";
  import { bag, inventoryChecks, keepReasons, stackValue } from "$lib/bag.svelte";
  import { characters } from "$lib/characters.svelte";
  import { formatNumber } from "$lib/format";
  import { ago } from "$lib/profile.svelte";
  import { tip } from "$lib/tip.svelte";
  import { watchTracked } from "$lib/tracked.svelte";
  import type { BagTab } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";
  import Pic from "$lib/ui/Pic.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";

  watchTracked();

  const TABS: { id: BagTab; label: string }[] = [
    { id: "equip", label: "Equip" },
    { id: "use", label: "Use" },
    { id: "setup", label: "Set-up" },
    { id: "etc", label: "Etc" },
    { id: "cash", label: "Cash" },
    { id: "deco", label: "Deco" },
  ];

  type Filter = "all" | "keep" | "sell";
  let filter = $state<Filter>("all");
  let picked = $state<BagTab | null>(null);
  let asking = $state(false);
  let furtherError = $state<string | null>(null);

  const checks = $derived(inventoryChecks());
  const selected = $derived(picked ?? checks[0]?.tab ?? "equip");
  const check = $derived(checks.find((entry) => entry.tab === selected) ?? null);
  const tabName = $derived(TABS.find((tab) => tab.id === selected)?.label ?? "Inventory");
  const tabs = $derived(
    TABS.filter(({ id }) => id === "equip" || id === "use" || id === "etc" || checks.some((entry) => entry.tab === id))
      .map((tab) => {
        const read = checks.find((entry) => entry.tab === tab.id);
        return { ...tab, title: read ? `Read ${ago(read.at)}` : "Waiting for a read" };
      }),
  );
  const latest = $derived(bag.check);
  const canLookFurther = $derived(
    check && latest && !latest.busy && !latest.problem && check.tab === latest.tab && check.at === latest.at &&
      check.character === latest.character && !check.wide && check.more > 0 && check.unknown.length > 0,
  );

  $effect(() => {
    void characters.active;
    picked = null;
    filter = "all";
    furtherError = null;
  });

  function select(tab: BagTab) {
    picked = tab;
    filter = "all";
    furtherError = null;
  }

  const rows = $derived(check?.items.map((item) => ({ item, why: keepReasons(item, check.character), value: stackValue(item) })) ?? []);
  const keep = $derived(rows.filter((row) => row.why.length > 0));
  const sell = $derived(rows.filter((row) => row.why.length === 0));
  const shown = $derived(filter === "keep" ? keep : filter === "sell" ? sell : rows);
  const sellValue = $derived(sell.reduce((total, row) => total + (row.value ?? 0), 0));
  const tabValue = $derived(rows.reduce((total, row) => total + (row.value ?? 0), 0));
  const estimate = (list: typeof rows, total: number) =>
    `${list.some(({ item, value }) => item.priceRange != null || value == null) || check?.unknown.length ? "at least " : ""}${formatNumber(total)} mesos`;
  const filters = $derived<{ id: Filter; label: string }[]>([
    { id: "all", label: `All ${rows.length}` },
    { id: "keep", label: `Keep ${keep.length}` },
    { id: "sell", label: `Sell ${sell.length}` },
  ]);

  async function lookFurther() {
    asking = true;
    furtherError = null;
    try {
      await backend.bagLookFurther();
    } catch (error) {
      furtherError = String(error);
    } finally {
      asking = false;
    }
  }
</script>

<div class="inventory">
  <Card title="Inventory">
    {#snippet aside()}
      {#if characters.active}<span class="age">{characters.active}</span>{/if}
    {/snippet}
    <Segmented label="Inventory tabs" options={tabs} value={selected} onchange={select} />
    {#if latest?.busy || asking}
      <p class="hint status" role="status"><LoaderCircle size={13} /> Checking inventory…</p>
    {/if}
    {#if latest?.problem || furtherError}
      <p class="hint warning" role="status">{furtherError ?? latest?.problem}</p>
    {/if}
    {#if !check}
      <p class="hint">
        Open {tabName} in your in-game inventory and hold it still while Leafline reads the game.
      </p>
    {/if}
  </Card>

  {#if check}
    <Card title={`${tabName} · Sell or keep`}>
      {#snippet aside()}<span class="age">Read {ago(check.at)}</span>{/snippet}
      {#if rows.length}
        <div class="controls">
          <Segmented label="Show inventory items" options={filters} value={filter} onchange={(value) => (filter = value)} size="sm" />
          <div class="estimates" use:tip={"Estimated NPC prices from item data"}>
            {#if rows.some((row) => row.value != null)}
              <span>Est. NPC tab value <strong>{estimate(rows, tabValue)}</strong></span>
            {/if}
            {#if sell.some((row) => row.value != null)}
              <span>Marked to sell <strong>{estimate(sell, sellValue)}</strong></span>
            {/if}
          </div>
        </div>
        {#if shown.length}
          <ul aria-label={`${tabName} items`}>
            {#each shown as { item, why, value } (item.slot)}
              <li>
                <span class="icon"><Pic kind="item" id={item.ids[0]} size={22} /></span>
                <div class="item">
                  <Ref kind="item" id={item.ids[0]} name={item.name} icon={false} />
                  {#if item.ids.length > 1}
                    <span class="muted" use:tip={`Hover the item in game to tell these ${item.ids.length} look-alikes apart.`}>or look-alike</span>
                  {/if}
                  <div class="advice" class:keep={why.length > 0}>
                    <strong>{why.length ? "Keep" : "Sell"}</strong>{why.length ? ` · ${why.join(", ")}` : ""}
                  </div>
                </div>
                <span class="muted count">×{formatNumber(item.count)}</span>
                <span class="value" use:tip={value == null ? "NPC stack price unavailable" : "Estimated NPC price for this stack"}>
                  {value != null ? `${item.priceRange ? "≥" : ""}${formatNumber(value)}` : "—"}
                </span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="hint">{filter === "keep" ? "No stacks marked to keep." : "No stacks marked to sell."}</p>
        {/if}
      {:else if !check.unknown.length}
        <p class="hint">This tab was empty when it was read.</p>
      {/if}

      {#if check.unknown.length}
        <p class="hint warning">{check.unknown.length} unrecognized {check.unknown.length === 1 ? "slot" : "slots"}.</p>
        {#if canLookFurther}
          <Button size="sm" variant="ghost" onclick={lookFurther} disabled={asking}>
            Look further (up to {formatNumber(check.more)} pictures)
          </Button>
        {/if}
      {/if}
    </Card>
  {/if}
</div>

<style>
  .inventory {
    display: grid;
    gap: var(--space-3);
  }

  .inventory :global(.card) {
    margin: 0;
  }

  .controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr) auto minmax(42px, auto);
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) 0;
    border-top: var(--line-w) solid var(--line);
  }

  .icon {
    display: grid;
    place-items: center;
  }

  .item {
    overflow-wrap: anywhere;
  }

  .advice,
  .age,
  .estimates,
  .hint,
  .muted {
    color: var(--muted);
    font-size: var(--text-sm);
  }

  .advice.keep strong {
    color: var(--good);
  }

  .count,
  .value,
  .estimates strong {
    font-variant-numeric: tabular-nums;
  }

  .estimates {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
  }

  .value {
    text-align: right;
  }

  .hint {
    margin: var(--space-2) 0 0;
  }

  .warning {
    color: var(--warn);
  }

  .status {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
  }
</style>
