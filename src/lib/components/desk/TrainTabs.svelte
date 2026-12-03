<script lang="ts">
  // The Train view's three pages, as one joined switch under the player bar: separate small chips
  // there were easy to miss, and a bar of large tabs took too much room.
  import { ChartLine, History, MapPinned } from "@lucide/svelte";

  import type { DeskTrain } from "$lib/desk";

  let { value, onchange }: { value: DeskTrain; onchange: (page: DeskTrain) => void } = $props();

  const PAGES = [
    { id: "session", label: "This session", icon: ChartLine },
    { id: "where", label: "Where to train", icon: MapPinned },
    { id: "log", label: "Training log", icon: History },
  ] as const;
</script>

<div class="tabs" role="group" aria-label="Train shows">
  {#each PAGES as page (page.id)}
    <button aria-pressed={page.id === value} onclick={() => onchange(page.id)}>
      <span class="icon" aria-hidden="true"><page.icon size={15} /></span>
      {page.label}
    </button>
  {/each}
</div>

<style>
  .tabs {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    max-width: 100%;
    padding: var(--space-1);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-pill);
    background: var(--surface);
  }

  button {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    height: var(--control-h);
    padding: 0 var(--space-4);
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    white-space: nowrap;
    cursor: pointer;
  }

  button:hover:not([aria-pressed="true"]) {
    background: var(--surface-2);
  }

  button:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 1px;
  }

  button[aria-pressed="true"] {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .icon {
    display: inline-flex;
    color: var(--accent-text);
  }

  [aria-pressed="true"] .icon {
    color: inherit;
  }
</style>
