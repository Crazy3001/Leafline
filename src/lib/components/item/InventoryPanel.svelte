<script lang="ts">
  import ReadMark from "$lib/ui/ReadMark.svelte";
  import { flash } from "$lib/flash";
  import GhostSlots from "$lib/ui/GhostSlots.svelte";
  import { untrack } from "svelte";
  import { CircleHelp, Crosshair, LoaderCircle, LocateFixed, Lock, LockOpen, Package, ScanLine } from "@lucide/svelte";
  import Card from "../Card.svelte";
  import ItemCard from "../ItemCard.svelte";
  import EquipmentPanel from "./EquipmentPanel.svelte";
  import HoldBack from "./HoldBack.svelte";
  import HoverCard from "../peek/HoverCard.svelte";
  import Ref from "../Ref.svelte";
  import { backend } from "$lib/api";
  import ReadAgain from "$lib/components/ReadAgain.svelte";
  import { advise, atPlace, bag, forgetViews, inventoryChecks, stackValue, type Advice, type Reason, type Verdict } from "$lib/bag.svelte";
  import { COLUMNS, ROWS, joinViews, positionKey, signature, type BagBlock, type BagCell } from "$lib/bagViews";
  import { characters } from "$lib/characters.svelte";
  import { formatNumber } from "$lib/format";
  import { holdOf, loadNeeds } from "$lib/holdBack.svelte";
  import { maplefmItem } from "$lib/maplefm";
  import { ago } from "$lib/profile.svelte";
  import { watchQuestLog } from "$lib/questlog.svelte";
  import { isLocked, setTick, tickOf, toggleLock } from "$lib/sellPicks.svelte";
  import { display } from "$lib/settings.svelte";
  import { tip } from "$lib/tip.svelte";
  import { watchTracked } from "$lib/tracked.svelte";
  import type { BagTab } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";
  import Pic from "$lib/ui/Pic.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";

  watchTracked();
  watchQuestLog();

  const TABS: { id: BagTab; label: string }[] = [
    { id: "equip", label: "Equip" },
    { id: "use", label: "Use" },
    { id: "setup", label: "Set-up" },
    { id: "etc", label: "Etc" },
    { id: "cash", label: "Cash" },
    { id: "deco", label: "Deco" },
  ];

  const GROUPS: { id: Verdict; title: string; about: string }[] = [
    { id: "sell", title: "Sell", about: "Nothing here says to keep these." },
    { id: "check", title: "Check first", about: "Each says why: upgraded, wanted by a quest, or the NPC price isn’t settled." },
    { id: "gear", title: "Your call", about: "Ordinary gear. Compare its stats before you sell it." },
    { id: "keep", title: "Keep", about: "Quests, crafting, your build, tracked items, scrolls and supplies." },
  ];

  const SECTIONS = [
    { id: "bag" as const, label: "Bag" },
    { id: "worn" as const, label: "Worn" },
  ];

  let section = $state<"bag" | "worn">("bag");
  /** Null: the page follows the tab and rows read last. */
  let pin = $state<{ tab: BagTab; position: string | null } | null>(null);
  let picked = $state<{ row: number; col: number; mark: string } | null>(null);
  /** A tab being read again: its reads before, and whether the page was following the game. */
  let rereading = $state<{ tab: BagTab; before: Set<string>; following: boolean } | null>(null);
  let hovered = $state<string | null>(null);
  let asking = $state(false);
  let furtherError = $state<string | null>(null);
  let scroller = $state<HTMLElement | null>(null);

  const checks = $derived(inventoryChecks());
  /** An item hovered in game since the last tab was read: following the game goes to it, as a tab
   *  read before isn't handed over again just for being shown. */
  const hoveredSince = $derived.by(() => {
    const copy = bag.lastCopy;
    const last = checks[0];
    if (pin || !copy || !last || copy.when <= (last.readId ?? last.at * 1000)) return null;
    return checks.some((view) => atPlace(view, copy)) ? copy : null;
  });
  const tab = $derived<BagTab>(pin?.tab ?? hoveredSince?.tab ?? checks[0]?.tab ?? "equip");
  const blocks = $derived(joinViews(checks.filter((check) => check.tab === tab)));
  const block = $derived<BagBlock | null>(
    blocks.find((b) => b.views.some((view) => (pin ? positionKey(view) === pin.position : !!hoveredSince && atPlace(view, hoveredSince)))) ?? blocks[0] ?? null,
  );
  /** The block's most recent read. */
  const newest = $derived(block?.views[0] ?? null);
  const older = $derived(blocks.slice(1).flatMap((b) => b.views));
  const tabName = $derived(TABS.find((t) => t.id === tab)?.label ?? "Inventory");
  const tabOptions = $derived(TABS.map((t) => {
    const read = checks.find((check) => check.tab === t.id);
    return { ...t, title: read ? `Read ${ago(read.at)}` : "Not read yet" };
  }));
  const blockOptions = $derived(blocks.map((b, index) => ({
    id: positionKey(b.views[0]),
    label: index === 0 ? "Latest" : `Older ${blocks.length > 2 ? index : ""}`.trim(),
    title: `Read ${ago(b.views[0].at)}`,
  })));
  const priced = $derived(tab !== "cash" && tab !== "deco");

  const keyOf = (row: number, col: number) => `${row}:${col}`;
  // With the item in it, so a tick never passes to whatever lands in the slot next.
  const placeOf = (row: number, col: number, item: { ids: number[] }) => `${row}:${col}:${item.ids[0]}`;

  const spareValue = (slot: Slot) => (slot.value == null ? null : (slot.value / slot.cell!.item!.count) * slot.spare);

  /** A ticked row shows what its spare ones fetch; any other, the whole stack. */
  const rowValue = (slot: Slot) => (slot.selling ? spareValue(slot) : slot.value);

  function tick(slot: Slot, ticked: boolean) {
    const { view, item } = slot.cell!;
    setTick(view.character, tab, placeOf(slot.row, slot.col, item!), ticked, slot.advice!.verdict === "sell");
  }

  interface Slot {
    key: string;
    row: number;
    col: number;
    cell: BagCell | null;
    advice: Advice | null;
    value: number | null;
    name: string | null;
    locked: boolean;
    /** In the sell total: by the player's tick, else by the advice. */
    selling: boolean;
    /** How many of this stack are held back, and the rest. */
    held: number;
    spare: number;
  }

  const stacks = $derived<Slot[]>((block?.rows ?? []).flatMap((cells, row) =>
    Array.from({ length: COLUMNS }, (_, col) => {
      const cell = cells[col] ?? null;
      const item = cell?.item ?? null;
      const name = cell?.copy?.item.name ?? item?.name ?? null;
      const locked = !!item && isLocked(cell!.view.character, item.name);
      let advice = item && priced ? advise(item, tab, cell!.view.character, cell!.copy) : null;
      if (advice && locked) advice = { verdict: "keep", why: [{ kind: "keep", tag: "Locked", detail: "You locked it" }, ...(advice.verdict === "keep" ? advice.why : [])] };
      const ticked = item ? tickOf(cell!.view.character, tab, placeOf(row, col, item)) : undefined;
      return {
        key: keyOf(row, col),
        row,
        col,
        cell,
        advice,
        value: item ? stackValue(item) : null,
        name,
        locked,
        selling: !!advice && !locked && (ticked ?? advice.verdict === "sell"),
        held: 0,
        spare: item?.count ?? 0,
      };
    }),
  ));
  // What is held back of an item comes off its stacks in turn.
  const slots = $derived.by<Slot[]>(() => {
    if (!priced || tab === "equip") return stacks;
    const left = new Map<string, number>();
    return stacks.map((slot) => {
      const item = slot.cell?.item;
      if (!item) return slot;
      const wanted = left.get(item.name) ?? holdOf(item, slot.cell!.view.character).total;
      const held = Math.min(item.count, wanted);
      left.set(item.name, wanted - held);
      return { ...slot, held, spare: item.count - held, selling: slot.selling && held < item.count };
    });
  });
  const filled = $derived(slots.filter((slot) => slot.cell));
  $effect(() => {
    const items = tab === "equip" || !priced ? [] : filled.flatMap((slot) => slot.cell!.item ?? []);
    untrack(() => loadNeeds(items));
  });
  const selling = $derived(filled.filter((slot) => slot.selling));
  const sellWorth = $derived(selling.reduce((sum, slot) => sum + (spareValue(slot) ?? 0), 0));
  const sellAtLeast = $derived(selling.some((slot) => slot.value == null || slot.cell!.item!.priceRange != null));
  const unnamed = $derived(filled.filter((slot) => !slot.cell!.item).length);
  const groups = $derived(GROUPS.map((group) => {
    const rows = slots
      .filter((slot) => slot.advice?.verdict === group.id)
      .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
    const total = rows.reduce((sum, slot) => sum + (slot.value ?? 0), 0);
    const atLeast = rows.some((slot) => slot.value == null || slot.cell!.item!.priceRange != null);
    return { ...group, rows, total, atLeast };
  }));
  const worth = $derived(filled.reduce((sum, slot) => sum + (slot.value ?? 0), 0));
  const worthAtLeast = $derived(unnamed > 0 || filled.some((slot) => slot.value == null || slot.cell!.item?.priceRange != null));

  // A slot picked stays picked as rows are added above it, and is let go once its item is gone.
  const pickedSlot = $derived.by(() => {
    if (!picked) return null;
    const { row, col, mark } = picked;
    const same = filled.filter((slot) => signature(slot.cell) === mark);
    return same.find((s) => s.row === row && s.col === col) ?? same.find((s) => s.col === col) ?? same[0] ?? null;
  });
  const lastHovered = $derived(
    pin || !bag.lastCopy ? null : (filled.find((s) => s.cell!.copy && s.cell!.slot === bag.lastCopy!.slot && atPlace(s.cell!.view, bag.lastCopy!)) ?? null),
  );
  // A slot clicked holds the card; with none, the slot the mouse is on, then the last read in game.
  const active = $derived(pickedSlot ?? filled.find((s) => s.key === hovered) ?? lastHovered);

  const latest = $derived(bag.check);
  const canLookFurther = $derived(
    latest != null && !latest.busy && !latest.problem && !latest.wide && latest.more > 0 && latest.unknown.length > 0 &&
      (block?.views.some((view) => view.readId === latest.readId && view.at === latest.at && view.tab === latest.tab) ?? false),
  );

  // Slots left unrecognized: every picture of the tab is tried once on its own. Pictures fetched
  // stay cached, so later checks try them too.
  const lookedFurther = new Set<number>();
  $effect(() => {
    const readId = latest?.readId;
    if (!canLookFurther || asking || readId == null || lookedFurther.has(readId)) return;
    lookedFurther.add(readId);
    void lookFurther();
  });

  // The market link for the selected slot. A copy read in game has it on its own card below, and a
  // picture several items share could send the player to the wrong one.
  const marketId = $derived.by(() => {
    const cell = active?.cell;
    if (!cell?.item || cell.copy || cell.item.untradable || cell.item.ids.length !== 1) return null;
    return cell.item.name.startsWith("Unknown ") ? null : cell.item.ids[0];
  });
  let market = $state<{ id: number; name: string } | null>(null);
  $effect(() => {
    const id = marketId;
    if (id == null) return;
    // The slot doesn't say whether it's a quest item, which can't be sold either: the data does.
    void backend.itemRecord(id).then((record) => {
      if (id === marketId) market = record && !record.untradable && !record.questItem ? { id, name: record.name } : null;
    });
  });

  // The character's name, not the reads behind it: `characters.active` is worked out from every
  // live read, and an effect on it would undo a pick a second after it was made.
  const who = $derived(characters.active?.trim().toLowerCase() ?? null);

  $effect(() => {
    void who;
    rereading = null;
    pin = null;
  });

  // Another tab or character: nothing picked there carries over.
  $effect(() => {
    void tab;
    void who;
    picked = null;
    hovered = null;
    furtherError = null;
  });

  /**
   * The height of the area the page scrolls in (below the desk's header, so not the window's), for
   * the panel to fill it exactly and leave nothing to scroll the page for.
   */
  function fitScrollArea(node: HTMLElement) {
    let area = node.parentElement;
    while (area && !/(auto|scroll)/.test(getComputedStyle(area).overflowY)) area = area.parentElement;
    if (!area) return;
    const room = area;
    // A sticky column stops at the area's padding, so that is taken off too.
    const fit = () => {
      const style = getComputedStyle(room);
      const inner = room.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      node.style.setProperty("--room", `${inner}px`);
    };
    const watch = new ResizeObserver(fit);
    watch.observe(room);
    fit();
    return { destroy: () => watch.disconnect() };
  }

  // The rows in view in game are brought into view as they are read, while the page follows the game.
  $effect(() => {
    const row = block?.liveRow;
    void newest?.readId;
    if (pin || row == null || !scroller) return;
    const cell = scroller.querySelector<HTMLElement>(`[data-row="${row}"]`);
    if (cell) scroller.scrollTop = Math.max(0, cell.offsetTop - cell.parentElement!.offsetTop);
  });

  const readKey = (check: { readId?: number | null; at: number }) => `${check.readId}:${check.at}`;

  // Its reads are let go while it is read again, so the page stays on the tab rather than
  // following whichever other tab is now the last read.
  function stayForReread() {
    const before = new Set(checks.filter((check) => check.tab === tab).map(readKey));
    rereading = { tab, before, following: rereading?.following ?? pin == null };
    pin = { tab, position: null };
  }

  $effect(() => {
    const waiting = rereading;
    if (!waiting || !checks.some((check) => check.tab === waiting.tab && !waiting.before.has(readKey(check)))) return;
    rereading = null;
    if (waiting.following) pin = null;
  });

  function selectTab(next: BagTab) {
    rereading = null;
    pin = { tab: next, position: null };
  }

  function follow() {
    rereading = null;
    pin = pin ? null : { tab, position: newest ? positionKey(newest) : null };
  }

  // A slot picked stays in view until Follow game: newer reads don't move the page away from it.
  // Clicking the picked slot again lets it go.
  function pick(slot: Slot) {
    if (pickedSlot?.key === slot.key) {
      picked = null;
      return;
    }
    pin ??= { tab, position: newest ? positionKey(newest) : null };
    picked = { row: slot.row, col: slot.col, mark: signature(slot.cell) };
  }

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

  const amount = (total: number, atLeast: boolean) => `${atLeast ? "at least " : ""}${formatNumber(total)}`;
  const eachPrice = (slot: Slot) => {
    const item = slot.cell!.item!;
    const each = item.price ?? item.priceRange?.[0];
    return each == null ? null : `${item.priceRange ? "≥" : ""}${formatNumber(each)}`;
  };
</script>

{#snippet pills(reasons: Reason[])}
  <span class="pills">
    {#each reasons as r (r.tag)}<span class="pill {r.kind}" use:tip={r.detail}>{r.tag}</span>{/each}
  </span>
{/snippet}

<!-- What resting on a bag slot says: what the item is, then what this stack is to the player. -->
{#snippet slotCard(slot: Slot)}
  {@const cell = slot.cell!}
  {@const item = cell.item}
  <div class="slot-card">
    {#if !item}
      <b>Not recognised yet</b>
      <p>Rest the cursor on it in game to read its name onto this slot.</p>
    {:else}
      {#if item.name.startsWith("Unknown ")}
        <b>{item.name}</b>
      {:else}
        <HoverCard target={{ kind: "item", id: item.ids[0], name: item.name }} read={cell.copy?.item} />
      {/if}
      <div class="stack">
        {#if tab !== "equip"}
          <p>
            <b>×{item.countUnsure ? "?" : formatNumber(item.count)}</b>
            {#if item.countUnsure}in this slot: the number couldn’t be read{:else}in this slot{#if slot.value != null} · {item.priceRange ? "≥" : ""}{formatNumber(slot.value)} mesos to an NPC{/if}{/if}
          </p>
        {/if}
        {#if slot.advice && slot.advice.why.length}
          <p class="pills">{#each slot.advice.why as r (r.tag)}<span class="pill {r.kind}">{r.tag}</span>{/each}</p>
        {/if}
        {#if slot.held}<p>Keep {formatNumber(slot.held)} · {formatNumber(slot.spare)} spare</p>{/if}
        {#if item.ids.length > 1 && !cell.copy}<p>{item.ids.length} items share this picture. Hover it in game to tell which.</p>{/if}
        {#if cell.copy}<p>Read in game {ago(cell.copy.at)}</p>{/if}
      </div>
    {/if}
  </div>
{/snippet}

<div class="inventory-frame" use:fitScrollArea>
<div class="body" class:fill={section === "bag" && !!block}>
  <div class="top">
    <Segmented label="What to show" options={SECTIONS} value={section} onchange={(value) => (section = value)} />
    {#if section === "bag"}
      <Segmented label="Inventory tabs" options={tabOptions} value={tab} size="sm" onchange={selectTab} />
      <button
        type="button"
        class="follow"
        aria-pressed={pin == null}
        use:tip={pin == null ? "Showing the tab and rows read last. Click to stay here." : "Staying put. Click to follow the game again."}
        onclick={follow}
      >
        {#if pin == null}<LocateFixed size={14} /> Following game{:else}<Crosshair size={14} /> Follow game{/if}
      </button>
    {/if}
  </div>

  {#if section === "worn"}
    <div class="worn"><EquipmentPanel /></div>
  {:else}
    {#if latest?.busy || asking}
      <p class="hint status" role="status"><LoaderCircle size={13} /> Checking inventory…</p>
    {/if}
    {#if latest?.problem || furtherError}
      <p class="hint warning" role="status">{furtherError ?? latest?.problem}</p>
    {/if}

    {#if !block}
      <Card title="Inventory">
        {#snippet aside()}<ReadMark part={`bag:${tab}`} busy={latest?.busy || asking} /> <ReadAgain window="bag" {tab} onstart={stayForReread} />{/snippet}
        <GhostSlots count={24} />
        <p class="hint" role="status">{rereading?.tab === tab ? `Reading ${tabName} again. ` : ""}Open {tabName} in your in-game inventory and hold it still while Leafline reads the game.</p>
      </Card>
    {:else}
      <div class="columns">
        <div class="bagcol">
          <Card title="{tabName} bag">
            {#snippet aside()}<ReadMark part={`bag:${tab}`} at={newest!.at} busy={latest?.busy || asking} /> <ReadAgain window="bag" {tab} onstart={stayForReread} />{/snippet}
            {#if blocks.length > 1}
              <div class="blocks">
                <Segmented
                  label="Reads that couldn't be joined"
                  options={blockOptions}
                  value={positionKey(newest!)}
                  size="sm"
                  onchange={(position) => (pin = { tab, position })}
                />
                <Button size="sm" variant="ghost" onclick={() => { forgetViews(older); pin = null; }}>Forget older</Button>
              </div>
              <p class="hint">Older rows didn’t line up with the latest, so they aren’t counted with it.</p>
            {/if}
            <div class="scroller" bind:this={scroller}>
              <ol class="slots" aria-label="{tabName} slots read" onpointerleave={() => (hovered = null)}>
                {#each slots as slot (slot.key)}
                  {@const cell = slot.cell}
                  <li class="cell" data-row={slot.row} class:live={block.rows.length > ROWS && slot.row >= block.liveRow && slot.row < block.liveRow + ROWS}>
                    {#if cell}
                      {#snippet hoverSlot()}{@render slotCard(slot)}{/snippet}
                      <button
                        use:flash={[`${tab}:${slot.key}`, cell.item ? `${cell.item.ids[0]}x${cell.item.count}` : null]}
                        use:tip={hoverSlot}
                        class={slot.advice?.verdict}
                        class:active={active?.key === slot.key}
                        aria-label={`Row ${slot.row + 1}, slot ${slot.col + 1}: ${slot.name ?? "Unrecognized item"}${cell.item ? `, quantity ${cell.item.countUnsure ? "unknown" : cell.item.count}` : ""}${slot.advice ? `, ${GROUPS.find((g) => g.id === slot.advice!.verdict)!.title}` : ""}`}
                        aria-pressed={pickedSlot?.key === slot.key}
                        onpointerenter={() => (hovered = slot.key)}
                        onfocus={() => (hovered = slot.key)}
                        onblur={() => (hovered = null)}
                        onclick={() => pick(slot)}
                      >
                        {#if cell.item}
                          <Pic kind="item" id={cell.item.ids[0]} size={32}>
                            {#snippet fallback()}<Package size={21} />{/snippet}
                          </Pic>
                          <span class="stack-count">{cell.item.countUnsure ? "?" : formatNumber(cell.item.count)}</span>
                        {:else if cell.view.unknownIcons?.[cell.slot] && display.showPictures}
                          <img src={`data:image/png;base64,${cell.view.unknownIcons[cell.slot]}`} alt="" width="32" height="32" />
                        {:else}
                          <CircleHelp size={21} />
                        {/if}
                        {#if cell.copy}<span class="read-dot"><ScanLine size={11} /></span>{/if}
                        {#if slot.advice?.verdict === "check" || slot.advice?.verdict === "keep"}<span class="mark"></span>{/if}
                      </button>
                    {:else}
                      <span class="empty-cell" aria-label={`Row ${slot.row + 1}, slot ${slot.col + 1}, empty`}></span>
                    {/if}
                  </li>
                {/each}
              </ol>
            </div>
            {#if priced}
              <p class="legend"><span class="dot check"></span> Check first <span class="dot keep"></span> Keep <span class="plain-key">Unmarked: {tab === "equip" ? "your call" : "sell"}</span></p>
            {/if}
            <p class="hint">
              {block.rows.length} rows read. To add more, scroll in game, then move the cursor off the slots.
            </p>
            <p class="hint" use:tip={"A tooltip pushed against the edge of the screen can’t be tied to its slot; it still shows on the item card."}>
              <ScanLine size={12} /> {tab === "equip" ? "Stats read" : "Read from its tooltip"}: rest the cursor on it in game.
            </p>
          </Card>
        </div>

        <div class="details">

          <Card title="Selected slot">
            {#if active?.cell?.item}
              {@const item = active.cell.item}
              <div class="selected">
                <Ref kind="item" id={item.ids[0]} name={item.name} />
                <span>×{item.countUnsure ? "?" : formatNumber(item.count)}</span>
              </div>
              {#if priced}
                <dl>
                  <div><dt>NPC price each</dt><dd>{eachPrice(active) ?? "Not in the data"}</dd></div>
                  {#if tab !== "equip"}<div><dt>This stack</dt><dd>{active.value == null ? "—" : formatNumber(active.value)}</dd></div>{/if}
                </dl>
              {/if}
              {#if priced && tab !== "equip"}
                <HoldBack {item} character={active.cell.view.character}
                  held={filled.reduce((sum, s) => sum + (s.cell!.item?.name === item.name ? s.cell!.item.count : 0), 0)} />
              {/if}
              {#if active.advice && active.advice.verdict !== "gear"}
                <p class="verdict {active.advice.verdict}">
                  <strong>{GROUPS.find((g) => g.id === active.advice!.verdict)!.title}</strong>
                  {@render pills(active.advice.why)}
                </p>
              {/if}
              {#if item.ids.length > 1 && !active.cell.copy}
                <p class="hint">
                  {item.ids.length} items share this picture. Hover it in game to tell which.
                </p>
              {/if}
              {#if item.untradable}<p class="hint">Can’t be traded.</p>{/if}
              {#if market && market.id === marketId}
                <div class="market">
                  <Button
                    title="Opens Club FM, a player-run price board, in your browser. It isn't part of Leafline."
                    onclick={() => backend.openLink(maplefmItem(market!.name))}>Find on maplefm.gg</Button>
                </div>
              {/if}
              {#if tab === "equip" && !active.cell.copy}
                <p class="hint">Rest the cursor on this item in game to read its stats and upgrades onto this slot.</p>
              {/if}
            {:else if active}
              <p class="hint">{priced ? "Leafline hasn’t identified this item yet." : "This tab shows the captured icons. Item names aren’t available here."}</p>
            {:else}
              <p class="hint">Point to a slot or a row to see its details.</p>
            {/if}
          </Card>
          {#if active?.cell?.copy}
            <ItemCard item={active.cell.copy.item} title="Read in game {ago(active.cell.copy.at)}" preview />
          {/if}
        </div>

        <div class="main">
          <Card title="Sell or keep">
            {#if !priced}
              <p class="hint">{tabName} items aren’t in the item data, so there’s no advice here.</p>
            {:else if filled.length}
              <div class="totals">
                <div use:tip={"The items ticked below, at estimated NPC prices"}><span class="muted">Ticked to sell · {selling.length}</span><strong>{amount(sellWorth, sellAtLeast)}</strong></div>
                <div use:tip={"Every slot in the rows read, at estimated NPC prices"}><span class="muted">These {block.rows.length} rows at NPC prices</span><strong>{amount(worth, worthAtLeast)}</strong></div>
              </div>
              {#each groups as group (group.id)}
                {#if group.rows.length}
                  <section>
                    <h4><span class="dot {group.id}"></span>{group.title} <span class="muted">{group.rows.length}</span>
                      <span class="sum">{amount(group.total, group.atLeast)}</span></h4>
                    <p class="about">{group.about}</p>
                    <ul aria-label={group.title} onpointerleave={() => (hovered = null)}>
                      {#each group.rows as slot (slot.key)}
                        {@const item = slot.cell!.item!}
                        <li class="row" class:active={active?.key === slot.key} class:selling={slot.selling} onpointerenter={() => (hovered = slot.key)}>
                          <button type="button" class="pick" aria-label="Show {item.name} in the bag" aria-pressed={pickedSlot?.key === slot.key}
                            onfocus={() => (hovered = slot.key)} onblur={() => (hovered = null)} onclick={() => pick(slot)}></button>
                          <input type="checkbox" class="sell-tick" aria-label="Sell {item.name}" checked={slot.selling} disabled={slot.locked || (slot.held > 0 && !slot.spare)}
                            use:tip={slot.locked ? "Locked: never counted to sell" : slot.held && !slot.spare ? "All of this stack is held back" : slot.held ? "Count the spare ones to sell" : "Count it to sell"}
                            onchange={(event) => tick(slot, event.currentTarget.checked)} />
                          <span class="icon"><Pic kind="item" id={item.ids[0]} size={24} /></span>
                          <div class="what">
                            <span><Ref kind="item" id={item.ids[0]} name={item.name} icon={false} />{#if item.ids.length > 1 && !slot.cell!.copy && !item.name.startsWith("Unknown ")}<span class="muted"> or look-alike</span>{/if}</span>
                            {#if slot.advice!.why.length}{@render pills(slot.advice!.why)}{/if}
                            {#if slot.held}<span class="why">keep {formatNumber(slot.held)} · {formatNumber(slot.spare)} spare</span>{/if}
                          </div>
                          <span class="count">×{item.countUnsure ? "?" : formatNumber(item.count)}{#if eachPrice(slot)}<span class="each">{eachPrice(slot)} each</span>{/if}</span>
                          <span class="value">{rowValue(slot) == null ? "—" : `${item.priceRange ? "≥" : ""}${formatNumber(rowValue(slot)!)}`}</span>
                          <button type="button" class="lock" aria-label="{slot.locked ? "Unlock" : "Lock"} {item.name}" aria-pressed={slot.locked}
                            use:tip={slot.locked ? `Unlock ${item.name}` : `Lock: never sell any ${item.name}`}
                            onclick={() => toggleLock(slot.cell!.view.character, item.name)}>
                            {#if slot.locked}<Lock size={14} />{:else}<LockOpen size={14} />{/if}
                          </button>
                        </li>
                      {/each}
                    </ul>
                  </section>
                {/if}
              {/each}
              <p class="hint">Tick what you mean to sell; lock what you never will. NPC prices are from the item data and not yet checked in game.</p>
            {:else}
              <p class="hint">This tab was empty when it was read.</p>
            {/if}

            {#if unnamed && priced}
              <p class="hint warning">{unnamed} unrecognized {unnamed === 1 ? "slot isn’t" : "slots aren’t"} counted.</p>
              {#if canLookFurther}
                <Button size="sm" variant="ghost" onclick={lookFurther} disabled={asking}>
                  Look further (up to {formatNumber(latest!.more)} pictures)
                </Button>
              {/if}
            {/if}
          </Card>
        </div>
      </div>
    {/if}
  {/if}
</div>
</div>

<style>
  .inventory-frame { container-type: inline-size; }

  .body {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .inventory-frame :global(.card) { margin: 0; }

  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
  }

  /* The chips wrap on a narrow screen. */
  .top :global(.seg) { flex: 0 1 auto; min-width: 0; }

  .follow {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    margin-left: auto;
    padding: var(--space-1) var(--space-3);
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }

  .follow[aria-pressed="true"] {
    border-color: color-mix(in srgb, var(--good) 45%, transparent);
    background: var(--good-soft);
    color: var(--good);
  }

  .columns,
  .bagcol,
  .details,
  .main {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: var(--space-3);
    min-width: 0;
  }

  /* With room, the panel fills the area the page scrolls in, so the tabs stay at the top and the
     page itself never scrolls: each column scrolls on its own when it has more than fits. */
  @container (min-width: 700px) {
    .fill { height: var(--room, auto); }
    .fill .columns {
      flex: 1;
      min-height: 0;
      grid-template-columns: 344px minmax(0, 38rem);
      /* The details go under the list, so their height changing as slots are pointed at never
         moves the rows under the cursor. */
      grid-template-rows: minmax(0, 1fr) auto;
      grid-template-areas: "bag list" "bag details";
      align-content: stretch;
    }
    .fill .details { max-height: 22rem; }
    .fill .bagcol { grid-area: bag; }
    .fill .details { grid-area: details; }
    .fill .main { grid-area: list; }
    .fill .details { min-height: 0; overflow-y: auto; }
    /* Sell or keep is a box of a fixed size, its list scrolling within it. */
    .fill .main { display: flex; flex-direction: column; min-height: 0; }
    .fill .main :global(.card) { flex: 1; min-height: 0; overflow-y: auto; scrollbar-gutter: stable; }
    /* The bag's slots give way first, so its key and notes stay in view. */
    .fill .bagcol { display: flex; flex-direction: column; min-height: 0; }
    .fill .bagcol :global(.card) { display: flex; flex-direction: column; min-height: 0; max-height: 100%; }
    .fill .bagcol :global(.card > :not(.scroller)) { flex: none; }
    .fill .scroller { flex: 0 1 auto; min-height: 6rem; max-height: none; }
  }

  /* Wide: the details get a column of their own beside the bag. */
  @container (min-width: 1100px) {
    .fill .columns {
      grid-template-columns: 344px minmax(280px, 360px) minmax(0, 38rem);
      grid-template-rows: minmax(0, 1fr);
      grid-template-areas: "bag details list";
    }
    .fill .details { max-height: none; }
  }

  .blocks {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  /* About eight rows, then it scrolls. */
  .scroller {
    position: relative;
    max-height: 25rem;
    margin-top: var(--space-2);
    overflow-y: auto;
    border-radius: var(--radius);
    background: var(--bg);
    border: var(--line-w) solid var(--line);
  }

  .slots {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--space-1);
    max-width: 320px;
    margin: 0 auto;
    padding: var(--space-2);
    list-style: none;
  }

  .cell { aspect-ratio: 1; border-radius: var(--radius-sm); }
  /* The rows the game showed at the last read. */
  .cell.live { box-shadow: 0 0 0 1px color-mix(in srgb, var(--muted) 55%, transparent); }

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

  .cell button { padding: 0; cursor: pointer; }
  .cell button.keep { border-color: color-mix(in srgb, var(--good) 55%, transparent); }
  .cell button.check { border-color: color-mix(in srgb, var(--warn) 60%, transparent); }
  .cell button.active { border-color: var(--accent); background: var(--accent-soft); box-shadow: 0 0 0 1px var(--accent); }
  .cell button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .cell img { image-rendering: pixelated; }
  .empty-cell { background: color-mix(in srgb, var(--surface) 48%, var(--bg)); }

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

  .read-dot { top: 2px; left: 2px; display: grid; padding: 2px; color: var(--good); }

  .mark,
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }

  .mark { position: absolute; top: 3px; right: 3px; }
  .dot { display: inline-block; flex: none; background: var(--accent); }
  .keep .mark, .dot.keep { background: var(--good); }
  .check .mark, .dot.check { background: var(--warn); }
  .dot.sell { background: var(--accent); }
  .dot.gear { background: var(--faint); }

  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1-5);
    margin: var(--space-2) 0 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .plain-key { margin-left: var(--space-2); }
  .legend .dot.keep { margin-left: var(--space-2); }

  .selected {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2);
  }

  dl { display: grid; gap: 2px; margin: var(--space-2) 0 0; font-size: var(--text-sm); }
  dl div { display: flex; justify-content: space-between; gap: var(--space-2); }
  dt { color: var(--muted); }
  dd { margin: 0; font-variant-numeric: tabular-nums; }

  .verdict { margin: var(--space-2) 0 0; font-size: var(--text-sm); color: var(--muted); }
  .verdict.sell strong { color: var(--accent-text); }
  .verdict.keep strong { color: var(--good); }
  .verdict.check strong { color: var(--warn); }

  .totals {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-5, 2rem);
  }

  .totals div { display: grid; gap: 2px; }
  .totals strong { font-size: 1.35rem; font-variant-numeric: tabular-nums; }

  /* Capped so a wide window doesn't push the price far from the name. */
  section {
    margin-top: var(--space-3);
    max-width: 34rem;
  }

  h4 {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    margin: 0;
    font-size: var(--text-md);
  }

  h4 .sum { margin-left: auto; padding-right: var(--space-2); font-variant-numeric: tabular-nums; }
  .about { margin: 2px 0 var(--space-1); color: var(--faint); font-size: var(--text-xs); }

  ul { margin: 0; padding: 0; list-style: none; }

  .row {
    position: relative;
    display: grid;
    grid-template-columns: auto 28px minmax(0, 1fr) auto minmax(56px, auto) auto;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1-5) var(--space-2);
    border-top: var(--line-w) solid var(--line);
  }

  .row.active { background: var(--accent-soft); }

  /* Above the button that covers the row. */
  .sell-tick,
  .lock { position: relative; z-index: 1; cursor: pointer; }
  .sell-tick { width: 16px; height: 16px; margin: 0; accent-color: var(--accent); }
  .sell-tick:disabled { cursor: default; }
  .lock { display: grid; padding: var(--space-1); border: 0; background: transparent; color: var(--faint); }
  .lock:hover { color: var(--text); }
  .lock[aria-pressed="true"] { color: var(--good); }
  .row.selling .value { color: var(--accent-text); }

  /* The whole row picks its slot; the item's name stays a link above it. */
  .pick {
    position: absolute;
    inset: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
  }

  .pick:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }

  .icon,
  .count,
  .value,
  .what { pointer-events: none; }

  .what :global(a),
  .what :global(button) { position: relative; z-index: 1; pointer-events: auto; }

  .icon { display: grid; place-items: center; }
  .what { display: grid; min-width: 0; overflow-wrap: anywhere; }
  .why { color: var(--muted); font-size: var(--text-xs); }

  .pills { display: inline-flex; flex-wrap: wrap; gap: var(--space-1); vertical-align: middle; }
  .what .pills { margin-top: 2px; }
  .verdict .pills { margin-left: var(--space-1-5); }
  /* Above the button that covers the row, so its tip shows. */
  .pill {
    position: relative;
    z-index: 1;
    padding: 0 var(--space-2);
    border: var(--line-w) solid color-mix(in srgb, currentColor 40%, transparent);
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, currentColor 12%, transparent);
    font-size: var(--text-xs);
    line-height: 1.6;
    white-space: nowrap;
    pointer-events: auto;
  }
  .pill.quest { color: var(--ref-npc); }
  .pill.craft { color: var(--ref-skill); }
  .pill.keep { color: var(--good); }
  .pill.warn { color: var(--warn); }

  .slot-card { display: grid; gap: var(--space-1-5); width: 260px; max-width: 100%; font-size: var(--text-xs); }
  .slot-card p { margin: 0; color: var(--muted); }
  .slot-card b { color: var(--text); }
  .slot-card .stack { display: grid; gap: var(--space-1); padding-top: var(--space-1-5); border-top: var(--line-w) solid var(--line); }
  .slot-card .stack:empty { display: none; }
  .slot-card .pills { display: flex; }

  .count {
    display: grid;
    justify-items: end;
    font-variant-numeric: tabular-nums;
    font-size: var(--text-sm);
  }

  .each { color: var(--faint); font-size: var(--text-xs); }
  .value { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }

  .hint,
  .muted {
    color: var(--muted);
    font-size: var(--text-sm);
  }

  .hint { margin: var(--space-2) 0 0; }
  .market { margin-top: var(--space-2); }
  .warning { color: var(--warn); }

  .status {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    margin: 0;
  }
</style>
