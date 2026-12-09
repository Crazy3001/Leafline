<script lang="ts">
  // Look up with nothing typed: what was opened lately, the item last read, the items tracked,
  // and who is on this map or near the character's level, so most things are one click away.
  import { backend } from "$lib/api";
  import Card from "$lib/components/Card.svelte";
  import ItemCard from "$lib/components/ItemCard.svelte";
  import TrackedItems from "$lib/components/item/TrackedItems.svelte";
  import { blankQuery, gearView, itemView } from "$lib/items.svelte";
  import { forgetRecent, openResult, pickKind, recent, type PageKind } from "$lib/lookupNav.svelte";
  import { mapData } from "$lib/mapdata.svelte";
  import MapDataPanel from "$lib/components/map/MapDataPanel.svelte";
  import { blankMonsterQuery } from "$lib/monsters.svelte";
  import type { PictureKind } from "$lib/pictures";
  import type { ItemTooltip, MapMatch, MapReading, MonsterRow } from "$lib/types";
  import Pic from "$lib/ui/Pic.svelte";
  import { ChevronRight, ScanLine, Shirt } from "@lucide/svelte";

  import LookupRow from "./LookupRow.svelte";

  let {
    level = null,
    map = null,
    lastItem = null,
    onlast,
  }: {
    level?: number | null;
    map?: MapReading | null;
    /** The item last read from the game, where one is kept. */
    lastItem?: ItemTooltip | null;
    onlast: () => void;
  } = $props();

  /** Monsters this many levels from the character count as near it. */
  const NEAR_LEVELS = 5;
  const NEAR_SHOWN = 6;

  const PICTURE: Record<PageKind, PictureKind> = { items: "item", monsters: "mob", maps: "mark", npcs: "npc", skills: "skill" };

  const ready = $derived(mapData.status?.ready ?? false);
  const mapName = $derived(map?.name ?? null);
  const street = $derived(map?.street ?? null);
  const twin = $derived(map?.twin ?? null);
  const myLevel = $derived(level);
  let here = $state<MapMatch | null>(null);
  let near = $state<MonsterRow[]>([]);

  // Follows plain values alone: every live reading brings new objects with the same content, and
  // reading through them here would clear and refetch these cards each time.
  $effect(() => {
    const name = mapName;
    here = null;
    if (!name || !ready) return;
    backend.findMap(name, street, twin).then((match) => {
      if (mapName === name) here = match;
    });
  });

  $effect(() => {
    const at = myLevel;
    near = [];
    if (at == null || !ready) return;
    const range = { levelMin: Math.max(1, at - NEAR_LEVELS), levelMax: at + NEAR_LEVELS, near: at, kind: "field" };
    backend.searchMonsters({ ...blankMonsterQuery(), ...range }).then((result) => {
      if (myLevel === at) near = result.monsters.slice(0, NEAR_SHOWN);
    });
  });

  const around = $derived(!!here?.card.mobs.length || !!here?.card.npcs.length || near.length > 0);

  function gear() {
    itemView.query = { ...blankQuery(), kind: "equip" };
    gearView.forMe = true;
    pickKind("items", "");
  }
</script>

{#if !ready}
  <div class="waiting">
    <Card title="Map data">
      <p class="hint">Items, monsters, maps and NPCs need the map data.</p>
      <MapDataPanel compact />
    </Card>
  </div>
{:else}
  <div class="home">
    <div class="column">
      {#if lastItem}
        <ItemCard item={lastItem} {map} title="Last read item" icon={ScanLine} preview>
          {#snippet action()}<button class="link" onclick={onlast}>Open<ChevronRight size={13} /></button>{/snippet}
        </ItemCard>
      {/if}

      {#if recent.list.length}
        <Card title="Recently viewed">
          {#snippet aside()}<button class="link" onclick={forgetRecent}>Clear</button>{/snippet}
          <ul class="recent">
            {#each recent.list as page (`${page.kind}:${page.id}`)}
              <li>
                <button class="chip nav-chip" onclick={() => openResult(page.kind, page.id)}>
                  <Pic kind={PICTURE[page.kind]} id={page.id} size={18} />{page.name}
                </button>
              </li>
            {/each}
          </ul>
        </Card>
      {/if}

      <TrackedItems {map} />

      <Card title="Find">
        <p class="hint">
          Type above to search everything, or rest the mouse on an item in game while Leafline reads it.
          Star an item with <strong>Track it</strong> to keep it here.
        </p>
        <button class="gear" onclick={gear}><Shirt size={14} />Best gear for my level</button>
      </Card>
    </div>

    {#if around}
    <div class="column">
      {#if here?.card.mobs.length || here?.card.npcs.length}
        <Card title="On this map">
          {#snippet aside()}<button class="link" onclick={() => openResult("maps", here!.card.map.id)}>{here?.card.map.name}<ChevronRight size={13} /></button>{/snippet}
          <ul>
            {#each here?.card.mobs ?? [] as mob (mob.id)}
              <li><LookupRow name={mob.name} picture={{ kind: "mob", id: mob.id }} aside={`Lv ${mob.level}`} onclick={() => openResult("monsters", mob.id)} /></li>
            {/each}
            {#each here?.card.npcs ?? [] as npc (npc.id)}
              <li><LookupRow name={npc.name} picture={{ kind: "npc", id: npc.id }} aside="NPC" onclick={() => openResult("npcs", npc.id)} /></li>
            {/each}
          </ul>
        </Card>
      {/if}

      {#if near.length}
        <Card title="Monsters near Lv {level}">
          {#snippet aside()}<button class="link" onclick={() => pickKind("monsters", "")}>All monsters<ChevronRight size={13} /></button>{/snippet}
          <ul>
            {#each near as mob (mob.id)}
              <li><LookupRow name={mob.name} picture={{ kind: "mob", id: mob.id }} line={`${mob.hp.toLocaleString()} HP · ${mob.exp.toLocaleString()} EXP`} aside={`Lv ${mob.level}`} onclick={() => openResult("monsters", mob.id)} /></li>
            {/each}
          </ul>
        </Card>
      {/if}
    </div>
    {/if}
  </div>
{/if}

<style>
  /* Clear of the kind row above, as the lists and the home page are. */
  .waiting {
    padding-top: var(--space-3);
  }

  .home {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr));
    align-items: start;
    padding-top: var(--space-3);
  }

  .column {
    min-width: 0;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .recent {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1-5);
  }

  .chip,
  .gear {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    height: 28px;
    padding: 0 var(--space-3) 0 var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-pill);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--text-md);
    cursor: pointer;
  }

  .chip:hover,
  .gear:hover {
    background: var(--surface-3);
  }

  .hint {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-0-5);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-xs);
    cursor: pointer;
  }

  .link:hover {
    text-decoration: underline;
  }
</style>
