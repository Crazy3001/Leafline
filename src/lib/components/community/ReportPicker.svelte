<script lang="ts">
  // "Report a drop": which monster dropped this item, or which item this monster dropped. One report
  // per monster and item, set or taken back with a click. Signed in only; the places that open it
  // show their button only then. `first` are the likely choices, shown before any search; with
  // `search` off they are the only ones (a pickup's map and its monsters).
  import { Check, X } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import { community, reported, setReport } from "$lib/communityShare.svelte";
  import IconButton from "$lib/ui/IconButton.svelte";

  type Choice = { id: number; name: string; note?: string | null };

  let {
    pick,
    item = null,
    monster = null,
    mapId = null,
    first = [],
    search = true,
    loading = false,
    onclose,
  }: {
    /** What the player picks: the monster for a known item, or the item for a known monster. */
    pick: "monster" | "item";
    item?: { id: number; name: string } | null;
    monster?: { id: number; name: string } | null;
    /** The map it dropped on, when known. */
    mapId?: number | null;
    first?: Choice[];
    search?: boolean;
    /** `first` is still being looked up. */
    loading?: boolean;
    onclose: () => void;
  } = $props();

  let text = $state("");
  let found = $state<Choice[]>([]);
  let busy = $state<number | null>(null);
  let error = $state<string | null>(null);

  const subject = $derived(pick === "monster" ? item : monster);
  const shown = $derived(text.trim() ? found : first);

  let asked = 0;
  $effect(() => {
    const query = text.trim();
    if (!search || query.length < 2) {
      found = [];
      return;
    }
    const mine = ++asked;
    const timer = setTimeout(async () => {
      const list: Choice[] =
        pick === "monster"
          ? (
              await backend.searchMonsters({ text: query, kind: null, weakTo: null, region: null, area: null, levelMin: null, levelMax: null, sort: null, near: null, offset: 0 })
            ).monsters.map((m) => ({ id: m.id, name: m.name, note: `Lv ${m.level}` }))
          : (
              await backend.searchItems(
                { text: query, kind: null, slot: null, class: null, levelMin: null, levelMax: null, sort: null, mine: false, stat: null, chance: null, offset: 0 },
                null,
                null,
              )
            ).items.map((i) => ({ id: i.id, name: i.name }));
      if (mine === asked) found = list.slice(0, 30);
    }, 200);
    return () => clearTimeout(timer);
  });

  const pair = (choice: Choice) => (pick === "monster" ? [choice.id, item!.id] : [monster!.id, choice.id]) as [number, number];
  const isOn = (choice: Choice) => {
    void community.mine;
    const [m, i] = pair(choice);
    return reported(m, i);
  };

  async function toggle(choice: Choice) {
    const [m, i] = pair(choice);
    busy = choice.id;
    error = null;
    try {
      await setReport(m, i, !reported(m, i), mapId);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = null;
    }
  }
</script>

<div class="picker" role="group" aria-label="Report a drop">
  <div class="head">
    <span class="title">{pick === "monster" ? `Which monster dropped ${subject?.name}?` : `What did ${subject?.name} drop?`}</span>
    <IconButton label="Close" onclick={onclose}><X size={13} /></IconButton>
  </div>
  {#if search}
    <!-- svelte-ignore a11y_autofocus -->
    <input class="search" type="search" placeholder={pick === "monster" ? "Find a monster" : "Find an item"} bind:value={text} autofocus />
  {/if}
  {#if shown.length}
    <ul>
      {#each shown as choice (choice.id)}
        {@const on = isOn(choice)}
        <li>
          <button class="choice" class:on aria-pressed={on} disabled={busy != null} onclick={() => toggle(choice)}>
            <span class="tick">{#if on}<Check size={12} />{/if}</span>
            <span class="name" class:ref-mob={pick === "monster"} class:ref-item={pick === "item"}>{choice.name}</span>
            {#if choice.note}<span class="note">{choice.note}</span>{/if}
            {#if on}<span class="note">Reported · take back</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {:else if loading}
    <p class="note">Looking up the map…</p>
  {:else if text.trim().length >= 2}
    <p class="note">Nothing found.</p>
  {:else if !search}
    <p class="note">The map data doesn't list monsters here.</p>
  {/if}
  {#if error}<p class="error">{error}</p>{/if}
</div>

<style>
  .picker {
    display: flex;
    flex-direction: column;
    gap: var(--space-1-5);
    margin: var(--space-1) 0;
    padding: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-raised, var(--surface));
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .title {
    color: var(--text);
    font-size: var(--text-sm);
  }

  .search {
    width: 100%;
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 14em;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }

  .choice {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    width: 100%;
    padding: var(--space-1) var(--space-1-5);
    border: 0;
    border-radius: var(--radius-sm, 6px);
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .choice:hover:not(:disabled) {
    background: var(--hover, color-mix(in srgb, var(--text) 7%, transparent));
  }

  .tick {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    border: 1px solid var(--border-strong, var(--border));
    border-radius: 50%;
  }

  .choice.on .tick {
    border-color: var(--good);
    color: var(--good);
  }

  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .note {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .choice .note {
    margin-left: auto;
    flex: none;
  }

  .error {
    margin: 0;
    color: var(--bad);
    font-size: var(--text-xs);
  }
</style>
