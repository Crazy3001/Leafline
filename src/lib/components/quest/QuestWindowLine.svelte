<script lang="ts">
  // The website's line under the Quests controls while the game's Quest window is open: that it is
  // being read and what to do meanwhile, then that this view is in.
  import { Check, ScanLine, TriangleAlert } from "@lucide/svelte";

  import { isWeb } from "$lib/platform";
  import { profile } from "$lib/profile.svelte";
  import { questWindow } from "$lib/readNotes.svelte";

  const view = $derived(isWeb && profile.live ? questWindow.view : "");
</script>

<div role="status">
  {#if view}
    <p class={view}>
      {#if view === "reading"}
        <ScanLine size={16} />
        <span><b>Reading your Quest window…</b> Keep it open and still, with your mouse off it. It can take several seconds.</span>
      {:else if view === "done"}
        <Check size={16} />
        <span><b>Got this view.</b> Scroll or switch tabs to read more.</span>
      {:else}
        <TriangleAlert size={16} />
        <span><b>Couldn't read this view.</b> Move your mouse off the Quest window, or scroll a little.</span>
      {/if}
    </p>
  {/if}
</div>

<style>
  p {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    overflow: hidden;
    margin: 0 0 var(--space-3);
    padding: var(--space-2) var(--space-3);
    color: var(--muted);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-pill);
    background: var(--surface);
    font-size: var(--text-sm);
  }

  p :global(svg) {
    flex: none;
  }

  b {
    color: var(--text);
  }

  .reading {
    border-color: color-mix(in srgb, var(--accent) 55%, transparent);
    background: var(--accent-soft);
  }

  .reading :global(svg) {
    color: var(--accent);
    animation: breathe 1.2s ease-in-out infinite;
  }

  /* A band of light crossing the line for as long as the window is being read. */
  .reading::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(100deg, transparent 35%, color-mix(in srgb, var(--accent) 22%, transparent) 50%, transparent 65%);
    transform: translateX(-100%);
    animation: sweep 1.8s linear infinite;
    pointer-events: none;
  }

  .done :global(svg) {
    color: var(--good);
  }

  .stuck :global(svg) {
    color: var(--warn);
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
    .reading::after {
      display: none;
    }

    .reading :global(svg) {
      animation: none;
    }
  }
</style>
