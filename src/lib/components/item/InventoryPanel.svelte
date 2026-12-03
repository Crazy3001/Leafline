<script lang="ts">
  import { CircleHelp, LoaderCircle, Package, ScanLine } from "@lucide/svelte";
  import Card from "../Card.svelte";
  import ItemCard from "../ItemCard.svelte";
  import DeskPickups from "../desk/DeskPickups.svelte";
  import EquipmentPanel from "./EquipmentPanel.svelte";
  import Ref from "../Ref.svelte";
  import { backend } from "$lib/api";
  import { bag, inventoryChecks, keepReasons, lastReadSlot, readEquipment, stackValue } from "$lib/bag.svelte";
  import { characters } from "$lib/characters.svelte";
  import { formatNumber } from "$lib/format";
  import { ago } from "$lib/profile.svelte";
  import { display } from "$lib/settings.svelte";
  import { tip } from "$lib/tip.svelte";
  import { watchTracked } from "$lib/tracked.svelte";
  import type { BagCheck, BagTab } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";
  import Pic from "$lib/ui/Pic.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";

  let { onpickups }: { onpickups: () => void } = $props();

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
  let pickedView = $state<string | null>(null);
  let pickedSlot = $state<number | null>(null);
  let hoveredSlot = $state<number | null>(null);
  let asking = $state(false);
  let furtherError = $state<string | null>(null);

  const checks = $derived(inventoryChecks());
  const selected = $derived(picked ?? checks[0]?.tab ?? "equip");
  const viewKey = (check: BagCheck) => String(check.scroll ?? "unknown");
  const views = $derived(checks.filter((entry) => entry.tab === selected));
  const check = $derived(views.find((entry) => viewKey(entry) === pickedView) ?? views[0] ?? null);
  const viewChoices = $derived([...views]
    .sort((a, b) => (a.scroll ?? Infinity) - (b.scroll ?? Infinity))
    .map((view, index) => ({
      id: viewKey(view),
      label: view.scroll === 0 ? "Top" : view.scroll == null ? "Position unknown" : `View ${index + 1}`,
      title: `Read ${ago(view.at)}`,
    })));
  const tabName = $derived(TABS.find((tab) => tab.id === selected)?.label ?? "Inventory");
  const tabs = $derived(TABS.map((tab) => {
    const read = checks.find((entry) => entry.tab === tab.id);
    return { ...tab, title: read ? `Read ${ago(read.at)}` : "Waiting for a read" };
  }));
  const slots = $derived(Array.from({ length: 30 }, (_, index) => {
    const item = check?.items.find((item) => item.slot === index);
    const unknown = check?.unknown.includes(index) ?? false;
    return {
      index, item, unknown,
      icon: check?.unknownIcons?.[index],
      equipment: check && selected === "equip" && (item || unknown) ? readEquipment(check, index, item) : null,
    };
  }));
  const lastSlot = $derived(slots[lastReadSlot(check) ?? -1]);
  const activeSlot = $derived(slots[hoveredSlot ?? pickedSlot ?? -1] ?? (lastSlot?.equipment ? lastSlot : null));
  const latest = $derived(bag.check);
  const canLookFurther = $derived(
    check && latest && !latest.busy && !latest.problem && check.tab === latest.tab && check.at === latest.at &&
      check.character === latest.character && check.readId === latest.readId && !check.wide && check.more > 0 && check.unknown.length > 0,
  );

  $effect(() => {
    void characters.active;
    picked = null;
    resetView();
    furtherError = null;
  });

  function select(tab: BagTab) {
    picked = tab;
    resetView();
  }

  function resetView() {
    pickedView = null;
    pickedSlot = null;
    hoveredSlot = null;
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

<div class="inventory-frame">
<div class="inventory">
  <div class="inventory-main">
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
    {#if check}
      <div class="viewport">
        <div class="viewport-label">
          <span>{check.scroll === 0 ? "Top of tab" : check.scroll == null ? "Visible slots" : "Scrolled view"} · Read {ago(check.at)}</span>
          {#if pickedView != null}<Button size="sm" variant="ghost" onclick={resetView}>Follow latest</Button>{/if}
        </div>
        {#if viewChoices.length > 1}
          <Segmented label="Captured inventory views" options={viewChoices} value={viewKey(check)} size="sm" onchange={(view) => {
            resetView();
            pickedView = view;
          }} />
        {/if}
        <ol class="slots" aria-label={`${tabName} visible slots`} onpointerleave={() => (hoveredSlot = null)}>
          {#each slots as slot (slot.index)}
            <li class="cell">
              {#if slot.item || slot.unknown}
                {@const name = slot.equipment?.name ?? slot.item?.name ?? "Unrecognized item"}
                <button class:active={activeSlot === slot} class:observed={slot.equipment != null}
                  aria-label={`Visible slot ${slot.index + 1}: ${name}${slot.item ? `, quantity ${slot.item.count}` : ""}`}
                  aria-pressed={pickedSlot === slot.index}
                  onpointerenter={() => (hoveredSlot = slot.index)}
                  onfocus={() => (hoveredSlot = slot.index)}
                  onblur={() => (hoveredSlot = null)}
                  onclick={() => (pickedSlot = slot.index)}>
                  {#if slot.item}
                    <Pic kind="item" id={slot.item.ids[0]} size={32}>
                      {#snippet fallback()}<Package size={21} />{/snippet}
                    </Pic>
                    <span class="stack-count">{formatNumber(slot.item.count)}</span>
                  {:else if slot.icon && display.showPictures}
                    <img src={`data:image/png;base64,${slot.icon}`} alt="" width="32" height="32" />
                  {:else}
                    <CircleHelp size={21} />
                  {/if}
                  {#if slot.equipment}<span class="read-dot" title="Stats read in game"><ScanLine size={11} /></span>{/if}
                </button>
              {:else}
                <span class="empty-cell" aria-label={`Visible slot ${slot.index + 1}, empty`}></span>
              {/if}
            </li>
          {/each}
        </ol>
        <p class="hint">Scroll in game, then move the cursor off the slots to capture the new view.</p>
      </div>
    {:else}
      <p class="hint">Open {tabName} in your in-game inventory and hold it still while Leafline reads the game.</p>
    {/if}
  </Card>
  <EquipmentPanel />

  {#if check && selected !== "cash" && selected !== "deco"}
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
          <ul class="advice-list" aria-label={`${tabName} items`}>
            {#each shown as { item, why, value } (item.slot)}
              <li class="advice-row">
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

  <div class="inventory-side">
    {#if activeSlot?.equipment}
      <ItemCard item={activeSlot.equipment} title={`Visible slot ${activeSlot.index + 1} · Read in game`} preview />
    {:else}
      <Card title={activeSlot ? `Visible slot ${activeSlot.index + 1}` : "Slot details"}>
        {#if activeSlot?.item}
          <div class="selected-item">
            <Ref kind="item" id={activeSlot.item.ids[0]} name={activeSlot.item.name} />
            <span>×{formatNumber(activeSlot.item.count)}</span>
          </div>
          {#if selected === "equip"}<p class="hint">Hover this copy in game to read its stats and upgrades.</p>{/if}
        {:else if activeSlot?.unknown}
          <p class="hint">{selected === "cash" || selected === "deco" ? "This tab shows the captured icons. Item names are unavailable here." : "This slot is occupied. Leafline hasn’t identified the item yet."}</p>
        {:else}
          <p class="hint">Point to an occupied slot to see its details. Hover equipment in game to read its stats.</p>
        {/if}
      </Card>
    {/if}
    <DeskPickups ongo={onpickups} />
  </div>
</div>
</div>

<style>
  .inventory-frame { container-type: inline-size; }

  .inventory,
  .inventory-main,
  .inventory-side {
    display: grid;
    align-content: start;
    gap: var(--space-3);
    min-width: 0;
  }

  @container (min-width: 720px) {
    .inventory { grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr); }
  }

  .viewport {
    display: grid;
    gap: var(--space-2);
    margin-top: var(--space-3);
  }

  .viewport-label,
  .selected-item {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .viewport-label {
    color: var(--muted);
    font-size: var(--text-sm);
  }

  .slots {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--space-1-5);
    width: min(100%, 320px);
    margin: 0;
    padding: var(--space-2);
    list-style: none;
    border-radius: var(--radius);
    background: var(--bg);
    border: var(--line-w) solid var(--line);
  }

  .cell { aspect-ratio: 1; }

  .cell button,
  .empty-cell {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--faint);
  }

  .cell button { cursor: pointer; }
  .cell button:hover,
  .cell button.active { border-color: var(--accent); background: var(--accent-soft); }
  .cell button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .cell img { image-rendering: pixelated; }
  .empty-cell { background: color-mix(in srgb, var(--surface) 48%, var(--bg)); }
  .cell button.observed { color: var(--good); }

  .stack-count,
  .read-dot {
    position: absolute;
    border-radius: var(--radius-sm);
    background: var(--surface);
    padding: 0 2px;
  }

  .stack-count {
    bottom: 1px;
    right: 2px;
    color: var(--text);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }

  .read-dot { top: 2px; left: 2px; display: grid; padding: 2px; }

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

  .advice-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .advice-row {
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
