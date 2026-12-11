<script lang="ts">
  import ReadMark from "$lib/ui/ReadMark.svelte";
  import { websiteDesk } from "$lib/website/desk.svelte";
  // The desk view's map card on Now: the map you're on, its picture, the level of what lives there,
  // its monsters and their drops as pictures with names, and the ways out. Everything opens its own
  // card. With the game not read, it shows the map the character was last on, marked as such.
  // The picture keeps the map's own shape: a wide map runs across the top, a tall one stands beside.
  // The website shows everything about the map here: the marked picture, portals, monsters, drops,
  // quests, NPCs and shops.
  import { MapPin } from "@lucide/svelte";
  import { untrack } from "svelte";

  import { backend } from "$lib/api";
  import { openBigMap } from "$lib/bigmap.svelte";
  import { nav } from "$lib/destination.svelte";
  import { trip } from "$lib/wayfinder.svelte";
  import type { MapPicture } from "$lib/types";
  import MapNote from "$lib/components/MapNote.svelte";
  import GoTo from "$lib/components/map/GoTo.svelte";
  import MapDetailsView from "$lib/components/map/MapDetailsView.svelte";
  import Ref from "$lib/components/Ref.svelte";
  import SaveSpot from "$lib/components/SaveSpot.svelte";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import { ago, shownCharacter, watchProfile } from "$lib/profile.svelte";
  import { live } from "$lib/readings.svelte";
  import { place, watchRegion } from "$lib/region.svelte";
  import Pic from "$lib/ui/Pic.svelte";
  import TitledCard from "$lib/ui/TitledCard.svelte";
  import type { MapDetails } from "$lib/types";

  const webDesk = $derived(websiteDesk());

  let {
    ongo,
    onmaps,
    onfind,
  }: {
    ongo: (mapId?: number) => void;
    onmaps: (place: string) => void;
    /** Offered while there is no map to show, to find one by name. */
    onfind?: () => void;
  } = $props();

  watchRegion();
  watchProfile();
  watchMapData();

  const who = $derived(shownCharacter());
  /** The minimap's map, read now from the character on screen; not a frame left from before reading stopped. */
  const liveOn = $derived(live.liveStatus.state === "reading" || live.liveStatus.state === "waiting");
  const reading = $derived(who.onScreen && liveOn ? (live.analysis?.map ?? null) : null);

  // Not read now: the map they were last on, by its name in the profile.
  let remembered = $state<MapDetails | null>(null);
  const lastName = $derived(reading ? null : who.lastMap);
  const ready = $derived(mapData.status?.ready ?? false);
  $effect(() => {
    const name = lastName;
    void ready;
    if (!name || !ready) {
      remembered = null;
      return;
    }
    untrack(() =>
      backend
        .findMap(name, null, null)
        .then((found) => {
          if (name === lastName) remembered = found && found.score >= 0.85 ? found.card : null;
        })
        .catch(() => (remembered = null)),
    );
  });

  // Not read now: the profile's last map, or else the last one matched while reading.
  const card = $derived(reading ? place.card : (remembered ?? place.card));
  /** The map shown isn't read now. */
  const stale = $derived(!reading && card != null);
  const seenAt = $derived(reading ? null : who.seenAt);
  const mobs = $derived(card ? [...card.mobs].sort((a, b) => b.count - a.count).slice(0, 5) : []);
  /** Ways out, once each: two portals to the same map the same way (a dungeon's two doors) are one. */
  const exits = $derived(
    card
      ? card.exits
          .filter((e) => !e.hidden && e.to.known)
          .filter((e, i, all) => all.findIndex((o) => o.to.id === e.to.id && o.direction === e.direction) === i)

      : [],
  );
  const step = $derived(nav.destination ? trip.route?.steps[trip.next] : null);
  const exit = $derived(step && !step.travel && step.from.id === card?.map.id
    ? exits.find(e => e.to.id === step.to.id && step.portal != null && e.portals.includes(step.portal))
      ?? exits.find(e => e.to.id === step.to.id)
    : null);
  const shownExits = $derived(exit && exits.indexOf(exit) >= 6 ? [...exits.slice(0, 5), exit] : exits.slice(0, 6));
  const markedMap = $derived(!webDesk && exit && card ? card.map.id : null);
  let picture = $state<MapPicture | null>(null);
  $effect(() => {
    const id = markedMap;
    picture = null;
    if (id == null) return;
    let current = true;
    backend.mapPicture(id).then(result => { if (current) picture = result; }).catch(() => {});
    return () => { current = false; };
  });
  const portals = $derived(picture?.points.filter(p => p.kind === "portal" && !p.teleport && p.id === exit?.to.id) ?? []);
  const portal = $derived(portals.find(p => step?.portal && p.portal === step.portal) ?? portals[0]);

  /** The map's picture showed, and its width over its height. */
  let pictured = $state(false);
  let aspect = $state(1);
  function showPicture(shown: boolean, size: { width: number; height: number } | null) {
    pictured = shown && size != null && size.width > 0 && size.height > 0;
    if (pictured) aspect = size!.width / size!.height;
  }
  /** Panoramic maps span the card. Other maps fit beside their details on wide cards. */
  const beside = $derived(pictured && aspect < (webDesk ? 3.5 : 2));

  /** The most likely drops of the monsters here, a few at most, from the drop list on this PC. */
  let drops = $state<string[]>([]);
  const mobKey = $derived(webDesk ? "" : mobs.map((m) => m.name).join("|"));
  $effect(() => {
    const key = mobKey;
    if (!key) {
      drops = [];
      return;
    }
    untrack(() =>
      backend
        .monsterDrops(mobs.map((m) => m.name))
        .then((found) => {
          if (key !== mobKey) return;
          const seen = new Set<string>();
          const items: string[] = [];
          for (const m of found) for (const d of m.drops) if (!seen.has(d.item) && seen.add(d.item)) items.push(d.item);
          drops = items.slice(0, 6);
        })
        .catch(() => (drops = [])),
    );
  });

  const WAY: Record<string, string> = { west: "West", east: "East", in: "In", out: "Out", other: "" };
</script>

<TitledCard title={webDesk ? "Current map" : "This map"} icon={MapPin} tone="violet" more={webDesk ? "Inspect" : "Map"} onmore={() => ongo(card?.map.id)}>
  {#snippet mark()}<ReadMark part="map" compact />{/snippet}
  {#if card}
    {#snippet placed(name: string)}
      <!-- On the website the region and street open the list of their maps. -->
      <span>{#if webDesk}<button class="place" title="Maps in {name}" onclick={() => onmaps(name)}>{name}</button>{:else}{name}{/if}</span>
    {/snippet}
    {#snippet heading()}
    <div class="who">
      <div class="name" class:stale>{#if webDesk}<Ref kind="map" id={card.map.id} name={card.map.name} icon={false} />{:else}{card.map.name}{/if}</div>
      <div class="chips">
        {#if stale}<span class="seen">{seenAt != null ? `Last seen ${ago(seenAt)}` : "Last seen"}</span>{/if}
        {#if card.region}{@render placed(card.region)}{/if}
        {#if card.map.street && card.map.street !== card.region}{@render placed(card.map.street)}{/if}
        {#if card.levelRange}<span>Monsters Lv {card.levelRange[0]}–{card.levelRange[1]}</span>{/if}
        {#if card.isTown}<span class="town">Town</span>{/if}
      </div>
    </div>
    {/snippet}
    {#if webDesk}
      <!-- The map's name, with what you can do about it to the right. A note, once written, runs
           the full width underneath. -->
      <div class="at">
        {@render heading()}
        <SaveSpot mapId={card.map.id} name={card.map.name} text />
        <MapNote mapId={card.map.id} name={card.map.name} />
      </div>
      {#snippet search()}<GoTo recents={false} />{/snippet}
      <div class="details">
        {#key card.map.id}
          <!-- On a trip the GPS above the page takes over from the search. -->
          <MapDetailsView
            details={card}
            current={card.map}
            variant="compact"
            headed
            onNow
            ways={nav.destination ? undefined : search}
            onnavigate={(id) => (id === card.map.id ? ongo(id) : void backend.showPlace("maps", id))}
          />
        {/key}
      </div>
    {:else}
    <div class="body" class:beside style:--aspect={aspect}>
      <div class="pic" class:shown={pictured}>
        {#key card.map.id}<Pic kind="mapview" id={card.map.id} size={null} onstate={showPicture} />{/key}
        {#if portal && pictured}
          <span class="portal" style:left="{portal.x * 100}%" style:top="{portal.y * 100}%"></span>
        {/if}
        {#if pictured}
          <button
            class="enlarge"
            aria-label="Enlarge the map"
            title="Enlarge the map"
            onclick={() => openBigMap(card.map.id, step && portal ? { portal: step.travel ? null : step.portal, to: portal.id } : null)}
          ></button>
        {/if}
      </div>
      <div class="info">
        {@render heading()}
        {#if exits.length}
          <div class="group">
            <span class="lab">Ways out</span>
            <div class="list">
              <!-- Two ways out can lead to the same map, one across and one through a door. -->
              {#each shownExits as e (`${e.to.id}:${e.direction}`)}
                <span class="thing" class:selected={e === exit}>{#if WAY[e.direction]}<span class="faint">{WAY[e.direction]}</span>{/if}<Ref kind="map" id={e.to.id} name={e.to.name} /></span>
              {/each}
            </div>
          </div>
        {/if}
        {#if mobs.length}
          <div class="group">
            <span class="lab">Monsters</span>
            <div class="list">
              {#each mobs as m (m.id)}
                <span class="thing"><Pic kind="mob" id={m.id} size={22} /><Ref kind="mob" id={m.id} name={m.name} icon={false} /><span class="faint tabular">Lv {m.level}</span></span>
              {/each}
            </div>
          </div>
        {/if}
        {#if drops.length}
          <div class="group">
            <span class="lab">Drops</span>
            <div class="list">
              {#each drops as d (d)}<span class="thing"><Pic kind="item" name={d} size={20} /><Ref kind="item" name={d} icon={false} /></span>{/each}
            </div>
          </div>
        {/if}
      </div>
    </div>
    {/if}
  {:else if reading}
    <div class="name">{reading.name}</div>
    <p class="quiet">Its monsters and drops show once the map data has it.</p>
  {:else if lastName}
    <div class="name stale">{lastName}</div>
    <p class="quiet">{who.seenAt != null ? `Last seen ${ago(who.seenAt)}. ` : ""}Its monsters and drops show once the map data has it.</p>
  {:else}
    <p class="quiet">The minimap isn't in view. Its map shows here when it is.</p>
    {#if onfind}<div><button class="btn sm" onclick={onfind}>Find a map</button></div>{/if}
  {/if}
</TitledCard>

<style>
  .at {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--space-2);
  }

  .at .who {
    flex: 1 1 240px;
    min-width: 0;
  }

  /* "Add a note" sits beside Save and looks like it; a written note takes the full width. */
  .at :global(.notes) {
    order: 2;
    flex-basis: 100%;
    margin: 0;
  }

  .at :global(.notes.bare) {
    order: 0;
    flex-basis: auto;
  }

  .at :global(.notes.bare .btn) {
    height: 26px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    font-size: var(--text-xs);
  }

  /* Section headings here are a rule and a word: a filled bar reads like a box to type in. */
  .details :global(.section > .head) {
    padding-left: 0;
    border: 0;
    border-top: 1px solid var(--border);
    border-radius: 0;
    background: none;
    padding-top: var(--space-2);
    min-height: 32px;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .body.beside {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
    gap: var(--space-4);
  }

  :global(:where(html[data-theme^="website-"])) .body.beside {
    grid-template-columns: minmax(0, 1.9fr) minmax(0, 1fr);
  }

  .info {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }

  .thing.selected {
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    outline: 1px solid var(--accent);
    padding: 4px 7px;
  }
  .portal {
    position: absolute;
    width: 16px; height: 16px;
    transform: translate(-50%, -50%);
    border: 3px solid var(--accent);
    border-radius: 50%;
    box-shadow: 0 0 0 2px #201709, 0 0 12px 5px color-mix(in srgb, var(--accent) 65%, transparent);
    background: #513713;
    pointer-events: none;
  }
  .pic {
    position: relative;
    display: none;
    overflow: hidden;
    border-radius: var(--radius);
    background: var(--surface-2);
  }

  .pic.shown {
    display: block;
    width: min(100%, calc(220px * var(--aspect)));
    aspect-ratio: var(--aspect);
    margin: 0 auto;
  }

  .beside .pic.shown {
    width: min(calc(300px * var(--aspect)), 45cqw);
    margin: 0;
  }

  :global(:where(html[data-theme^="website-"])) .beside .pic.shown {
    width: 100%;
    max-width: calc(315px * var(--aspect));
  }

  .pic :global(img) {
    display: block;
  }

  /* The whole picture opens the large view. */
  .enlarge {
    position: absolute;
    inset: 0;
    padding: 0;
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    cursor: zoom-in;
  }

  :global(:where(html[data-theme^="website-"])) .pic :global(img) {
    max-height: 315px;
    object-fit: contain;
  }

  .name {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
  }

  :global(:where(html[data-theme^="website-"])) .name {
    font-size: var(--text-xl);
    letter-spacing: -.035em;
    overflow-wrap: anywhere;
  }

  .stale {
    opacity: 0.7;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1-5);
    margin-top: var(--space-1);
  }

  .chips span {
    padding: var(--space-0-5) var(--space-2);
    border-radius: var(--radius-pill);
    color: var(--muted);
    font-size: var(--text-xs);
  }

  :global(:where(html:not([data-theme^="website-"]))) .chips span {
    background: var(--surface-2);
  }

  :global(:where(html[data-theme^="website-"])) .chips span {
    padding: 0;
  }

  :global(:where(html[data-theme^="website-"])) .chips span + span::before {
    content: "·";
    margin-right: 6px;
    color: var(--faint);
  }

  .place {
    padding: 0;
    border: 0;
    background: none;
    color: var(--ref-map);
    font: inherit;
    cursor: pointer;
  }

  .place:hover {
    text-decoration: underline;
  }

  .chips .town {
    background: var(--accent-soft);
    color: var(--accent-text);
  }

  .chips .seen {
    background: var(--warn-soft);
    color: var(--warn);
  }

  /* In the website's dotted line, colour alone marks these: a fill with no padding crowds the word. */
  :global(:where(html[data-theme^="website-"])) .chips .town,
  :global(:where(html[data-theme^="website-"])) .chips .seen {
    background: none;
  }

  /* Colour on that line means a link, which Town isn't. */
  :global(:where(html[data-theme^="website-"])) .chips .town {
    color: var(--muted);
  }

  .group {
    display: flex;
    flex-direction: column;
    gap: var(--space-1-5);
  }

  .lab {
    color: var(--faint);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1-5) var(--space-4);
  }

  .thing {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
  }

  .faint {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .quiet {
    margin: 0;
    color: var(--muted);
  }

  @container tcard (max-width: 460px) {
    .body.beside {
      display: flex;
    }

    .beside .pic.shown {
      width: min(calc(240px * var(--aspect)), 100%);
      margin: 0 auto;
    }
  }
</style>
