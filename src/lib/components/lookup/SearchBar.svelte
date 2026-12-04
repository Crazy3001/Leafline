<script lang="ts" module>
  /** A list's words, handed to a search box that stands above it. */
  export interface FoldedField {
    readonly value: string;
    readonly placeholder: string;
    input: (text: string) => void;
  }
  /** Set by the search sheet: its one box types into the list, whose own field folds away. */
  export interface SearchFold {
    attach: (field: FoldedField) => () => void;
  }
  export const SEARCH_FOLD = Symbol("search fold");
</script>

<script lang="ts">
  // The search box each kind of the Lookup tab opens with, and its clear button. Inside the search
  // sheet the sheet's own box does the typing, so nothing shows here.
  import { tip } from "$lib/tip.svelte";
  import { getContext } from "svelte";
  import { Search, X } from "@lucide/svelte";

  let {
    value,
    placeholder,
    label,
    pinned = false,
    clearable = false,
    oninput,
    onclear,
  }: {
    value: string;
    placeholder: string;
    label: string;
    pinned?: boolean;
    clearable?: boolean;
    oninput: (text: string) => void;
    onclear: () => void;
  } = $props();

  const fold = getContext<SearchFold | undefined>(SEARCH_FOLD);
  $effect(() => {
    if (!fold) return;
    return fold.attach({
      get value() {
        return value;
      },
      get placeholder() {
        return placeholder;
      },
      input: (text) => oninput(text),
    });
  });
</script>

{#if !fold}
  <div class="search" class:pinned>
    <label class="field">
      <Search size={13} />
      <input type="search" {placeholder} aria-label={label} {value} oninput={(e) => oninput(e.currentTarget.value)} />
    </label>
    {#if clearable}
      <button class="tool" use:tip={"Clear the search"} aria-label="Clear the search" onclick={onclear}><X size={13} /></button>
    {/if}
  </div>
{/if}

<style>
  .search {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-3) 0;
  }

  .search.pinned {
    margin-bottom: var(--space-1-5);
    padding: 0;
  }

  .field {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-1-5);
    min-width: 0;
    height: 28px;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--faint);
  }

  .field:focus-within {
    border-color: color-mix(in srgb, var(--accent) 60%, transparent);
  }

  .field input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-md);
  }

  .field input::-webkit-search-cancel-button {
    display: none;
  }

  .tool {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .tool:hover,
  .tool:focus-visible {
    color: var(--text);
    outline: none;
  }
</style>
