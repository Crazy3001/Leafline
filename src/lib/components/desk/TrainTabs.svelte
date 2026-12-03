<script lang="ts">
  // The Train view's three pages, as a bar of large tabs across the view: small chips under the
  // player bar were easy to miss. Each says in a few words what is behind it.
  import { ChartLine, History, MapPinned } from "@lucide/svelte";

  import type { DeskTrain } from "$lib/desk";

  let { value, onchange }: { value: DeskTrain; onchange: (page: DeskTrain) => void } = $props();

  const PAGES = [
    { id: "session", label: "This session", hint: "How you're doing now", icon: ChartLine },
    { id: "where", label: "Where to train", hint: "Maps ranked for you", icon: MapPinned },
    { id: "log", label: "Training log", hint: "Past sessions and records", icon: History },
  ] as const;
</script>

<div class="tabs" role="group" aria-label="Train shows">
  {#each PAGES as page (page.id)}
    <button class="card" aria-pressed={page.id === value} onclick={() => onchange(page.id)}>
      <span class="icon"><page.icon size={20} /></span>
      <span class="words">
        <span class="label">{page.label}</span>
        <span class="hint">{page.hint}</span>
      </span>
    </button>
  {/each}
</div>

<style>
  .tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
    width: 100%;
    container-type: inline-size;
  }

  button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    min-width: 0;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    color: var(--muted);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  button:hover:not([aria-pressed="true"]) {
    background: var(--surface-2);
    color: var(--text);
  }

  button:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 1px;
  }

  /* The open page: ringed and underlined in the accent, so it reads as the tab you're on. */
  button[aria-pressed="true"] {
    border-color: var(--accent);
    box-shadow: inset 0 -3px 0 var(--accent);
    color: var(--text);
  }

  .icon {
    display: inline-flex;
    flex: none;
  }

  [aria-pressed="true"] .icon {
    color: var(--accent-text);
  }

  .words {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .label {
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
  }

  .hint {
    color: var(--muted);
    font-size: var(--text-xs);
  }

  /* Narrow: the names alone. */
  @container (max-width: 560px) {
    .icon,
    .hint {
      display: none;
    }

    .label {
      font-size: var(--text-md);
      text-align: center;
    }
  }
</style>
