<script lang="ts">
  // Sell or keep: the inventory tab checked last, each item marked to sell to an NPC, to look at
  // first or to keep (with why), ordinary gear left to the player, and what the tab read fetches at
  // NPC prices. Items are named by their pictures.
  import { tip } from "$lib/tip.svelte";
  import { LoaderCircle, X } from "@lucide/svelte";

  import Card from "../Card.svelte";
  import Ref from "../Ref.svelte";
  import { backend } from "$lib/api";
  import { advise, bag, shownBag, stackValue, watchBag } from "$lib/bag.svelte";
  import { formatAgo, formatNumber } from "$lib/format";
  import { watchQuestLog } from "$lib/questlog.svelte";
  import { display, hotkey } from "$lib/settings.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Pic from "$lib/ui/Pic.svelte";
  import type { BagItem, BagTab } from "$lib/types";

  let { plain = false }: { plain?: boolean } = $props();

  watchBag();
  watchQuestLog();

  const TABS: Record<BagTab, string> = { equip: "Equip", use: "Use", setup: "Set-up", etc: "Etc", cash: "Cash", deco: "Deco" };

  const shown = $derived(shownBag());
  const check = $derived(shown?.check ?? null);
  /** Kept from an earlier run: faded, and said to be as of then. */
  const kept = $derived(shown?.kept ?? false);
  const rows = $derived(
    (check?.items ?? []).map((item) => ({ item, ...advise(item, check?.tab ?? null), value: stackValue(item) })),
  );
  const sell = $derived(rows.filter((r) => r.verdict === "sell"));
  const groups = $derived(
    [
      { title: "Sell to an NPC", verdict: "sell", list: sell },
      { title: "Check first", verdict: "check", list: rows.filter((r) => r.verdict === "check") },
      { title: "Your call", verdict: "gear", list: rows.filter((r) => r.verdict === "gear") },
      { title: "Keep", verdict: "keep", list: rows.filter((r) => r.verdict === "keep") },
    ].filter((group) => group.list.length),
  );
  const total = (list: typeof rows) => list.reduce((a, r) => a + (r.value ?? 0), 0);
  const worth = $derived(total(rows));
  const sellWorth = $derived(total(sell));
  const roughly = $derived(rows.some((r) => r.item.priceRange != null));
  let asking = $state(false);

  function lookFurther() {
    asking = true;
    backend
      .bagLookFurther()
      .catch(() => {})
      .finally(() => (asking = false));
  }

  const lookAlikes = (item: BagItem) =>
    item.ids.length > 1
      ? `The game draws ${item.ids.length} items with this picture. Hover it in game to see which.`
      : undefined;
</script>

{#if check}
  <Card title="Sell or keep" {plain}>
    {#snippet aside()}
      <span class="aside">
        {#if check.tab}{TABS[check.tab]} tab ·{/if}
        {kept ? `as of ${formatAgo(Date.now() / 1000 - check.at)}` : formatAgo(Date.now() / 1000 - check.at)}
        <button
          class="icon"
          aria-label="Close the bag check"
          use:tip={"Close"}
          onclick={() => (kept ? (bag.knownClosed = true) : (bag.check = null))}><X size={12} /></button
        >
      </span>
    {/snippet}

    {#if kept}
      <p class="quiet">Your bag as Leafline last checked it{check.character ? ` for ${check.character}` : ""}. Open the inventory in game to check it again.</p>
      {#if bag.known.length > 1}
        <div class="tabs" role="group" aria-label="Bag tabs kept">
          {#each bag.known as k (k.tab)}
            <button class:on={k === check} aria-pressed={k === check} onclick={() => (bag.knownTab = k.tab)}
              >{k.tab ? TABS[k.tab] : "Bag"} <span class="muted">{formatAgo(Date.now() / 1000 - k.at)}</span></button
            >
          {/each}
        </div>
      {/if}
    {/if}
    <div class="body" class:stale={kept}>
    {#if check.busy}
      <p class="quiet"><span class="spin"><LoaderCircle size={13} /></span> Checking your bag… The first check downloads item pictures.</p>
    {/if}
    {#if check.problem}
      <p class="warn">{check.problem}</p>
    {:else if rows.length || check.unknown.length}
      <div class="sum">
        <span><span class="muted">Slots read, at NPC prices</span> <strong class="tabular">{roughly ? "at least " : ""}{formatNumber(worth)}</strong></span>
        {#if check.tab !== "equip"}<span><span class="muted">Marked to sell</span> <strong class="tabular">{formatNumber(sellWorth)}</strong></span>{/if}
      </div>

      {#each groups as group (group.verdict)}
        <h4>{group.title}</h4>
        <ul>
          {#each group.list as { item, why, value } (item.slot)}
            <li>
              <span class="pic"><Pic kind="item" id={item.ids[0]} size={18} /></span>
              <span class="name" use:tip={lookAlikes(item)}
                ><Ref kind="item" id={item.ids[0]} name={item.name} icon={false} />{#if item.ids.length > 1}<span class="muted">
                    or look-alike</span
                  >{/if}{#if why.length}<span class="why {group.verdict}">{why.map((r) => r.detail).join(", ")}</span>{/if}</span
              >
              <span class="muted tabular">×{item.countUnsure ? "?" : formatNumber(item.count)}</span>
              <span class="tabular value" class:muted={group.verdict !== "sell"}>{value != null ? formatNumber(value) : "—"}</span>
            </li>
          {/each}
        </ul>
      {/each}

      {#if check.unknown.length}
        <p class="quiet">
          {check.unknown.length} slot{check.unknown.length === 1 ? "" : "s"} not recognised{check.wide ? "." : ": Leafline tried the items most likely at your level."}
        </p>
        {#if !check.wide && check.more > 0 && !kept}
          <Button size="sm" variant="ghost" onclick={lookFurther} disabled={asking || check.busy}>
            Look further (downloads up to {formatNumber(check.more)} pictures)
          </Button>
        {/if}
      {/if}
      <p class="caption">
        Keep: what a quest you're doing or follow asks for, what crafting uses, gear your build will wear, tracked items,
        scrolls and supplies. Check first: upgraded gear, set-up items, what another quest asks for and unsettled prices. Your
        call: ordinary gear, to compare before you sell it. NPC prices
        are from the item data and not yet checked in game. Leafline only shows this: selling is up to you.
      </p>
    {:else if !check.busy}
      <p class="quiet">That tab is empty.</p>
    {/if}
    </div>
  </Card>
{:else}
  <p class="hint">
    {#if display.live.bagCheck}
      Open your Item Inventory on a tab and hold it still while Leafline reads the game{hotkey("CheckBag")
        ? `, or press ${hotkey("CheckBag")}`
        : ""}, to see what to keep and what to sell.
    {:else}
      Open your Item Inventory and press {hotkey("CheckBag") ? hotkey("CheckBag") : "the Sell or keep hotkey (set it in Settings)"} to see what
      to keep and what to sell.
    {/if}
  </p>
{/if}

<style>
  /* Kept from an earlier run, not read now. */
  .stale {
    opacity: 0.6;
  }

  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin-bottom: var(--space-2);
  }

  .tabs button {
    padding: var(--space-0-5) var(--space-2);
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-xs);
    cursor: pointer;
  }

  .tabs button.on {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }

  .aside {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
  }

  .icon {
    display: inline-grid;
    padding: var(--space-0-5);
    border: 0;
    background: transparent;
    color: var(--faint);
    cursor: pointer;
  }

  .icon:hover {
    color: var(--text);
  }

  .sum {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    font-size: var(--text-md);
  }

  .sum strong {
    font-weight: var(--weight-strong);
  }

  h4 {
    margin: var(--space-2) 0 var(--space-1);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    grid-template-columns: 18px 1fr auto 64px;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-md);
  }

  .pic {
    display: inline-grid;
    width: 18px;
  }

  .name {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-0-5) var(--space-1-5);
    min-width: 0;
  }

  .why {
    font-size: var(--text-xs);
    color: var(--good);
  }

  .why.check {
    color: var(--warn);
  }

  .value {
    text-align: right;
  }

  .muted {
    color: var(--muted);
  }

  .quiet,
  .hint {
    margin: var(--space-1-5) 0 0;
    font-size: var(--text-md);
    color: var(--faint);
  }

  .hint {
    margin: var(--space-2) 0 0;
    font-size: var(--text-xs);
  }

  .warn {
    margin: 0;
    font-size: var(--text-md);
    color: var(--warn);
  }

  .caption {
    margin: var(--space-2) 0 0;
    font-size: var(--text-xs);
    color: var(--faint);
  }

  .spin {
    display: inline-grid;
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
