<script lang="ts">
  // One panel pinned into a small window of its own. It stays on screen while the overlay is
  // hidden and sizes itself to what it shows, until the player resizes it by hand.
  import { tip } from "$lib/tip.svelte";
  import { AppWindow, Lock, Minimize2, PinOff } from "@lucide/svelte";
  import { onMount, tick, untrack } from "svelte";

  import { page } from "$app/state";
  import { backend } from "$lib/api";
  import { peek } from "$lib/peek.svelte";
  import NextStep from "$lib/components/NextStep.svelte";
  import PanelView from "$lib/components/PanelView.svelte";
  import { PIN_MAX_HEIGHT, PIN_WIDTH, pinId, pinInfo } from "$lib/panels";
  import { live, watchLive } from "$lib/readings.svelte";
  import { watchTyping } from "$lib/typing";
  import { display, watchSettings } from "$lib/settings.svelte";
  import type { PinId } from "$lib/types";
  import { followTrip } from "$lib/wayfinder.svelte";
  import { place, regionHue, watchRegion } from "$lib/region.svelte";
  import IconButton from "$lib/ui/IconButton.svelte";

  const panel = $derived<PinId>(pinId(page.params.panel) ?? "character");
  /** Taller than this, the panel scrolls instead of growing. */
  const maxHeight = $derived(PIN_MAX_HEIGHT[panel]);
  /** The route's height always follows what it shows, since its drop-downs open and close as
   *  you go: a size set by hand keeps only its width. */
  const followsHeight = $derived(panel === "route");
  const info = $derived(pinInfo(panel));
  const Icon = $derived(info.icon);
  /** The region you're in, washed behind the header as in the overlay's player bar. */
  const hue = $derived(regionHue(place.region));
  /** Whether the figures below follow the game right now, as a dot in the header. */
  const reading = $derived(live.liveStatus.state === "reading");

  let frame = $state<HTMLElement>();
  let body = $state<HTMLElement>();
  let content = $state<HTMLElement>();

  /** A size set by hand, in the page's own units so it follows the size setting. */
  let sized = $state<{ width: number; height: number } | null>(storedSize());
  /** Content taller than the panel's cap: the body scrolls. Otherwise it never shows a scrollbar,
   *  because the window can come out a fraction of a pixel short of the content (display scaling
   *  rounds it), and a scrollbar narrows the content, which refits the window, which can drop the
   *  scrollbar again: the content then shakes sideways while the window keeps its size. */
  let capped = $state(false);
  /** The last size asked for, so an unchanged fit doesn't set the window again. */
  let lastFit = "";

  function setWindow(width: number, height: number) {
    const key = `${width}x${height}`;
    if (key === lastFit) return;
    lastFit = key;
    backend.fitWindow(width, height);
  }

  function storedSize() {
    try {
      return JSON.parse(localStorage.getItem(sizeKey()) ?? "null");
    } catch {
      return null;
    }
  }

  function sizeKey() {
    return `leafline.pin.size.${panel}`;
  }

  function keepSize(size: typeof sized) {
    sized = size;
    // The window was sized by hand: whatever was last asked for no longer holds.
    lastFit = "";
    try {
      if (size) localStorage.setItem(sizeKey(), JSON.stringify(size));
      else localStorage.removeItem(sizeKey());
    } catch {
      // A convenience only.
    }
  }

  /** Back to following the content. It is measured once the page has let go of the set height. */
  async function fitToContent() {
    keepSize(null);
    await tick();
    fit();
  }

  /** Sizes the window to the content, or to the player's size if they set one. The window is sized in screen units, the page in zoomed ones. */
  function fit() {
    if (sized && !followsHeight) {
      setWindow(sized.width * display.scale, sized.height * display.scale);
      return;
    }
    if (!frame || !body) return;
    const natural = Math.ceil(frame.offsetHeight - body.clientHeight + body.scrollHeight);
    capped = natural > maxHeight;
    // A link card needs room: the window grows to its cap while one is open.
    const height = peek.stack.length ? maxHeight : Math.min(maxHeight, natural);
    setWindow((sized?.width ?? PIN_WIDTH) * display.scale, height * display.scale);
  }

  // Clicks leave the game focused; typing in a box takes focus while it lasts.
  onMount(() => watchTyping());

  onMount(() => {
    watchLive();
    watchSettings();
    watchRegion();
    if (panel === "route") followTrip();
    const resized = backend.onPinResized(([width, height]) => {
      keepSize({ width: width / display.scale, height: height / display.scale });
      // The route takes the new width, and its height goes back to fitting what it shows.
      if (followsHeight) fit();
    });
    // Follow the content: grow and shrink the window as readings change. Not while it has a set
    // size, which a drag in progress would otherwise be pulled back to; the route's height always
    // follows.
    const observer = new ResizeObserver(() => {
      if (!sized || followsHeight) fit();
    });
    if (content) observer.observe(content);
    return () => {
      observer.disconnect();
      resized.then((stop) => stop());
    };
  });

  // A new size setting changes the zoom but not the page's own measurements.
  $effect(() => {
    void display.scale;
    untrack(fit);
  });

  // Opening or closing a link card refits the window.
  $effect(() => {
    void peek.stack.length;
    untrack(fit);
  });
</script>

<svelte:head><title>Leafline · {info.title}</title></svelte:head>

<div
  class="frame"
  class:locked={live.status.clickThrough}
  class:sized={sized && !followsHeight}
  style:opacity={display.opacity * (live.status.clickThrough ? 0.85 : 1)}
  bind:this={frame}
>
  <header class:washed={hue != null} style:--region-hue={hue} data-tauri-drag-region>
    <span class="title" data-tauri-drag-region>
      <span class="glyph" data-tauri-drag-region><Icon size={12} /></span>
      <span data-tauri-drag-region>{info.title}</span>
      {#if panel !== "route"}
        <span
          class="dot"
          class:on={reading}
          use:tip={reading ? "Following the game" : "Not reading the game: these are the last figures read"}
          data-tauri-drag-region
        ></span>
      {/if}
    </span>
    {#if live.status.clickThrough}
      <span class="lock" use:tip={"Locked: clicks go through to the game"}><Lock size={11} /></span>
    {:else}
      <span class="actions">
        {#if sized}
          <IconButton label="Fit to contents" size="sm" onclick={fitToContent}><Minimize2 size={13} /></IconButton>
        {/if}
        <IconButton label={panel === "route" ? "Open the Map tab" : `Open the ${info.title} tab`} size="sm" onclick={() => backend.showPanel(panel)}
          ><AppWindow size={13} /></IconButton
        >
        <IconButton label="Unpin" size="sm" onclick={() => backend.unpinPanel(panel)}><PinOff size={13} /></IconButton>
      </span>
    {/if}
  </header>
  <div class="body" class:scrolls={capped} bind:this={body}>
    <div bind:this={content}>
      {#if panel === "route"}
        <NextStep variant="pin" />
      {:else}
        <PanelView {panel} analysis={live.analysis} session={live.session} pinned />
      {/if}
    </div>
  </div>
</div>

<style>
  :global(html),
  :global(body) {
    background: transparent;
    overflow: hidden;
  }

  /* The window is one card: the header band on top, the panel under it. */
  .frame {
    display: flex;
    flex-direction: column;
    max-height: calc(100vh / var(--page-zoom, 1));
    background: var(--surface);
    border: var(--line-w) solid var(--window-line);
    border-radius: var(--radius-lg);
    color: var(--text);
    overflow: hidden;
    transition: opacity 0.2s ease;
  }

  .frame.sized {
    height: calc(100vh / var(--page-zoom, 1));
  }

  .sized .body {
    flex: 1;
  }

  header {
    position: relative;
    isolation: isolate;
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    height: 34px;
    padding: 0 var(--space-1) 0 var(--space-2);
    border-bottom: 1px solid var(--border);
    background: var(--header-bg);
    user-select: none;
    cursor: grab;
  }

  /* The region you're in, as a soft glow from the top left, as in the overlay's player bar. */
  header::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    background: radial-gradient(70% 220% at 0% 0%, hsl(var(--region-hue) 62% 52% / 0.24), transparent 75%);
    opacity: 0;
    transition: opacity 0.8s ease;
    pointer-events: none;
  }

  header.washed::before {
    opacity: 1;
  }

  .title {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    min-width: 0;
    color: var(--header-text, var(--text));
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .glyph {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    color: var(--accent-text);
  }

  .dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--faint);
    opacity: 0.6;
  }

  .dot.on {
    background: var(--good);
    opacity: 1;
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--good) 22%, transparent);
  }

  .actions {
    display: inline-flex;
    flex: none;
    gap: 1px;
  }

  /* Quiet over the game; full strength once the pointer comes. */
  .actions :global(.icon-btn) {
    color: var(--header-faint, var(--faint));
    opacity: 0.55;
    transition:
      opacity 0.15s ease,
      color 0.15s ease;
  }

  .frame:hover .actions :global(.icon-btn),
  .actions :global(.icon-btn:focus-visible) {
    opacity: 1;
  }

  .lock {
    display: inline-grid;
    place-items: center;
    width: 28px;
    color: var(--header-faint, var(--faint));
  }

  .body {
    min-height: 0;
    padding: var(--space-2) var(--space-3) var(--space-3);
    overflow-y: hidden;
  }

  /* A pinned window is the card, so the sections inside it stay flat. */
  .body :global(.block.card) {
    margin: 0;
    padding: var(--space-2) 0;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
  }

  .body.scrolls,
  .sized .body {
    overflow-y: auto;
  }
</style>
