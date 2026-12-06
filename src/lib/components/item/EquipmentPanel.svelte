<script lang="ts">
  import ReadMark from "$lib/ui/ReadMark.svelte";
  import { flash } from "$lib/flash";
  import GhostSlots from "$lib/ui/GhostSlots.svelte";
  import { isWeb } from "$lib/platform";
  import { CircleHelp, ScanLine, Shirt } from "@lucide/svelte";
  import Card from "../Card.svelte";
  import Ref from "../Ref.svelte";
  import CopyStats from "./CopyStats.svelte";
  import ReadAgain from "$lib/components/ReadAgain.svelte";
  import { backend } from "$lib/api";
  import { buildState, watchBuilds } from "$lib/builds.svelte";
  import { characters } from "$lib/characters.svelte";
  import { attackSpeedText } from "$lib/format";
  import { ago } from "$lib/profile.svelte";
  import { display } from "$lib/settings.svelte";
  import type { Snippet } from "svelte";
  import type { GearPiece, ItemRecord, SlotGear, WornCheck, WornSlot, WornSlotCheck } from "$lib/types";
  import Pic from "$lib/ui/Pic.svelte";

  /** Each slot's column and row, as the game's Equipment window lays them out. */
  const PLACES: { slot: WornSlot; label: string; col: number; row: number }[] = [
    { slot: "Hat", label: "Hat", col: 3, row: 1 },
    { slot: "Earring", label: "Earring", col: 4, row: 2 },
    { slot: "Cape", label: "Cape", col: 1, row: 3 },
    { slot: "Top", label: "Top", col: 2, row: 3 },
    { slot: "Weapon", label: "Weapon", col: 4, row: 3 },
    { slot: "Shield", label: "Shield", col: 5, row: 3 },
    { slot: "Glove", label: "Gloves", col: 1, row: 4 },
    { slot: "Bottom", label: "Bottom", col: 2, row: 4 },
    { slot: "Shoes", label: "Shoes", col: 2, row: 5 },
  ];

  let {
    bare = false,
    outfit = null,
    plan,
  }: {
    /** Inside a card that is already titled. */
    bare?: boolean;
    /** The build's gear slot by slot: worn as saved, and what the plan has next. */
    outfit?: SlotGear[] | null;
    /** The build's rows for the slot shown, the items already shown above them, and what shows them. */
    plan?: Snippet<[SlotGear, number[] | null, Snippet]>;
  } = $props();

  let read = $state<WornCheck | null>(null);
  let pieces = $state<GearPiece[]>([]);
  let picked = $state<WornSlot | null>(null);
  let hovered = $state<WornSlot | null>(null);

  watchBuilds();
  const same = (a: string | null, b: string | null) => a?.trim().toLowerCase() === b?.trim().toLowerCase();
  /** Only ever the character looked at: another's gear is not shown as theirs. */
  const check = $derived(read && (!characters.active || !read.character || same(read.character, characters.active)) ? read : null);
  void backend.onWorn((next) => (read = next));

  // Each character's last read is kept, so it is here before the window is opened again.
  $effect(() => {
    const who = characters.active;
    backend
      .lastWorn(who)
      .then((last) => {
        if (who === characters.active) read = last;
      })
      .catch(() => {});
  });

  $effect(() => {
    void buildState.version;
    backend
      .activeBuild(characters.active)
      .then((plan) => (pieces = plan?.build.start.pieces ?? []))
      .catch(() => (pieces = []));
  });

  /** The build's row for a place; an overall stands where the top does. */
  function rowFor(slot: WornSlot): SlotGear | null {
    const own = outfit?.find((r) => r.slot === slot) ?? null;
    if (slot !== "Top") return own;
    const overall = outfit?.find((r) => r.slot === "Overall") ?? null;
    return overall && (overall.wearing || !own?.wearing) ? overall : own;
  }

  const slots = $derived(PLACES.map((place) => {
    const read: WornSlotCheck | undefined = check?.slots.find((s) => s.slot === place.slot);
    const gear = rowFor(place.slot);
    // Where the window showed nothing, or wasn't read, what the build says is worn fills the slot.
    const saved = !read || read.state.kind === "empty" ? (gear?.wearing ?? null) : null;
    const ids = read?.state.kind === "named" ? read.state.ids : saved?.item != null ? [saved.item] : [];
    const planned = ids.length ? pieces.find((p) => p.item != null && ids.includes(p.item)) ?? null : null;
    // The copy hovered in game first: its own stats. Then the build's piece for it.
    const piece = read?.read ?? planned;
    const name = read?.state.kind === "named" ? read.state.name : (saved?.name ?? null);
    const filled = (read != null && read.state.kind !== "empty") || saved != null;
    return { ...place, read, gear, ids, piece, name, filled, seen: read?.read != null, planned: planned != null };
  }));
  /** With a plan, one slot is always shown: the first it has something new for, else the weapon. */
  const fallback = $derived(outfit ? (slots.find((s) => s.gear?.next) ?? slots.find((s) => s.slot === "Weapon") ?? null) : null);
  const active = $derived(slots.find((s) => s.slot === (hovered ?? picked)) ?? fallback);
  const worn = $derived(slots.filter((s) => s.filled).length);

  /** The item data for the slot shown: its type, and a weapon's speed. */
  let record = $state<ItemRecord | null>(null);
  const activeId = $derived(active?.ids[0] ?? null);
  $effect(() => {
    const id = activeId;
    record = null;
    if (id == null) return;
    backend
      .itemRecord(id)
      .then((found) => {
        if (id === activeId) record = found;
      })
      .catch(() => {});
  });
  const itemType = $derived(active?.piece?.itemType ?? record?.weaponType ?? record?.slot ?? null);
</script>

{#snippet body()}
  {#if check?.problem}<p class="hint warning" role="status">{check.problem}</p>{/if}
  {#if check || outfit}
    <div class="equipment">
      <ol class="window" class:unread={isWeb && !check} aria-label="Equipment window" onpointerleave={() => (hovered = null)}>
        {#each slots as s (s.slot)}
          <li class="cell" style:grid-column={s.col} style:grid-row={s.row}>
            {#if !s.filled && !s.gear}
              <span class="empty-cell" aria-label={`${s.label}, nothing worn`}><span class="slot-name">{s.label}</span></span>
            {:else}
              <button use:flash={[characters.active, s.name]} class:active={active?.slot === s.slot} class:read={s.seen} class:vacant={!s.filled}
                aria-label={`${s.label}: ${s.filled ? (s.name ?? "Unrecognized item") : "nothing worn"}${s.gear?.next ? ", the plan has a next piece" : ""}`}
                aria-pressed={picked === s.slot}
                onpointerenter={() => (hovered = s.slot)}
                onfocus={() => (hovered = s.slot)}
                onblur={() => (hovered = null)}
                onclick={() => (picked = s.slot)}>
                {#if !s.filled}
                  <span class="slot-name">{s.label}</span>
                {:else if s.ids.length}
                  <Pic kind="item" id={s.ids[0]} size={32}>
                    {#snippet fallback()}<Shirt size={21} />{/snippet}
                  </Pic>
                {:else if s.read?.icon && display.showPictures}
                  <img src={`data:image/png;base64,${s.read.icon}`} alt="" width="31" height="31" />
                {:else}
                  <CircleHelp size={21} />
                {/if}
                {#if s.seen}<span class="read-dot" title="Stats read in game"><ScanLine size={11} /></span>{/if}
                {#if s.gear?.next}<span class="next-dot" title="The plan has a next piece"></span>{/if}
              </button>
            {/if}
          </li>
        {/each}
      </ol>

      <div class="detail" aria-live="polite">
        {#if active?.gear && plan}
          <!-- Read in game, but not the build's piece: its own numbers show here. -->
          {@const other = active.read?.state.kind === "named" && !(active.gear.wearing?.item != null && active.ids.includes(active.gear.wearing.item)) ? active.read.state.name : null}
          <div class="head">
            <p class="name">{active.label}</p>
            {#if active.seen}<span class="seen-tag" title="These stats were read from this item in game"><ScanLine size={12} />Read in game</span>{/if}
          </div>
          <!-- Handed to the plan's rows, so it heads their column and the later upgrades beside it start
               level with the slot's name, whichever slot is shown. -->
          {#snippet above()}
            {#if active.read?.state.kind === "unknown"}
              <p class="hint">Something is worn here that Leafline hasn’t matched to an item yet.</p>
            {:else if other}
              <p class="hint">Wearing <Ref kind="item" id={active.ids[0]} name={other} /></p>
              {#if active.piece}<CopyStats piece={{ ...active.piece, item: active.ids[0] }} />{/if}
            {/if}
          {/snippet}
          {@render plan(active.gear, other ? active.ids : null, above)}
        {:else if active?.read?.state.kind === "named"}
          <div class="name"><Ref kind="item" id={active.ids[0]} name={active.read.state.name} /></div>
          {#if active.ids.length > 1}<p class="hint">Drawn the same as {active.ids.length - 1} other item{active.ids.length > 2 ? "s" : ""}.</p>{/if}
          {#if itemType || record?.attackSpeed != null}
            <ul class="stats">
              {#if itemType}<li><span>Type</span><strong>{itemType}</strong></li>{/if}
              {#if record?.attackSpeed != null}<li><span>Attack speed</span><strong>{attackSpeedText(record.attackSpeed)}</strong></li>{/if}
            </ul>
          {/if}
          {#if active.piece}
            <CopyStats piece={{ ...active.piece, item: active.ids[0] }} />
            <p class="source" class:seen={active.seen}>
              {#if active.seen}<ScanLine size={12} /> Stats read from this item in game.{:else}The usual numbers for this item, as saved in your build.{/if}
            </p>
            <p class="hint">
              {#if !active.seen}Hover it in game to read this copy’s own stats.{:else if !active.planned}Plan a build to keep it there.{:else}Kept in your build.{/if}
            </p>
          {:else}
            <p class="hint">Hover it in game to read this copy’s own stats. Plan a build to keep what you wear in it.</p>
          {/if}
        {:else if active?.read?.state.kind === "unknown"}
          <p class="name">{active.label}</p>
          <p class="hint">Something is worn here that Leafline hasn’t matched to an item yet.</p>
        {:else}
          <p class="hint">{worn} of {PLACES.length} slots worn. Point to a slot to see what’s in it.</p>
        {/if}
      </div>
    </div>
    <p class="footnote">{check ? "" : "Open your Equipment window (Equip tab) in game and hold it still to fill this in. "}Rings, pendant, face and eye slots aren’t read yet.</p>
  {:else}
    {#if isWeb}<GhostSlots count={10} columns={5} />{/if}
    <p class="hint">Open your Equipment window (Equip tab) in game and hold it still. Leafline fills in what you wear and keeps your build in step.</p>
  {/if}
{/snippet}

{#if bare}
  {#if check || isWeb}<p class="muted age">{#if isWeb}<ReadMark part="equip" at={check?.at} hint />{:else if check}Read {ago(check.at)}{/if} {#if check}<ReadAgain window="worn" ondone={() => (read = null)} />{/if}</p>{/if}
  {@render body()}
{:else}
  <Card title="Equipment">
    {#snippet aside()}
      {#if isWeb}<ReadMark part="equip" at={check?.at} />{:else if check}<span class="muted">Read {ago(check.at)}</span>{/if}
      {#if check}<ReadAgain window="worn" ondone={() => (read = null)} />{/if}
    {/snippet}
    {@render body()}
  </Card>
{/if}

<style>
  /* Not read from the game yet: what shows is the build's, greyed. */
  .window.unread {
    filter: grayscale(1);
    opacity: 0.65;
  }

  .equipment {
    display: flex;
    flex-wrap: wrap;
    align-items: start;
    gap: var(--space-3);
  }

  .window {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 44px));
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
    grid-template-rows: repeat(5, 44px);
    gap: var(--space-1-5);
    margin: 0;
    padding: var(--space-2);
    list-style: none;
    border-radius: var(--radius);
    background: var(--bg);
    border: var(--line-w) solid var(--line);
  }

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
  .cell button.read { color: var(--good); }
  .cell img { image-rendering: pixelated; }
  .empty-cell { background: color-mix(in srgb, var(--surface) 48%, var(--bg)); }

  .age { margin: 0; }
  .cell button.vacant { background: color-mix(in srgb, var(--surface) 48%, var(--bg)); }
  .cell button.vacant.active { background: var(--accent-soft); }

  .next-dot {
    position: absolute;
    right: 3px;
    bottom: 3px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent);
  }

  .slot-name {
    font-size: 0.625rem;
    color: var(--faint);
  }

  .detail {
    flex: 1 1 240px;
    min-width: 0;
  }

  .name { margin: 0; font-weight: 600; }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .seen-tag {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--good);
    font-size: var(--text-xs);
  }

  .footnote {
    margin: var(--space-2) 0 0;
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .source {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    margin: var(--space-2) 0 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .source.seen { color: var(--good); }

  .read-dot {
    position: absolute;
    top: 2px;
    left: 2px;
    display: grid;
    padding: 2px;
    border-radius: var(--radius-sm);
    background: var(--surface);
  }

  .stats {
    display: grid;
    max-width: 280px;
    gap: 2px;
    margin: var(--space-2) 0 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-sm);
  }

  .stats li { display: flex; justify-content: space-between; gap: var(--space-2); }
  .stats strong { font-variant-numeric: tabular-nums; }

  .hint,
  .muted {
    color: var(--muted);
    font-size: var(--text-sm);
  }

  .hint { margin: var(--space-2) 0 0; }
  .source + .hint { margin-top: var(--space-1); }
  .warning { color: var(--warn); }
</style>
