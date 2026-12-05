<script lang="ts">
  // A titled group of settings: its rows sit in one card, a line between each.
  import type { Snippet } from "svelte";

  let {
    title,
    lead,
    id,
    bare = false,
    children,
  }: {
    title?: string;
    lead?: string;
    id?: string;
    /** No card: for content that draws its own. */
    bare?: boolean;
    children: Snippet;
  } = $props();
</script>

<section class="group" {id}>
  {#if title}<h3>{title}</h3>{/if}
  {#if lead}<p class="lead">{lead}</p>{/if}
  <div class:box={!bare}>{@render children()}</div>
</section>

<style>
  .group {
    margin-top: var(--space-5);
  }

  h3 {
    margin: 0 0 var(--space-2);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .lead {
    margin: calc(-1 * var(--space-1)) 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .box {
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }

  .box > :global(* + *),
  .box :global(.s-set > * + *) {
    border-top: var(--line-w) solid var(--line);
  }
</style>
