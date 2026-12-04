<script lang="ts">
  // A list's filters on one line, over it: a pill each, wrapping when narrow, with Reset once
  // any is set. Pills are `Pick` and `LevelRange`; a `button.pill` or `label.pill` matches them.
  import type { Snippet } from "svelte";

  let {
    pinned = false,
    narrowed = false,
    onreset,
    children,
  }: {
    pinned?: boolean;
    /** Whether anything is set that Reset would clear. */
    narrowed?: boolean;
    onreset?: () => void;
    children: Snippet;
  } = $props();
</script>

<div class="line" class:pinned role="group" aria-label="Filters">
  {@render children()}
  {#if narrowed && onreset}<button class="reset" onclick={onreset}>Reset</button>{/if}
</div>

<style>
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1-5);
    margin-bottom: var(--space-2);
    padding: var(--space-2) var(--space-3) 0;
  }

  .line.pinned {
    padding: 0;
  }

  .line :global(.pill) {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    height: 28px;
    padding: 0 var(--space-2) 0 var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-pill);
    background: var(--surface);
    color: var(--muted);
    font: inherit;
    font-size: var(--text-xs);
    white-space: nowrap;
    cursor: pointer;
  }

  .line :global(.pill:focus-within),
  .line :global(.pill:hover) {
    border-color: color-mix(in srgb, var(--accent) 60%, transparent);
    color: var(--text);
  }

  .line :global(.pill.set) {
    border-color: color-mix(in srgb, var(--accent) 55%, transparent);
    background: var(--accent-soft);
    color: var(--accent-text-strong);
  }

  .reset {
    padding: 0 var(--space-1);
    border: 0;
    background: transparent;
    color: var(--muted);
    font-size: var(--text-xs);
    cursor: pointer;
  }

  .reset:hover,
  .reset:focus-visible {
    color: var(--text);
    text-decoration: underline;
    outline: none;
  }
</style>
