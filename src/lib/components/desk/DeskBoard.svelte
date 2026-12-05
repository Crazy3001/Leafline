<script lang="ts">
  // The desk view's "My layout": boards of cards the player picks. Normally only the cards show.
  // Edit turns each into a small tile to drag or nudge, size and remove, with the cards not yet
  // on the board listed underneath, and every change can be undone.
  import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, GripVertical, MoveHorizontal, LayoutGrid, Pencil, Plus, RotateCcw, Trash2, Undo2, X } from "@lucide/svelte";
  import { tick, untrack } from "svelte";

  import {
    addCard,
    canNudge,
    CARDS,
    cardsOn,
    GROUPS,
    isBelow,
    LAYOUTS,
    MAX_BOARDS,
    MAX_NAME,
    moveCard,
    newBoardId,
    nudgeCard,
    removeCard,
    setLayout,
    sizeCard,
    spec,
    spread,
    startingBoard,
    type Board,
    type BoardLayout,
    type CardId,
    type CardSize,
    type Nudge,
    type Placed,
  } from "$lib/board";
  import { boards, edit, editBoard, showBoard, shownBoard, undo, wanted } from "$lib/board.svelte";
  import BoardCard from "$lib/components/desk/BoardCard.svelte";
  import { CARD_ICONS, type BoardLinks } from "$lib/components/desk/cards";
  import { tip } from "$lib/tip.svelte";
  import type { ItemTooltip } from "$lib/types";
  import Segmented from "$lib/ui/Segmented.svelte";

  let { links, item }: { links: BoardLinks; item: ItemTooltip | null } = $props();

  const board = $derived(shownBoard());
  let editing = $state(false);
  let root = $state<HTMLElement>();

  const unused = $derived(CARDS.filter((c) => !cardsOn(board).includes(c.id)));
  /** Out of edit mode an empty column takes no room. */
  const columns = $derived(editing ? board.columns : board.columns.filter((c) => c.length > 0));
  const bare = $derived(!cardsOn(board).length);
  const shape = $derived<BoardLayout>(
    columns.length === board.columns.length ? board.layout : columns.length > 1 ? "two" : "one",
  );

  const SIZE_NAMES: Record<CardSize, string> = { fit: "Fit", short: "Short", tall: "Tall" };

  // Adding and removing boards.
  function addBoard() {
    const prefs = $state.snapshot(boards.prefs);
    const id = newBoardId(prefs.boards);
    const blank: Board = { id, name: `Board ${prefs.boards.length + 1}`, layout: "two", columns: [[], []], below: [] };
    edit({ boards: [...prefs.boards, blank], active: id });
    editing = true;
  }

  function deleteBoard() {
    const prefs = $state.snapshot(boards.prefs);
    const at = prefs.boards.findIndex((b) => b.id === board.id);
    const rest = prefs.boards.filter((b) => b.id !== board.id);
    if (!rest.length) return;
    edit({ boards: rest, active: rest[Math.max(0, at - 1)].id });
  }

  function startOver() {
    editBoard(startingBoard(board.id, board.name));
  }

  function rename(value: string) {
    const name = value.trim().slice(0, MAX_NAME);
    if (name) editBoard({ ...$state.snapshot(board), name });
  }

  const change = (make: (b: Board) => Board) => editBoard(make($state.snapshot(board)));

  async function nudge(id: CardId, way: Nudge) {
    change((b) => nudgeCard(b, id, way));
    await tick();
    // A tile that crossed columns is a new element: put the focus back on it.
    const tile = root?.querySelector(`[data-tile="${id}"]`);
    const button = tile?.querySelector<HTMLButtonElement>(`[data-way="${way}"]:not(:disabled)`);
    (button ?? tile?.querySelector<HTMLButtonElement>("button:not(:disabled)"))?.focus();
  }

  // Dragging a tile: where it would land.
  let dragging = $state<CardId | null>(null);
  let target = $state<{ column: number; index: number } | null>(null);

  function over(event: DragEvent, column: number) {
    if (!dragging) return;
    event.preventDefault();
    const tiles = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[data-tile]")];
    const index = tiles.findIndex((t) => {
      const box = t.getBoundingClientRect();
      return event.clientY < box.top + box.height / 2;
    });
    target = { column, index: index < 0 ? tiles.length : index };
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    const id = dragging;
    const to = target;
    dragging = target = null;
    if (id && to) change((b) => moveCard(b, id, to.column, to.index));
  }

  // A link elsewhere asked for a card that is here: bring it into view and mark it for a moment.
  let flashed = $state<CardId | null>(null);
  let taken = wanted.seq;
  $effect(() => {
    if (wanted.seq === taken) return;
    taken = wanted.seq;
    const card = wanted.card;
    untrack(async () => {
      editing = false;
      flashed = card;
      await tick();
      root?.querySelector(`[data-card="${card}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      setTimeout(() => {
        if (flashed === card) flashed = null;
      }, 1400);
    });
  });

  function keys(event: KeyboardEvent) {
    if (!editing) return;
    const typing = (event.target as Element | null)?.closest?.("input, textarea, select");
    if (event.key === "Escape" && !typing) editing = false;
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !typing) {
      event.preventDefault();
      undo();
    }
  }
</script>

<svelte:window onkeydown={keys} />

{#snippet lane(cards: Placed[], at: number, label: string, hint: string)}
  {#if editing}
    <div class="column slots" class:target={target?.column === at} role="list" aria-label={label} ondragover={(e) => over(e, at)} ondrop={drop}>
      {#each cards as card, i (card.id)}
        {@const info = spec(card.id)}
        {@const Icon = CARD_ICONS[card.id]}
        {@const wide = isBelow(board, card.id)}
        <div
          class="tile"
          class:lifted={dragging === card.id}
          class:before={target?.column === at && target.index === i}
          class:after={target?.column === at && target.index === cards.length && i === cards.length - 1}
          data-tile={card.id}
          role="listitem"
          draggable="true"
          ondragstart={(e) => {
            dragging = card.id;
            e.dataTransfer?.setData("text/plain", card.id);
            if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
          }}
          ondragend={() => (dragging = target = null)}
        >
          <div class="name">
            <span class="grip" aria-hidden="true"><GripVertical size={14} /></span>
            <Icon size={15} />
            <strong>{info.title}</strong>
            <button class="icon-btn xs" aria-label="Remove {info.title}" use:tip={"Remove"} onclick={() => change((b) => removeCard(b, card.id))}><X size={13} /></button>
          </div>
          <p>{info.about}</p>
          <div class="tools">
            <div class="moves" role="group" aria-label="Move {info.title}">
              <button class="icon-btn xs" data-way="up" aria-label="Move {info.title} up" disabled={!canNudge(board, card.id, "up")} onclick={() => nudge(card.id, "up")}><ArrowUp size={12} /></button>
              <button class="icon-btn xs" data-way="down" aria-label="Move {info.title} down" disabled={!canNudge(board, card.id, "down")} onclick={() => nudge(card.id, "down")}><ArrowDown size={12} /></button>
              {#if board.columns.length > 1 && !wide}
                <button class="icon-btn xs" data-way="left" aria-label="Move {info.title} a column left" disabled={!canNudge(board, card.id, "left")} onclick={() => nudge(card.id, "left")}><ArrowLeft size={12} /></button>
                <button class="icon-btn xs" data-way="right" aria-label="Move {info.title} a column right" disabled={!canNudge(board, card.id, "right")} onclick={() => nudge(card.id, "right")}><ArrowRight size={12} /></button>
              {/if}
              <button class="icon-btn xs" aria-label="{info.title} across the full width" aria-pressed={wide} use:tip={wide ? "Back into a column" : "Run across the full width"} onclick={() => change((b) => spread(b, card.id))}><MoveHorizontal size={12} /></button>
            </div>
            {#if info.sizes.length > 1}
              <Segmented
                label="Height of {info.title}"
                size="sm"
                options={(["fit", "short", "tall"] as const).filter((s) => info.sizes.includes(s)).map((s) => ({ id: s, label: SIZE_NAMES[s] }))}
                value={card.size}
                onchange={(s) => change((b) => sizeCard(b, card.id, s))}
              />
            {/if}
          </div>
        </div>
      {:else}
        <p class="hole">{hint}</p>
      {/each}
    </div>
  {:else}
    <div class="column">
      {#each cards as card (card.id)}
        <div class="slot" class:flash={flashed === card.id} data-card={card.id}>
          <BoardCard id={card.id} size={card.size} {links} {item} />
        </div>
      {/each}
    </div>
  {/if}
{/snippet}

<div class="board" bind:this={root}>
  <div class="bar">
    {#if boards.prefs.boards.length > 1 || editing}
      <div class="boards" role="tablist" aria-label="Your boards">
        {#each boards.prefs.boards as b (b.id)}
          <button role="tab" class="chip" aria-selected={b.id === board.id} onclick={() => showBoard(b.id)}>{b.name}</button>
        {/each}
        {#if editing && boards.prefs.boards.length < MAX_BOARDS}
          <button class="btn sm ghost" onclick={addBoard}><Plus size={12} />New board</button>
        {/if}
      </div>
    {/if}
    <div class="actions">
      {#if editing}
        <button class="btn sm" disabled={!boards.past.length} onclick={undo}><Undo2 size={12} />Undo</button>
        <button class="btn sm primary" onclick={() => (editing = false)}><Check size={12} />Done</button>
      {:else}
        <button class="btn sm ghost" onclick={() => (editing = true)}><Pencil size={12} />Edit layout</button>
      {/if}
    </div>
  </div>

  {#if editing}
    <div class="settings">
      <label class="field">
        <span>Name</span>
        {#key board.id + board.name}
          <input
            value={board.name}
            maxlength={MAX_NAME}
            onchange={(e) => rename(e.currentTarget.value)}
            onkeydown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        {/key}
      </label>
      <div class="field">
        <span>Columns</span>
        <Segmented label="Columns" size="sm" options={LAYOUTS} value={board.layout} onchange={(l) => change((b) => setLayout(b, l))} />
      </div>
      <div class="field end">
        <button class="btn sm ghost" use:tip={"Put the starting cards back on this board"} onclick={startOver}><RotateCcw size={12} />Start over</button>
        {#if boards.prefs.boards.length > 1}
          <button class="btn sm ghost" onclick={deleteBoard}><Trash2 size={12} />Delete board</button>
        {/if}
      </div>
    </div>
  {/if}

  {#if !editing && bare}
    <div class="empty">
      <LayoutGrid size={24} />
      <p>This board has no cards yet.</p>
      <button class="btn primary" onclick={() => (editing = true)}><Plus size={13} />Add cards</button>
    </div>
  {:else}
    {#key board.id}
      <div class="columns {shape}">
        {#each columns as column, c (c)}
          {@render lane(column, c, `Column ${c + 1}`, "Drag a card here")}
        {/each}
      </div>
      {#if editing || board.below.length}
        {#if editing}<h2 class="lane-name">Full width</h2>{/if}
        {@render lane(board.below, board.columns.length, "Full width", "Drag a card here to run it across the page")}
      {/if}
    {/key}
  {/if}

  {#if editing}
    <section class="gallery" aria-label="Add cards">
      <h2>Add cards</h2>
      {#if !unused.length}<p class="none">Every card is on this board.</p>{/if}
      {#each GROUPS as group (group)}
        {@const offered = unused.filter((c) => c.group === group)}
        {#if offered.length}
          <h3>{group}</h3>
          <div class="offers">
            {#each offered as card (card.id)}
              {@const Icon = CARD_ICONS[card.id]}
              <button class="offer" onclick={() => change((b) => addCard(b, card.id))}>
                <Icon size={16} />
                <span><strong>{card.title}</strong><small>{card.about}</small></span>
                <Plus size={14} />
              </button>
            {/each}
          </div>
        {/if}
      {/each}
    </section>
  {/if}
</div>

<style>
  .board {
    container: board / inline-size;
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--space-3);
  }

  .bar,
  .boards,
  .actions,
  .settings,
  .field {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  .actions {
    margin-left: auto;
  }

  .chip {
    height: var(--control-h);
    padding: 0 var(--space-4);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-pill);
    background: var(--surface);
    color: var(--muted);
    font-size: var(--text-md);
    white-space: nowrap;
    cursor: pointer;
  }

  .chip:hover {
    background: var(--surface-2);
    color: var(--text);
  }

  .chip[aria-selected="true"] {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
  }

  .settings {
    gap: var(--space-3) var(--space-5);
    padding: var(--space-3) var(--space-4);
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }

  .field > span {
    color: var(--faint);
    font-size: var(--text-md);
  }

  .field.end {
    margin-left: auto;
  }

  input {
    width: 180px;
    height: var(--control-h);
    padding: 0 var(--space-3);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius);
    background: var(--bg);
    color: var(--text);
    font: inherit;
  }

  .columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: var(--space-4);
  }

  .columns.two {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .columns.wideLeft {
    grid-template-columns: minmax(0, 1.8fr) minmax(0, 1fr);
  }

  .columns.wideRight {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.8fr);
  }

  .columns.three {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  /* Too narrow for three: the third runs along under the other two. Narrower, one column. */
  @container board (max-width: 1040px) {
    .columns.three {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .columns.three > :nth-child(3) {
      grid-column: 1 / -1;
    }
  }

  @container board (max-width: 720px) {
    .columns:is(.two, .three, .wideLeft, .wideRight) {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .column {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
  }

  .slot {
    min-width: 0;
    border-radius: var(--radius-lg);
    outline: 2px solid transparent;
    outline-offset: 3px;
    transition: outline-color 0.3s;
  }

  .slot.flash {
    outline-color: var(--accent);
  }

  .lane-name {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .slots {
    align-self: stretch;
    gap: var(--space-2);
    padding: var(--space-2);
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-lg);
  }

  .slots.target {
    border-color: var(--accent);
  }

  .tile {
    display: flex;
    flex-direction: column;
    gap: var(--space-1-5);
    padding: var(--space-3);
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    cursor: grab;
  }

  .tile.lifted {
    opacity: 0.45;
  }

  .tile.before {
    box-shadow: 0 -5px 0 -2px var(--accent);
  }

  .tile.after {
    box-shadow: 0 5px 0 -2px var(--accent);
  }

  .name {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    min-width: 0;
  }

  .name strong {
    flex: 1;
    min-width: 0;
    font-weight: var(--weight-strong);
  }

  .name :global(svg) {
    flex: none;
    color: var(--accent-text);
  }

  .grip {
    display: inline-flex;
    opacity: 0.6;
  }

  .tile p {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .moves {
    display: flex;
    gap: var(--space-1);
  }

  .hole {
    margin: 0;
    padding: var(--space-5) var(--space-3);
    color: var(--faint);
    font-size: var(--text-md);
    text-align: center;
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-10) var(--space-4);
    color: var(--muted);
  }

  .empty p,
  .none {
    margin: 0;
  }

  .gallery {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .gallery h2 {
    margin: var(--space-2) 0 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
  }

  .gallery h3 {
    margin: var(--space-1) 0 0;
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .none {
    color: var(--faint);
  }

  .offers {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(250px, 100%), 1fr));
    gap: var(--space-2);
  }

  .offer {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .offer:hover {
    background: var(--surface-2);
    border-color: var(--accent);
  }

  .offer > :global(svg) {
    flex: none;
    color: var(--accent-text);
  }

  .offer span {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }

  .offer strong {
    font-weight: var(--weight-strong);
  }

  .offer small {
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .chip:focus-visible,
  .offer:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
</style>
