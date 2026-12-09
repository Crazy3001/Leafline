<script lang="ts">
  // A map's picture as large as the window allows, over a dimmed page. Zooming lives here, with
  // the + and − buttons, a double-click and dragging. Marks open their cards above it. Esc, the
  // close button or a click on the dimmed page closes it.
  import { X } from "@lucide/svelte";
  import { untrack } from "svelte";

  import { backend } from "$lib/api";
  import { bigMap, closeBigMap } from "$lib/bigmap.svelte";
  import { peek } from "$lib/peek.svelte";
  import { watchQuestLog } from "$lib/questlog.svelte";
  import type { MapDetails, MapPicture as Picture } from "$lib/types";
  import { pageZoom } from "$lib/zoom";
  import { mapFacts } from "./MapDetailsView.svelte";
  import MapPicture from "./MapPicture.svelte";

  watchQuestLog();

  const shown = $derived(bigMap.shown);
  const id = $derived(shown?.id ?? null);

  let details = $state<MapDetails | null>(null);
  let picture = $state<Picture | null>(null);
  let done = $state(false);

  $effect(() => {
    const wanted = id;
    details = null;
    picture = null;
    done = false;
    if (wanted == null) return;
    backend
      .mapCard(wanted)
      .then((result) => {
        if (wanted === id) details = result;
      })
      .catch(() => {});
    backend
      .mapPicture(wanted)
      .then((result) => {
        if (wanted === id) picture = result;
      })
      .catch(() => {})
      .finally(() => {
        if (wanted === id) done = true;
      });
  });

  let innerWidth = $state(0);
  let innerHeight = $state(0);

  /** Around the picture: the backdrop's margin, the header, the legend and the dialog's padding. */
  const AROUND = 140;
  /** The dialog is never narrower than this, however tall the map, so its header reads. */
  const NARROWEST = 440;
  const size = $derived.by(() => {
    if (!innerWidth || !innerHeight) return null;
    const z = pageZoom();
    const vw = innerWidth / z;
    const tallest = Math.max(innerHeight / z - AROUND, 160);
    const wanted = picture ? (tallest * picture.width) / picture.height + 34 : vw;
    return { tallest, width: Math.min(vw - 32, Math.max(wanted, NARROWEST)) };
  });

  const open = $derived(shown != null);
  let closer = $state<HTMLButtonElement | null>(null);
  /** A card was open when the pointer went down: that click only puts the card away. */
  let hadCard = false;

  $effect(() => {
    if (!open) return;
    const from = untrack(() => document.activeElement as HTMLElement | null);
    // Both are heard on the way down, before the card's own listeners put it away.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || peek.stack.length) return;
      e.preventDefault();
      e.stopPropagation();
      closeBigMap();
    };
    const press = () => (hadCard = peek.stack.length > 0);
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", press, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", press, true);
      if (from?.isConnected) from.focus({ preventScroll: true });
    };
  });

  $effect(() => closer?.focus({ preventScroll: true }));
</script>

<svelte:window bind:innerWidth bind:innerHeight />

{#if shown && size}
  <div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && !hadCard && closeBigMap()}>
    <div class="dialog" role="dialog" aria-modal="true" aria-label={details?.map.name ?? "Map"} style:width="{size.width}px">
      <header>
        <h2>{details?.map.name ?? "Map"}</h2>
        {#if details}<span class="facts">{mapFacts(details).join(" · ")}</span>{/if}
        <button class="close" aria-label="Close" title="Close (Esc)" bind:this={closer} onclick={closeBigMap}><X size={16} /></button>
      </header>
      {#key shown.id}
        <MapPicture
          mapId={shown.id}
          map={details?.map ?? null}
          {picture}
          {done}
          mobs={details?.mobs ?? []}
          npcs={details?.npcs ?? []}
          next={shown.next}
          tallest={size.tallest}
          large
        />
      {/key}
    </div>
  </div>
{/if}

<style>
  /* Above pinned cards and the page; cards opened from its marks go above it (see PeekHost). */
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 1500;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.7);
  }

  .dialog {
    box-sizing: border-box;
    max-height: calc(100% - var(--space-4));
    overflow: auto;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--shadow-lg);
  }

  header {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin-bottom: var(--space-2);
  }

  h2 {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .facts {
    min-width: 0;
    overflow: hidden;
    color: var(--muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .close {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--control-h);
    height: var(--control-h);
    margin-left: auto;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .close:hover {
    background: var(--surface-3);
    color: var(--text);
  }
</style>
