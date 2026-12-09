<script lang="ts">
  // The note at the foot of the page about the game's windows. While one is being read it says so
  // and what to do meanwhile, then that it's in; otherwise a quiet "Read your …" as one is kept.
  import { Check, ScanLine, TriangleAlert } from "@lucide/svelte";

  import { openWindows, readToast, windowName, type ViewState, type ViewedWindow } from "$lib/readNotes.svelte";

  /** "Got it" is said this long, then gets out of the way of a window left open. */
  const DONE_MS = 6000;

  // While the mouse rests on an item that is what's spoken of: the windows' "mouse off it" would
  // be the wrong thing to say.
  const shown = $derived.by(() => {
    const all = Object.entries(openWindows.views) as [ViewedWindow, ViewState][];
    const item = all.filter(([w]) => w === "item");
    return item.length ? item : all;
  });
  const inState = (state: ViewState) => shown.filter(([, s]) => s === state).map(([w]) => w);
  const name = (w: Exclude<ViewedWindow, "item">) => (w === "stats" ? "Stat and Skill windows" : windowName(w));
  const list = (windows: ViewedWindow[]) => windows.filter((w) => w !== "item").map(name).join(" and ");
  const onItem = $derived(!!openWindows.views.item);

  const reading = $derived(inState("reading"));
  const stuck = $derived(inState("stuck"));
  const done = $derived(inState("done"));
  const doneKey = $derived(done.join(","));
  let faded = $state("");
  $effect(() => {
    const key = doneKey;
    if (!key) {
      faded = "";
      return;
    }
    const timer = setTimeout(() => (faded = key), DONE_MS);
    return () => clearTimeout(timer);
  });

  const status = $derived(reading.length ? "reading" : stuck.length ? "stuck" : done.length && faded !== doneKey ? "done" : null);

  /** What else can be had from the windows just read. */
  const more = $derived(
    done.includes("equip") || done.some((w) => w.startsWith("bag:"))
      ? "Rest your mouse on an item to read its stats."
      : done.includes("quests")
        ? "Scroll or switch tabs to read more."
        : "",
  );
</script>

<div class="host" role="status" aria-live="polite">
  {#if status === "reading"}
    <p class="note reading">
      <ScanLine size={18} />
      {#if onItem}
        <span><b>Reading that item…</b> Keep your mouse still on it.</span>
      {:else}
        <span><b>Reading your {list(reading)}…</b> Keep it open and still, with your mouse off it.</span>
      {/if}
    </p>
  {:else if status === "stuck"}
    <p class="note stuck">
      <TriangleAlert size={18} />
      <span><b>Couldn't read your {list(stuck)}.</b> Move your mouse off it, or close and open it again.</span>
    </p>
  {:else if status === "done"}
    <p class="note done">
      <Check size={18} />
      <span><b>{onItem ? "Got that item." : `Got your ${list(done)}.`}</b> {onItem ? "" : more}</span>
    </p>
  {:else if readToast.text}
    {#key readToast.id}
      <p class="note done"><Check size={18} /><span>{readToast.text}</span></p>
    {/key}
  {/if}
</div>

<style>
  .host {
    position: fixed;
    bottom: var(--space-4);
    left: 50%;
    z-index: 60;
    width: max-content;
    max-width: calc(100vw - 2 * var(--space-4));
    transform: translateX(-50%);
    pointer-events: none;
  }

  .note {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    overflow: hidden;
    margin: 0;
    padding: var(--space-2) var(--space-4) var(--space-2) var(--space-3);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-pill);
    background: var(--surface-raised);
    box-shadow: var(--shadow-lg);
    color: var(--text);
    font-size: var(--text-md);
    animation: rise 0.25s var(--ease);
  }

  .note :global(svg) {
    flex: none;
  }

  .reading {
    border-color: var(--accent);
  }

  .reading :global(svg) {
    color: var(--accent);
    animation: breathe 1.2s ease-in-out infinite;
  }

  /* A band of light crossing the note for as long as a window is being read. */
  .reading::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(100deg, transparent 35%, color-mix(in srgb, var(--accent) 22%, transparent) 50%, transparent 65%);
    transform: translateX(-100%);
    animation: sweep 1.8s linear infinite;
  }

  .done {
    border-color: color-mix(in srgb, var(--good) 45%, var(--control-line));
  }

  .done :global(svg) {
    color: var(--good);
  }

  .stuck :global(svg) {
    color: var(--warn);
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }

  @keyframes sweep {
    to {
      transform: translateX(100%);
    }
  }

  @keyframes breathe {
    50% {
      opacity: 0.35;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .note,
    .reading :global(svg) {
      animation: none;
    }

    .reading::after {
      display: none;
    }
  }
</style>
