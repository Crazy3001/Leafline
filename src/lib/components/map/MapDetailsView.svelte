<script lang="ts" module>
  import type { MapDetails as Details } from "$lib/types";

  /** A map in a few words: a town or not, its monsters' levels, its region. */
  export function mapFacts(details: Details): string[] {
    return [
      details.isTown ? "Town" : null,
      details.levelRange
        ? details.levelRange[0] === details.levelRange[1]
          ? `Lv ${details.levelRange[0]}`
          : `Lv ${details.levelRange[0]}–${details.levelRange[1]}`
        : null,
      details.region,
    ].filter((f): f is string => !!f);
  }
</script>

<script lang="ts">
  // Everything the cached data says about one map: its picture with the marks on it, where its
  // portals lead, its monsters, drops, quests, NPCs and shops.
  import { tip } from "$lib/tip.svelte";
  import Ref from "$lib/components/Ref.svelte";
  import { notDone, questCount, watchQuestLog } from "$lib/questlog.svelte";
  import { Skull } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import { formatCompact, formatNumber, monsterLabel } from "$lib/format";
  import type { MapDetails, MapPicture as Picture, MapRef } from "$lib/types";
  import { trip } from "$lib/wayfinder.svelte";
  import ConnectionCompass from "./ConnectionCompass.svelte";
  import MapPicture from "./MapPicture.svelte";
  import { display } from "$lib/settings.svelte";
  import MapDrops from "./MapDrops.svelte";
  import CommunityDrops from "$lib/components/community/CommunityDrops.svelte";
  import MapHistory from "./MapHistory.svelte";
  import ShopStock from "../item/ShopStock.svelte";
  import RouteFromHere from "./RouteFromHere.svelte";
  import RoutePlanner from "./RoutePlanner.svelte";
  import Section, { SECTION_LOOK } from "./Section.svelte";
  import { setContext, type Snippet } from "svelte";
  import Segmented from "$lib/ui/Segmented.svelte";

  let {
    details,
    current = null,
    variant = "full",
    split = false,
    headed = false,
    onNow = false,
    ways,
    onnavigate,
  }: {
    details: MapDetails;
    /** The map the player is on, when known. */
    current?: MapRef | null;
    /** `glance` keeps the facts and the monsters, for a pinned window. */
    variant?: "full" | "compact" | "glance";
    /** In the Map tab: each section a card of its own with an id to jump to, and the facts left
     *  to the map's own card above. */
    split?: boolean;
    /** Set inside a card that has already named the map, its region and levels: those facts are
     *  left off, and the picture stands without a heading of its own. */
    headed?: boolean;
    /** On Now's map card: everything is here, the long Drops list folded and short lists open,
     *  with folds remembered apart from Look up's. */
    onNow?: boolean;
    /** Something of the host's own about leaving this map, at the top of Portals. */
    ways?: Snippet;
    onnavigate: (id: number) => void;
  } = $props();

  const compact = $derived(variant !== "full");
  const glance = $derived(variant === "glance");
  // svelte-ignore state_referenced_locally
  if (split) setContext(SECTION_LOOK, "cards");
  /** A section's id, where chips jump to it. */
  const anchor = (name: string) => (split ? `map-${name}` : undefined);
  watchQuestLog();
  /** The player's map, while they look at another. */
  const away = $derived(current && current.id !== details.map.id ? current : null);
  const placed = $derived(details.exits.some((e) => e.side));
  /** Shops opened to show what they sell, by NPC name. */
  let openShops = $state<string[]>([]);

  const facts = $derived(headed ? [] : mapFacts(details));
  const monsterNames = $derived([...new Set(details.mobs.map((m) => m.name))]);
  /** The desk view has room for the map's picture; over the game it waits to be opened. The
   *  website's address has its base path in front. */
  const desk = typeof location !== "undefined" && /\/desk(\/|$)/.test(location.pathname);
  /** The monster under the pointer in the list, whose spawn points stand out on the picture. */
  let hovered = $state<string | null>(null);

  // The picture's size and marks, for the picture and for placing the portals where they stand.
  let picture = $state<Picture | null>(null);
  let pictureDone = $state(false);
  // Its own value, so a fresh copy of the same map (Now follows the live reading) leaves the
  // picture and its zoom alone.
  const mapId = $derived(details.map.id);
  $effect(() => {
    const id = mapId;
    picture = null;
    pictureDone = false;
    if (!display.showPictures) return;
    backend
      .mapPicture(id)
      .then((result) => {
        if (id === details.map.id) picture = result;
      })
      .catch(() => {})
      .finally(() => {
        if (id === details.map.id) pictureDone = true;
      });
  });

  /** A map whose portal is pointed at, in the Portals section or on the picture: lit in both. */
  let litExit = $state<number | null>(null);

  // The Portals section as a compass or a plain list, remembered as a convenience.
  type Layout = "compass" | "list";
  const LAYOUT_KEY = "leafline.portals.layout";
  let layout = $state<Layout>(
    (() => {
      try {
        return localStorage.getItem(LAYOUT_KEY) === "list" ? "list" : "compass";
      } catch {
        return "compass";
      }
    })(),
  );
  function setLayout(value: Layout) {
    layout = value;
    try {
      localStorage.setItem(LAYOUT_KEY, value);
    } catch {
      // A convenience only.
    }
  }
  /** Placed from the picture: the portals' real spots, rather than only the data's thirds. */
  const located = $derived(picture?.points.some((p) => p.kind === "portal" && !p.teleport) ?? false);

  /** The portal the trip being followed takes next, when it leaves from this map. */
  const nextKey = $derived.by(() => {
    const step = trip.route?.steps[trip.next];
    return step && !step.travel && step.from.id === details.map.id ? JSON.stringify([step.portal, step.to.id]) : null;
  });
  const nextStep = $derived.by(() => {
    if (!nextKey) return null;
    const [portal, to] = JSON.parse(nextKey) as [string | null, number];
    return { portal, to };
  });
</script>

{#if !split && (facts.length || details.returnMap)}
  <div class="facts">
    {#each facts as fact, i}<span class="fact" class:town={i === 0 && details.isTown}>{fact}</span>{/each}
    {#if details.returnMap}
      <span class="return">
        Returns to
        <Ref kind="map" id={details.returnMap.id} name={details.returnMap.name} />
      </span>
    {/if}
  </div>
{/if}

{#snippet drawn()}
  <MapPicture
    {mapId}
    map={details.map}
    {picture}
    done={pictureDone}
    highlight={hovered}
    mobs={details.mobs}
    npcs={details.npcs}
    next={nextStep}
    lit={litExit}
    onhoverportal={(id) => (litExit = id)}
    tallest={headed ? 300 : undefined}
  />
{/snippet}

{#if display.showPictures}
  {#if headed}
    <div class="drawn">{@render drawn()}</div>
  {:else}
    <Section title={split ? "Picture" : "Map"} memory="map-picture-{desk ? 'desk' : 'overlay'}" open={desk} anchor={anchor("picture")}>
      {@render drawn()}
    </Section>
  {/if}
{/if}

{#if away}
  <Section title="Route from your map">
    <RouteFromHere from={away} to={details.map} />
  </Section>
{/if}

{#if !glance}
  <Section title="Portals" count={details.exits.length} anchor={anchor("portals")}>
    {#snippet aside()}
      {#if placed && !located}<span>rough positions</span>{/if}
    {/snippet}
    {#if ways || details.exits.length > 2}
      <div class="portal-layout">
        {#if ways}<div class="ways">{@render ways()}</div>{/if}
        {#if details.exits.length > 2}
          <Segmented
            size="sm"
            label="Show the portals as"
            value={layout}
            options={[
              { id: "compass", label: "Compass", title: "Around the map, on the side each portal stands" },
              { id: "list", label: "List", title: "Every portal in a row, left to right across the map" },
            ]}
            onchange={setLayout}
          />
        {/if}
      </div>
    {/if}
    <ConnectionCompass
      exits={details.exits}
      map={details.map}
      {current}
      {layout}
      points={picture?.points ?? null}
      next={nextStep}
      lit={litExit}
      onhover={(id) => (litExit = id)}
      {onnavigate}
    />
  </Section>
{/if}

{#if details.mobs.length}
  <Section title="Monsters" count={details.mobTotal} anchor={anchor("monsters")}>
    {#snippet aside()}<span use:tip={"Base EXP for killing every monster once, before any modifiers"}
        >{formatCompact(details.expPerClear)} EXP / clear</span
      >{/snippet}
    <table class="mobs">
      <thead>
        <tr><th>Monster</th><th>Lv</th><th>HP</th><th>EXP</th><th use:tip={"How many spawn"}>#</th></tr>
      </thead>
      <tbody>
        {#each details.mobs as mob (mob.id)}
          <tr onmouseenter={() => (hovered = mob.name)} onmouseleave={() => (hovered = null)}>
            <td class="mob">
              <Ref kind="mob" id={mob.id} name={monsterLabel(mob.name)} />
              {#if mob.boss}<span class="boss" use:tip={"Boss"}><Skull size={11} /></span>{/if}
              {#if mob.undead}<span class="badge tag">undead</span>{/if}
            </td>
            <td class="tabular">{mob.level}</td>
            <td class="tabular">{formatCompact(mob.hp)}</td>
            <td class="tabular">{formatNumber(mob.exp)}</td>
            <td class="tabular count">×{mob.count}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </Section>
{/if}

<!-- A pinned window stops at the monsters; history, drops, quests, NPCs and routes are in the tab. -->
{#if !glance}
{#if !details.isTown}
  <MapHistory map={details.map} open={!onNow} memory={onNow ? "now-history" : undefined} anchor={anchor("history")} />
{/if}
{#if monsterNames.length}
  <Section title="Drops" open={!onNow} memory={onNow ? "now-drops" : undefined} anchor={anchor("drops")}>
    <MapDrops monsters={monsterNames} />
  </Section>
  <Section title="Community drops" open={false} memory={onNow ? "now-community-drops" : undefined} anchor={anchor("community-drops")}>
    <CommunityDrops kind="map" id={details.map.id} name={details.map.name} />
  </Section>
{/if}

{#if details.quests.length}
  {@const left = notDone(details.quests.map((need) => need.quest.id))}
  <Section title="Quests hunting here" count={details.quests.length} open={onNow ? details.quests.length <= 3 : !compact && details.quests.length <= 4} memory={onNow ? "now-quests" : undefined} anchor={anchor("quests")}>
    {#if left != null}
      <p class="undone">{left === 0 ? "Your quest log shows them all done." : `${left} not done, going by your quest log.`}</p>
    {/if}
    <ul class="quests">
      {#each details.quests as need (need.quest.id)}
        <li>
          <div class="quest-head">
            <Ref kind="quest" id={need.quest.id} name={need.quest.name} class="quest-name" />
            {#if need.quest.levelMin}<span class="lv">Lv {need.quest.levelMin}+</span>{/if}
          </div>
          <div class="quest-sub">
            {need.targets.map((t) => `${t.count} ${t.name}`).join(", ")}
            {#if need.giver}<span class="giver">· from <Ref kind="npc" name={need.giver} /></span>{/if}
          </div>
        </li>
      {/each}
    </ul>
  </Section>
{/if}

{#if details.npcs.length}
  <Section title="NPCs" count={details.npcs.length} open={onNow ? details.npcs.length <= 6 : !compact} memory={onNow ? "now-npcs" : undefined} anchor={anchor("npcs")}>
    <ul class="npcs">
      {#each details.npcs as npc (npc.id)}
        <li>
          <Ref kind="npc" id={npc.id} name={npc.name} />
          {#if npc.quests.length}
            <span class="gives" use:tip={npc.quests.map((q) => q.name).join("\n")}>
              {questCount(npc.quests.map((q) => q.id))}
            </span>
          {/if}
        </li>
      {/each}
    </ul>
  </Section>
{/if}

{#if details.shops?.length}
  <Section title="Shops" count={details.shops.length} open={onNow ? details.shops.length <= 4 : !compact} memory={onNow ? "now-shops" : undefined} anchor={anchor("shops")}>
    <ul class="shops">
      {#each details.shops as shop (shop.npc)}
        {@const open = openShops.includes(shop.npc)}
        <li>
          <div class="shop-head">
            <button
              class="fold"
              aria-expanded={open}
              aria-label="{open ? 'Hide' : 'Show'} what {shop.npc} sells"
              onclick={() => (openShops = open ? openShops.filter((n) => n !== shop.npc) : [...openShops, shop.npc])}
            >
              <span class="chev" class:open>›</span>
            </button>
            {#if shop.npcId != null}
              <Ref kind="npc" id={shop.npcId} name={shop.npc} />
            {:else}
              <span>{shop.npc}</span>
            {/if}
            <span class="gives">{shop.role ? `${shop.role} · ` : ""}{shop.items.length} item{shop.items.length === 1 ? "" : "s"}</span>
          </div>
          {#if open}<div class="stock"><ShopStock {shop} /></div>{/if}
        </li>
      {/each}
    </ul>
  </Section>
{/if}

<!-- The route planner lives in the Map tab; a looked-up map or a card shows the route from yours. -->
{#if !away && !compact}
  <Section title="Route">
    <RoutePlanner from={details.map} region={details.region} />
  </Section>
{/if}

{/if}

<style>
  .portal-layout {
    display: flex;
    justify-content: flex-end;
    align-items: flex-start;
    gap: var(--space-3);
    margin: -2px 0 var(--space-1-5);
  }

  .ways {
    flex: 0 1 320px;
    min-width: 0;
    margin-right: auto;
  }

  .drawn {
    margin-top: var(--space-3);
  }

  .drawn:first-child {
    margin-top: 0;
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-1-5);
    margin-top: var(--space-2);
    font-size: var(--text-xs);
  }

  .fact {
    color: var(--muted);
  }

  .fact + .fact::before,
  .fact + .return::before {
    content: "·";
    margin-right: var(--space-1-5);
    color: var(--faint);
  }

  .fact.town {
    color: var(--good);
  }

  .return {
    color: var(--faint);
  }

  .return :global(.ref) {
    font-size: var(--text-xs);
  }

  .mobs {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-md);
  }

  .mobs th {
    padding: 0 0 var(--space-0-5);
    font-size: var(--text-xs);
    font-weight: var(--weight-body);
    color: var(--faint);
    text-align: right;
  }

  .mobs th:first-child,
  .mobs td:first-child {
    text-align: left;
  }

  .mobs td {
    padding: var(--space-0-5) 0;
    border-top: 1px solid var(--border);
    text-align: right;
    color: var(--muted);
  }

  .mobs td + td,
  .mobs th + th {
    padding-left: var(--space-2);
  }

  .mobs .mob {
    color: var(--text);
  }


  .count {
    color: var(--text) !important;
  }

  .boss {
    display: inline-grid;
    vertical-align: -1px;
    color: var(--bad);
  }

  .tag {
    margin-left: var(--space-1);
  }

  .quests,
  .npcs {
    display: grid;
    gap: var(--space-1-5);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .quest-head {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--text-md);
  }

  li :global(.ref.quest-name) {
    font-weight: var(--weight-body);
  }

  .lv {
    flex: none;
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .quest-sub {
    font-size: var(--text-xs);
    color: var(--muted);
  }

  .undone {
    margin: 0 0 var(--space-1);
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .giver {
    color: var(--faint);
  }

  /* A thin line between rows, as in the Drops list, so each row reads as one. */
  .quests,
  .npcs {
    gap: 0;
  }

  .quests > li,
  .npcs > li,
  .shops > li {
    padding: var(--space-1) 0;
  }

  .npcs > li {
    min-height: 30px;
  }

  .quests > li + li,
  .npcs > li + li,
  .shops > li + li {
    border-top: 1px solid var(--border);
  }

  /* The count sits right after the name, so it reads as that NPC's. */
  .npcs li {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-1-5);
    font-size: var(--text-md);
  }

  .npcs .gives::before {
    content: "· ";
  }

  .gives {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .shops {
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-md);
  }

  .shop-head {
    display: flex;
    align-items: baseline;
    gap: var(--space-1-5);
    padding: var(--space-0-5) 0;
  }

  .shop-head .gives {
    margin-left: auto;
  }

  .fold {
    width: 14px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--faint);
    cursor: pointer;
  }

  .chev {
    display: inline-block;
    transition: transform 0.12s ease;
  }

  .chev.open {
    transform: rotate(90deg);
  }

  .stock {
    padding: 0 0 var(--space-1-5) var(--space-5);
  }

  @media (prefers-reduced-motion: reduce) {
    .chev {
      transition: none;
    }
  }

</style>
