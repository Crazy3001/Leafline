<script lang="ts" generics="T extends { id: number; name: string }">
  // A search box over one kind of the map data, for a calculator to say what it's about.
  import { Search } from "@lucide/svelte";

  import type { PictureKind } from "$lib/pictures";
  import Pic from "$lib/ui/Pic.svelte";

  let {
    label,
    placeholder,
    picture,
    search,
    aside,
    onpick,
  }: {
    label: string;
    placeholder: string;
    picture: PictureKind;
    search: (text: string) => Promise<T[]>;
    /** A short note at the end of a result. */
    aside: (found: T) => string;
    onpick: (found: T) => void;
  } = $props();

  const SHOWN = 8;
  let text = $state("");
  let results = $state<T[]>([]);
  let active = $state(0);
  let open = $state(false);
  let asked = 0;

  async function look() {
    const ask = ++asked;
    const found = text.trim() ? await search(text.trim()).catch(() => []) : [];
    if (ask !== asked) return;
    results = found.slice(0, SHOWN);
    active = 0;
    open = true;
  }

  function pick(found: T) {
    onpick(found);
    text = "";
    results = [];
    open = false;
  }

  function onkeydown(event: KeyboardEvent) {
    if (!results.length) return;
    if (event.key === "ArrowDown") active = (active + 1) % results.length;
    else if (event.key === "ArrowUp") active = (active - 1 + results.length) % results.length;
    else if (event.key === "Enter") pick(results[active]);
    else if (event.key === "Escape") open = false;
    else return;
    event.preventDefault();
  }
</script>

<div class="picker">
  <label class="field">
    <Search size={13} />
    <input
      type="search"
      aria-label={label}
      {placeholder}
      bind:value={text}
      oninput={look}
      {onkeydown}
      onfocus={() => (open = true)}
      onblur={() => setTimeout(() => (open = false), 120)}
    />
  </label>
  {#if open && text.trim()}
    <ul role="listbox" aria-label={label}>
      {#each results as found, i (found.id)}
        <li role="option" aria-selected={i === active}>
          <button class:active={i === active} onmousedown={(e) => e.preventDefault()} onclick={() => pick(found)}>
            <Pic kind={picture} id={found.id} name={found.name} size={20} />
            <span class="name">{found.name}</span>
            <span class="aside">{aside(found)}</span>
          </button>
        </li>
      {:else}
        <li class="empty">Nothing by that name.</li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .picker {
    position: relative;
  }

  .field {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: var(--control-h);
    padding: 0 var(--space-3);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--muted);
  }

  .field:focus-within {
    border-color: var(--accent);
  }

  input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
  }

  ul {
    position: absolute;
    z-index: 20;
    inset: calc(100% + 4px) 0 auto;
    max-height: 18rem;
    margin: 0;
    padding: var(--space-1);
    overflow-y: auto;
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius);
    background: var(--surface-2);
    box-shadow: var(--shadow-lg);
    list-style: none;
  }

  button {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    padding: var(--space-1-5) var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  button:hover,
  button.active {
    background: var(--surface);
  }

  .name {
    flex: 1;
    min-width: 0;
  }

  .aside,
  .empty {
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .empty {
    padding: var(--space-2);
  }
</style>
