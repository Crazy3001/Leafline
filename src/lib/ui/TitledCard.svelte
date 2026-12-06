<script lang="ts">
  // A card with a coloured icon beside its title, and a link on the right to where it goes in full.
  // The desk view's Now is built of these; the colour says what kind of thing the card is about.
  import { ChevronRight } from "@lucide/svelte";
  import type { Component, Snippet } from "svelte";

  let {
    title,
    icon,
    tone = "leaf",
    more = null,
    onmore,
    aside,
    mark,
    children,
    class: extra = "",
  }: {
    title: string;
    icon: Component<{ size?: number }>;
    /** The icon's colour: gold for EXP and you, leaf for steps, blue for time, rose for quests, violet for places. */
    tone?: "gold" | "leaf" | "blue" | "rose" | "violet";
    /** The link's words, e.g. "Train". */
    more?: string | null;
    onmore?: () => void;
    /** Instead of the link: something quiet on the right. */
    aside?: Snippet;
    /** Beside the title: how fresh what the card shows is (ReadMark). */
    mark?: Snippet;
    children: Snippet;
    class?: string;
  } = $props();

  const Icon = $derived(icon);
</script>

<section class="tcard card {extra}" aria-label={title}>
  <header class="t">
    <span class="badge-ic {tone}" aria-hidden="true"><Icon size={17} /></span>
    <h2>{title}</h2>
    {@render mark?.()}
    {#if aside}<span class="aside">{@render aside()}</span>{:else if more && onmore}<button class="more" onclick={onmore}>{more}<ChevronRight size={15} /></button>{/if}
  </header>
  {@render children()}
</section>

<style>
  .tcard {
    container: tcard / inline-size;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
    padding: var(--space-4) var(--space-5) var(--space-5);
    border-radius: var(--radius-lg);
  }

  :global(:where(html[data-theme^="website-"])) .tcard {
    padding: 0 var(--space-4) var(--space-4);
  }

  .t {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  :global(:where(html[data-theme^="website-"])) .t {
    margin: 0 calc(-1 * var(--space-4));
    padding: 9px var(--space-4);
    background: linear-gradient(to right, var(--surface-2), var(--surface));
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    border-bottom: 1px solid var(--border);
  }

  h2 {
    margin: 0;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .badge-ic {
    display: grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: var(--radius);
  }

  :global(:where(html[data-theme^="website-"])) .badge-ic {
    color: var(--accent-text);
    width: 20px;
    height: 24px;
  }

  :global(:where(html:not([data-theme^="website-"]))) .gold {
    background: color-mix(in srgb, var(--exp) 20%, transparent);
    color: var(--exp-text);
  }

  :global(:where(html:not([data-theme^="website-"]))) .leaf {
    background: var(--accent-soft);
    color: var(--accent-text);
  }

  :global(:where(html:not([data-theme^="website-"]))) .blue {
    background: color-mix(in srgb, var(--ref-item) 18%, transparent);
    color: var(--ref-item);
  }

  :global(:where(html:not([data-theme^="website-"]))) .rose {
    background: color-mix(in srgb, var(--ref-mob) 18%, transparent);
    color: var(--ref-mob);
  }

  :global(:where(html:not([data-theme^="website-"]))) .violet {
    background: color-mix(in srgb, var(--ref-map) 18%, transparent);
    color: var(--ref-map);
  }

  .aside {
    margin-left: auto;
    color: var(--faint);
    font-size: var(--text-xs);
    white-space: nowrap;
  }

  .more {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-0-5);
    margin-left: auto;
    padding: var(--space-1) var(--space-1-5);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    cursor: pointer;
  }

  :global(:where(html[data-theme^="website-"])) .more {
    color: var(--ref-item);
  }

  .more:hover {
    background: var(--hover);
  }

  .more:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
</style>
