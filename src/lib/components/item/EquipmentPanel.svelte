<script lang="ts">
  import { CircleHelp, ScanLine, Shirt } from "@lucide/svelte";
  import Card from "../Card.svelte";
  import Ref from "../Ref.svelte";
  import { backend } from "$lib/api";
  import { buildState, watchBuilds } from "$lib/builds.svelte";
  import { characters } from "$lib/characters.svelte";
  import { ago } from "$lib/profile.svelte";
  import { display } from "$lib/settings.svelte";
  import type { GearPiece, WornCheck, WornSlot, WornSlotCheck } from "$lib/types";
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

  let check = $state<WornCheck | null>(null);
  let pieces = $state<GearPiece[]>([]);
  let picked = $state<WornSlot | null>(null);
  let hovered = $state<WornSlot | null>(null);

  watchBuilds();
  backend.lastWorn().then((last) => (check ??= last)).catch(() => {});
  void backend.onWorn((next) => (check = next));

  $effect(() => {
    void buildState.version;
    backend
      .activeBuild(characters.active)
      .then((plan) => (pieces = plan?.build.start.pieces ?? []))
      .catch(() => (pieces = []));
  });

  const slots = $derived(PLACES.map((place) => {
    const read: WornSlotCheck | undefined = check?.slots.find((s) => s.slot === place.slot);
    const ids = read?.state.kind === "named" ? read.state.ids : [];
    const planned = ids.length ? pieces.find((p) => p.item != null && ids.includes(p.item)) ?? null : null;
    // The copy hovered in game first: its own stats. Then the build's piece for it.
    const piece = read?.read ?? planned;
    return { ...place, read, ids, piece, seen: read?.read != null, planned: planned != null };
  }));
  const active = $derived(slots.find((s) => s.slot === (hovered ?? picked)) ?? null);
  const worn = $derived(slots.filter((s) => s.ids.length).length);
</script>

<Card title="Equipment">
  {#snippet aside()}
    {#if check}<span class="muted">Read {ago(check.at)}</span>{/if}
  {/snippet}
  {#if check?.problem}<p class="hint warning" role="status">{check.problem}</p>{/if}
  {#if check}
    <div class="equipment">
      <ol class="window" aria-label="Equipment window" onpointerleave={() => (hovered = null)}>
        {#each slots as s (s.slot)}
          {@const kind = s.read?.state.kind ?? "empty"}
          <li class="cell" style:grid-column={s.col} style:grid-row={s.row}>
            {#if kind === "empty"}
              <span class="empty-cell" aria-label={`${s.label}, nothing worn`}><span class="slot-name">{s.label}</span></span>
            {:else}
              {@const name = s.read?.state.kind === "named" ? s.read.state.name : "Unrecognized item"}
              <button class:active={active?.slot === s.slot} class:read={s.seen}
                aria-label={`${s.label}: ${name}`}
                aria-pressed={picked === s.slot}
                onpointerenter={() => (hovered = s.slot)}
                onfocus={() => (hovered = s.slot)}
                onblur={() => (hovered = null)}
                onclick={() => (picked = s.slot)}>
                {#if s.ids.length}
                  <Pic kind="item" id={s.ids[0]} size={32}>
                    {#snippet fallback()}<Shirt size={21} />{/snippet}
                  </Pic>
                {:else if s.read?.icon && display.showPictures}
                  <img src={`data:image/png;base64,${s.read.icon}`} alt="" width="31" height="31" />
                {:else}
                  <CircleHelp size={21} />
                {/if}
                {#if s.seen}<span class="read-dot" title="Stats read in game"><ScanLine size={11} /></span>{/if}
              </button>
            {/if}
          </li>
        {/each}
      </ol>

      <div class="detail" aria-live="polite">
        {#if active?.read?.state.kind === "named"}
          <div class="name"><Ref kind="item" id={active.ids[0]} name={active.read.state.name} /></div>
          {#if active.ids.length > 1}<p class="hint">Drawn the same as {active.ids.length - 1} other item{active.ids.length > 2 ? "s" : ""}.</p>{/if}
          {#if active.piece}
            <p class="source" class:seen={active.seen}>
              {#if active.seen}<ScanLine size={12} /> This copy, read in game{:else}From your build{/if}
            </p>
            {#if active.piece.stats.length}
              <ul class="stats">
                {#each active.piece.stats as stat (stat.label)}
                  <li><span>{stat.label}</span><strong>{stat.value > 0 ? "+" : ""}{stat.value}</strong></li>
                {/each}
              </ul>
            {/if}
            <p class="hint">
              {#if active.piece.upgrades}{active.piece.upgrades} scroll{active.piece.upgrades === 1 ? "" : "s"} passed · {/if}
              {#if active.piece.slotsLeft != null}{active.piece.slotsLeft} slot{active.piece.slotsLeft === 1 ? "" : "s"} left · {/if}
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
    <p class="hint">Rings, pendant, face and eye slots aren’t read yet.</p>
  {:else}
    <p class="hint">Open your Equipment window (Equip tab) in game and hold it still. Leafline fills in what you wear and keeps your build in step.</p>
  {/if}
</Card>

<style>
  .equipment {
    display: flex;
    flex-wrap: wrap;
    align-items: start;
    gap: var(--space-3);
  }

  .window {
    display: grid;
    grid-template-columns: repeat(5, 44px);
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

  .slot-name {
    font-size: 0.625rem;
    color: var(--faint);
  }

  .detail {
    flex: 1 1 180px;
    min-width: 0;
  }

  .name { margin: 0; font-weight: 600; }

  .source {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    margin: var(--space-1) 0 0;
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
  .warning { color: var(--warn); }
</style>
