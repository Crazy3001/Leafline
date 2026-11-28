<script lang="ts">
  // One section of a panel: a heading with an optional aside, then its content, ruled off from
  // the next. Panels are a stack of these.
  import type { Component, Snippet } from "svelte";

  let {
    id,
    title,
    icon: Icon,
    aside,
    last = false,
    children,
  }: { id?: string; title?: string; icon?: Component<{ size?: number }>; aside?: Snippet; last?: boolean; children: Snippet } = $props();
</script>

<section {id} class="block card" class:last>
  {#if title || aside}
    <header class="strip">
      {#if title}<h2 class="strip-title">{#if Icon}<span class="icon"><Icon size={17} /></span>{/if}{title}</h2>{/if}
      {#if aside}<span class="aside">{@render aside()}</span>{/if}
    </header>
  {/if}
  {@render children()}
</section>

<style>
  .block {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0 var(--space-3) var(--space-2);
    padding: var(--space-3) var(--space-4) var(--space-3);
  }

  /* A block inside a card or another block is a part of it, not a card of its own. */
  :global(.card) .block {
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
  }

  /* A block with no heading still keeps its space from the one above. */
  .block:not(:has(> header)) {
    padding-top: var(--space-3);
  }

  header {
    justify-content: space-between;
    margin: 0;
  }

  .icon { display: inline-flex; vertical-align: -.15em; margin-right: 8px; color: var(--accent-text); }

  h2 {
    margin: 0;
  }

  .aside {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    font-size: var(--text-xs);
    color: var(--muted);
  }
</style>
