<script lang="ts">
  // One setting: what it is, one line on what it does, the rest behind "More", and its control.
  import type { Snippet } from "svelte";

  let {
    title,
    help,
    detail,
    id,
    below,
    children,
  }: {
    title?: string;
    help?: string;
    /** The longer explanation, shown on request. */
    detail?: string;
    /** The control's id, so clicking the title works it. */
    id?: string;
    below?: Snippet;
    children?: Snippet;
  } = $props();

  let open = $state(false);
</script>

<div class="srow">
  <div class="text">
    {#if title}
      {#if id}<label class="title" for={id}>{title}</label>{:else}<span class="title">{title}</span>{/if}
    {/if}
    {#if help}
      <span class="help">
        {help}
        {#if detail}<button class="more" aria-expanded={open} aria-label="{open ? 'Less' : 'More'} about {title}" onclick={() => (open = !open)}
            >{open ? "Less" : "More"}</button
          >{/if}
      </span>
    {/if}
    {#if open && detail}<span class="help">{detail}</span>{/if}
    {@render below?.()}
  </div>
  {#if children}<div class="control">{@render children()}</div>{/if}
</div>

<style>
  .srow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-5);
    padding: var(--space-3) var(--space-4);
  }

  .text {
    display: grid;
    flex: 1 1 240px;
    gap: var(--space-0-5);
    min-width: 0;
  }

  .title {
    font-weight: var(--weight-body);
  }

  .help {
    color: var(--faint);
    font-size: var(--text-md);
  }

  .more {
    margin-left: var(--space-1);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent-text-strong);
    font: inherit;
    cursor: pointer;
  }

  .more:hover {
    text-decoration: underline;
  }

  .more:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .control {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-1-5);
    max-width: 100%;
    margin-left: auto;
  }
</style>
