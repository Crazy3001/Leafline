<script lang="ts" module>
  import type { MapDetails, MapPicture } from "$lib/types";

  /** Maps' cards and pictures already fetched, so a map read again never blanks the compass. */
  const cards = new Map<number, MapDetails | null>();
  const pictures = new Map<number, MapPicture | null>();
</script>

<script lang="ts">
  import { websiteDesk } from "$lib/website/desk.svelte";
  // The desk's compass, in the top row of every view: the map you're on, its picture
  // with every portal marked where it stands (CompassMap), or, as the player picks, a band of its
  // portals beside it with the small boxes that show where each stands. With a place set
  // by Go here, the portal to take next is a green ring and the line under the map says where it
  // leads and how far is left; without one, each portal opens its map's card, whose Go sets it.
  // The line opens every portal by name and the route. It follows the map the wayfinder last
  // placed you on (wayfinder.svelte.ts). Information only: Leafline never draws in the game, and
  // the player walks the way themselves. In the desktop top row it is one line, and the map or band
  // floats under it, over the page, while the pointer is on it or it is open. The website keeps the view inline.
  import { tip } from "$lib/tip.svelte";
  import { Check, ChevronDown, Columns3, Image as Picture, MapPin, Minus, Navigation, Plus, X } from "@lucide/svelte";

  import CompassMap from "$lib/components/map/CompassMap.svelte";
  import ConnectionCompass from "$lib/components/map/ConnectionCompass.svelte";
  import RouteSteps from "$lib/components/map/RouteSteps.svelte";
  import Ref from "$lib/components/Ref.svelte";
  import { backend } from "$lib/api";
  import { nav, watchDestination } from "$lib/destination.svelte";
  import { formatNumber } from "$lib/format";
  import { openPeek } from "$lib/peek.svelte";
  import { can, isWeb } from "$lib/platform";
  import GoTo from "$lib/components/map/GoTo.svelte";
  import { live } from "$lib/readings.svelte";
  import { changeSettings, display } from "$lib/settings.svelte";
  import Switch from "$lib/ui/Switch.svelte";
  import { endTrip, trip } from "$lib/wayfinder.svelte";
  import { walkTime } from "$lib/wayfinding";

  let {
    onpick,
    line = false,
    bar = false,
  }: {
    /** Opens where a place is picked (the Map view's Go to…). */
    onpick: () => void;
    /** For a phone: a shorter map and a one-line footer. */
    line?: boolean;
    /** For a row of buttons: the line alone, the map floating under it on hover or click. */
    bar?: boolean;
  } = $props();

  const websiteBar = $derived(bar && websiteDesk());

  watchDestination();

  /** The map's picture, or the band of portals; the player's pick, kept in this browser. */
  type Look = "map" | "portals";
  const LOOK_KEY = "leafline.compass.look";
  function recallLook(): Look {
    try {
      return localStorage.getItem(LOOK_KEY) === "portals" ? "portals" : "map";
    } catch {
      return "map";
    }
  }
  let look = $state<Look>(recallLook());
  function pickLook(next: Look) {
    look = next;
    try {
      localStorage.setItem(LOOK_KEY, next);
    } catch {
      // A convenience only.
    }
  }

  /** How long the map's name must be out of view before the compass says it's the last map seen. */
  const LAST_SEEN_MS = 4000;

  const dest = $derived(nav.destination);
  const here = $derived(trip.here);

  // The map's portals (its card) and where each stands (its picture's marks), fetched once a map.
  let card = $state<MapDetails | null>(null);
  let picture = $state<MapPicture | null>(null);
  const hereId = $derived(here?.id ?? null);
  $effect(() => {
    const id = hereId;
    if (id == null) {
      card = null;
      picture = null;
      return;
    }
    card = cards.get(id) ?? null;
    picture = pictures.get(id) ?? null;
    if (!cards.has(id))
      backend
        .mapCard(id)
        .catch(() => null)
        .then((c) => {
          cards.set(id, c);
          if (hereId === id) card = c;
        });
    if (!pictures.has(id))
      backend
        .mapPicture(id)
        .catch(() => null)
        .then((p) => {
          pictures.set(id, p);
          if (hereId === id) picture = p;
        });
  });

  const route = $derived(dest ? trip.route : null);
  const step = $derived(route?.steps[trip.next] ?? null);
  const left = $derived(route ? route.steps.length - trip.next : 0);
  /** The map you were on before this one, whose way back is where you came in; held while the map is. */
  const came = $derived(trip.cameFrom && trip.cameFrom.id !== hereId ? trip.cameFrom.id : null);
  /** The portal to take from this map, when the next step is a portal from here. */
  const next = $derived(step && !step.travel && step.from.id === hereId ? { portal: step.portal, to: step.to.id } : null);

  /**
   * The map's name is in view; otherwise the map shown is where you were last seen. A map loading
   * hides the name for a moment, so it counts as gone only after a few seconds.
   */
  const inView = $derived(Boolean(live.analysis?.map?.name));
  let reading = $state(true);
  $effect(() => {
    if (inView) {
      reading = true;
      return;
    }
    const timer = setTimeout(() => (reading = false), LAST_SEEN_MS);
    return () => clearTimeout(timer);
  });
  const notReading = $derived(live.liveStatus.state === "off" || live.liveStatus.state === "failed");

  /** With no map placed yet, what the compass is waiting for. */
  const waiting = $derived(
    notReading ? (can.liveReading ? "Not reading the game" : "Share the game window to see this map's portals") : "Waiting to read the minimap",
  );

  let open = $state(false);
  let collapsed = $state(false);
  let root = $state<HTMLElement>();
  const drawerId = "compass-view";
  function outside(event: MouseEvent) {
    if (open && root && !root.contains(event.target as Node)) open = false;
  }
  function keys(event: KeyboardEvent) {
    if (open && event.key === "Escape") {
      open = false;
      root?.querySelector<HTMLElement>(".hub-btn")?.focus();
    }
  }

  /** A portal clicked: its map's card, whose Go heads there. */
  function portalCard(id: number, from: Element) {
    const exit = card?.exits.find((e) => e.to.id === id);
    openPeek({ kind: "map", id, name: exit?.to.name ?? null }, from);
  }

  /** The band's portals each side: a phone shows them when a map has two at most, else only the next. */
  const perSide = $derived(line ? ((card?.exits.length ?? 0) <= 2 ? 1 : 0) : 2);

  const fares = $derived(route?.steps.slice(trip.next).reduce((sum, s) => sum + (s.travel?.fare ?? 0), 0) ?? 0);
</script>

<svelte:window onclick={outside} onkeydown={keys} />

<!-- The band's middle: where you are; the line under it names the map. -->
{#snippet pin()}<span class="pin" use:tip={"You're on this map"}><MapPin size={14} /></span>{/snippet}

{#snippet view()}
  {#if here && look === "map"}
    <CompassMap
      map={here}
      {picture}
      compact={websiteBar}
      nextDirection={step?.direction}
      exits={card?.exits ?? []}
      {next}
      {came}
      height={websiteBar ? 78 : line ? 72 : 112}
      tallest={websiteBar ? 86 : line ? 140 : 200}
      onportal={portalCard}
    />
  {:else if here}
    <ConnectionCompass
      layout="strip"
      exits={card?.exits ?? []}
      map={here}
      current={reading ? here : null}
      points={picture?.points ?? null}
      {next}
      {came}
      {perSide}
      doors={0}
      hub={pin}
      onmore={() => (open = true)}
      onnavigate={portalCard}
    />
  {/if}
{/snippet}

{#snippet drawer()}
      {#if here}
        <p class="d-head">
          Portals on <Ref kind="map" id={here.id} name={here.name} />{#if !reading}<span class="seen"> · last seen</span>{/if}
        </p>
        <ConnectionCompass
          exits={card?.exits ?? []}
          map={here}
          current={reading ? here : null}
          points={picture?.points ?? null}
          {next}
          onnavigate={portalCard}
        />
        <p class="note">Where each portal stands is from the map data. Leafline doesn't know where you stand.</p>
      {/if}
      {#if dest}
        <p class="d-head route-head">
          To <Ref kind={dest.kind === "npc" ? "npc" : "map"} id={dest.kind === "npc" ? null : dest.maps[0].id} name={dest.name} />{#if dest.kind === "npc" && route?.to}<span
              class="faint">{` · on ${route.to.name}`}</span
            >{/if}
        </p>
        {#if route && route.steps.length}
          {#if websiteBar && here}<p class="note">You’re here · {here.name}</p>{/if}
          <RouteSteps {route} current={trip.next} note={false} />
          <p class="note tabular">
            {route.steps.length} {route.steps.length === 1 ? "step" : "steps"}{#if route.walkSeconds != null && !route.steps.some((s) => s.travel)}, about
              {walkTime(route.walkSeconds)} on foot{/if}{#if fares} · {formatNumber(fares)} mesos in fares{/if}
          </p>
        {:else if trip.lost}
          <p class="note">{display.travel.enabled ? "Some trips need a ship or an NPC." : "Taxis and scrolls may find a way."}</p>
        {/if}
        <div class="switch-row">
          <span class="s-name">Taxis and return scrolls</span>
          <Switch
            checked={display.travel.enabled}
            label="Taxis and return scrolls"
            onchange={(on) => void changeSettings({ travel: { ...display.travel, enabled: on } })}
          />
        </div>
      {:else if !isWeb}
        <p class="note">Click a portal for its map, and Go to head there, or <button class="link" onclick={onpick}>pick a place</button> in the Map view.</p>
      {/if}
      {#if isWeb}
        {#if !dest}<div class="goto"><GoTo /></div>{/if}
        <p class="note">Click a portal for its map, or <button class="link" onclick={() => { open = false; onpick?.(); }}>open this one in Look up</button>.</p>
      {/if}
{/snippet}

<div class="compass" class:line class:bar class:inline-view={websiteBar && here != null} class:open class:portals={look === "portals"} class:going={dest && step} bind:this={root}>
  {#if !bar}{@render view()}{/if}
  <div class="foot">
    {#if websiteBar}<span class="route-icon" aria-hidden="true"><Navigation size={20} /></span>{/if}
    <button
      class="hub-btn"
      aria-expanded={open}
      aria-controls={drawerId}
      use:tip={open || bar ? null : dest ? "Every portal here, and the whole route" : "Every portal here, by name"}
      onclick={() => (open = !open)}
    >
      <span class="here-name">
        {#if websiteBar && step}{step.travel?.service ?? (step.direction === "west" ? "West portal" : step.direction === "east" ? "East portal" : "Next portal")} → {step.to.name}{:else}{here?.name ?? waiting}{/if}{#if here && !reading}<span class="seen">Waiting for map read</span>{:else if here && trip.unsure}<span
            class="seen">unclear</span
          >{/if}
      </span>
      {#if trip.arrived}
        <span class="sub good"><Check size={11} strokeWidth={3} />{trip.arrived}</span>
      {:else if dest}
        <span class="sub" class:warn={trip.lost}>
          {#if step}
            {#if websiteBar}{here?.name} · {left} {left === 1 ? "map" : "maps"} to {dest.name}
            {:else}<b>Next:</b>
            {step.travel ? `${step.travel.service} →` : "→"}
            {step.to.name} · {left} {left === 1 ? "map" : "maps"} to {dest.name}{/if}
          {:else if trip.lost}
            No known way to {dest.name}
          {:else if here}
            Working out the way to {dest.name}…
          {:else}
            Heading for {dest.name}
          {/if}
        </span>
      {:else if here?.street && !line}
        <span class="sub faint">{here.street}</span>
      {/if}
      {#if !websiteBar || !dest}<span class="chev" class:open aria-hidden="true"><ChevronDown size={12} /></span>{/if}
    </button>
    {#if websiteBar && here && !collapsed}
      <div class="preview">{@render view()}</div>
    {/if}
    <div class="compass-actions">
    {#if websiteBar && dest}
      <button class="route-control" onclick={() => (open = !open)} aria-expanded={open}>Full route <ChevronDown size={14} /></button>
      <button class="route-control" onclick={() => (collapsed = !collapsed)} aria-label={collapsed ? "Expand GPS" : "Collapse GPS"} aria-expanded={!collapsed} use:tip={collapsed ? "Expand GPS" : "Collapse GPS"}>
        {#if collapsed}<Plus size={14} />{:else}<Minus size={14} />{/if}
      </button>
    {/if}
    {#if here}
      <div class="looks" role="radiogroup" aria-label="Compass shows">
        <button role="radio" aria-checked={look === "map"} aria-label="The map's picture" use:tip={"The map's picture"} onclick={() => pickLook("map")}
          ><Picture size={12} /></button
        >
        <button role="radio" aria-checked={look === "portals"} aria-label="Its portals" use:tip={"Its portals, side by side"} onclick={() => pickLook("portals")}
          ><Columns3 size={12} /></button
        >
      </div>
    {/if}
    {#if dest}
      <button class="end" aria-label={`Stop heading for ${dest.name}`} use:tip={"Stop heading there"} onclick={() => endTrip()}
        ><X size={13} /></button
      >
    {:else}
      <button class="end" aria-label="Pick a place to head for" use:tip={"Pick a place to head for"} onclick={onpick}
        ><Navigation size={12} />{#if websiteBar}Route{/if}</button
      >
    {/if}
    </div>
  </div>

  {#if bar && !websiteBar && (here || open)}
    <!-- Floats over the page from the line; its top padding bridges the gap so hover holds. -->
    <div class="float">
      {#if here}<div class="float-card">{@render view()}</div>{/if}
      {#if open}<div class="drawer in-float" id={drawerId}>{@render drawer()}</div>{/if}
    </div>
  {/if}

  {#if open && (!bar || websiteBar)}
    <div class="drawer" id={drawerId}>{@render drawer()}</div>
  {/if}
</div>

<style>
  .compass {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-1-5);
    width: 460px;
    max-width: 100%;
    padding: var(--space-1-5);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }

  .compass.portals:not(.line, .bar) {
    width: 580px;
  }

  .compass.going {
    border-color: color-mix(in srgb, var(--accent) 50%, var(--control-line));
  }

  .compass.line {
    width: 100%;
    gap: var(--space-1);
    padding: var(--space-1);
  }

  .compass.bar {
    width: 100%;
    justify-content: center;
    min-height: var(--control-h);
    padding: 2px var(--space-1-5) 2px var(--space-2);
    border-radius: var(--radius-pill);
  }

  /* Only as wide as what it says; the page centres it. */
  :global(:where(html[data-theme^="website-"])) .compass.bar {
    width: fit-content;
    max-width: 100%;
    padding: 9px 12px;
    min-height: 52px;
    border-radius: var(--radius);
    background: var(--surface);
  }

  :global(:where(html[data-theme^="website-"])) .route-icon {
    display: grid;
    place-items: center;
    padding: 0 12px 0 4px;
    margin-right: 6px;
    border-right: 1px solid var(--control-line);
    color: var(--accent-text);
  }

  :global(:where(html[data-theme^="website-"])) .bar .here-name {
    color: var(--text);
    font-size: var(--text-xl);
    white-space: normal;
    overflow-wrap: anywhere;
  }

  :global(:where(html[data-theme^="website-"])) .bar .sub {
    white-space: normal;
    overflow-wrap: anywhere;
  }

  :global(:where(html[data-theme^="website-"])) .bar .end {
    width: auto;
    min-width: 30px;
    height: 30px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding-inline: 8px;
    background: var(--surface);
    border-radius: var(--radius-sm);
  }

  .compass.bar.inline-view .foot {
    display: grid;
    grid-template-columns: auto minmax(0, max-content) minmax(0, max-content) auto;
    align-items: center;
    gap: var(--space-3);
  }

  .inline-view .compass-actions {
    grid-column: -2;
    justify-self: end;
  }

  .inline-view.going .hub-btn {
    padding-right: 0;
  }

  .inline-view .preview {
    padding-left: 6px;
  }

  .compass-actions {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }

  .inline-view.portals .preview {
    width: max-content;
    max-width: 100%;
    padding-left: 13px;
  }

  .inline-view.portals .preview :global(.strip .slot) {
    flex: 0 1 auto;
  }

  @container desk-main (max-width: 860px) {
    .compass.bar.inline-view .foot {
      grid-template-columns: auto minmax(0, 1fr) auto;
    }

    .compass.bar.inline-view .preview {
      grid-column: 1 / -1;
      grid-row: 2;
      padding-left: 0;
    }
  }

  @container desk-main (max-width: 540px) {
    .compass.bar.inline-view .foot {
      grid-template-columns: auto minmax(0, 1fr);
    }

    .inline-view .compass-actions {
      grid-column: 1 / -1;
    }
  }

  @container desk-main (max-width: 400px) {
    .inline-view.portals .preview :global(.strip) {
      flex-direction: column;
      align-items: stretch;
      gap: var(--space-1);
    }

    .inline-view.portals .preview :global(.slot) {
      flex-wrap: wrap;
      justify-content: center;
    }

    .inline-view.portals .preview :global(.wire) {
      display: none;
    }

    .inline-view.portals .preview :global(.strip .node) {
      max-width: 100%;
    }

    .inline-view .compass-actions {
      flex-wrap: wrap;
      justify-content: flex-end;
    }
  }

  .route-control {
    display: inline-flex; align-items: center; gap: 4px; padding: 8px; border: 1px solid var(--control-line); border-radius: var(--radius-sm); background: var(--surface); color: var(--accent-text); cursor: pointer; white-space: nowrap;
  }

  .preview {
    min-width: 0;
  }

  :global(:where(html[data-theme^="website-"])) .bar .looks {
    background: var(--surface);
  }

  .compass.bar .hub-btn {
    line-height: 1.2;
  }

  .float {
    position: absolute;
    top: 100%;
    left: 50%;
    z-index: 31;
    display: none;
    width: 460px;
    max-width: calc(100vw - 2 * var(--space-3));
    padding-top: var(--space-1-5);
    transform: translateX(-50%);
  }

  .compass.portals .float {
    width: 580px;
  }

  .compass.bar:hover .float,
  .compass.bar:focus-within .float,
  .compass.bar.open .float {
    display: block;
  }

  .float-card {
    padding: var(--space-1-5);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--card-shadow), 0 12px 32px rgb(0 0 0 / 0.18);
  }

  .foot {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
  }

  .hub-btn {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    padding: 0 var(--space-5, 20px) 0 var(--space-1);
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    font: inherit;
    line-height: 1.3;
    text-align: left;
    cursor: pointer;
    position: relative;
  }

  .hub-btn:hover .here-name {
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
  }

  .hub-btn:focus-visible,
  .end:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .here-name,
  .sub {
    display: block;
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .here-name {
    color: var(--map);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .seen {
    margin-left: var(--space-1);
    color: var(--warn);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    font-weight: var(--weight-body);
  }

  .sub {
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .sub :global(svg) {
    margin-right: 3px;
    vertical-align: -1px;
  }

  .sub b {
    color: var(--accent-text-strong);
    font-weight: var(--weight-strong);
  }

  .sub.good {
    color: var(--good);
  }

  .sub.warn {
    color: var(--warn);
  }

  .faint {
    color: var(--faint);
  }

  .chev {
    position: absolute;
    right: 0;
    top: 50%;
    display: grid;
    color: var(--faint);
    transform: translateY(-50%);
    transition: transform 0.14s ease;
  }

  .chev.open {
    transform: translateY(-50%) rotate(180deg);
  }

  .end {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 26px;
    height: 26px;
    border: var(--line-w) solid var(--control-line);
    border-radius: 50%;
    background: var(--surface);
    color: var(--muted);
    cursor: pointer;
  }

  .looks {
    display: inline-flex;
    flex: none;
    padding: 2px;
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-pill);
  }

  .looks button {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-pill);
    background: none;
    color: var(--faint);
    cursor: pointer;
  }

  .looks button[aria-checked="true"] {
    background: var(--accent-soft);
    color: var(--accent-text-strong);
  }

  .looks button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .compass :global(.strip .hub) {
    min-width: 0;
    padding: var(--space-1);
  }

  .compass.line :global(.strip .node),
  .compass.line :global(.strip .node.next) {
    min-width: 44px;
    max-width: 140px;
    flex-shrink: 1;
  }

  .pin {
    display: grid;
    place-items: center;
    color: var(--map);
  }

  .end:hover {
    background: var(--surface-2);
    color: var(--text);
  }

  /* The drawer scrolls, so the matches take their own room in it instead of floating past its edge. */
  .goto :global(.results) {
    position: static;
    margin-top: var(--space-1);
  }

  .drawer {
    position: absolute;
    top: calc(100% + var(--space-1-5));
    left: 50%;
    z-index: 30;
    width: min(560px, calc(100vw - 2 * var(--space-3)));
    max-height: min(72vh, 620px);
    overflow-y: auto;
    padding: var(--space-3);
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--card-shadow), 0 12px 32px rgb(0 0 0 / 0.18);
    transform: translateX(-50%);
  }

  .drawer.in-float {
    position: static;
    width: auto;
    max-height: min(60vh, 520px);
    margin-top: var(--space-1-5);
    transform: none;
  }

  .compass.bar.open .float {
    width: 560px;
  }

  .d-head {
    margin: 0 0 var(--space-1);
    font-size: var(--text-md);
  }

  .route-head:not(:first-child) {
    margin-top: var(--space-3);
    padding-top: var(--space-2);
    border-top: var(--line-w) solid var(--line);
  }

  .note {
    margin: var(--space-1-5) 0 0;
    color: var(--faint);
    font-size: var(--text-xs);
    line-height: 1.4;
  }

  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent-text);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }

  .switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    margin-top: var(--space-2);
    padding-top: var(--space-2);
    border-top: var(--line-w) solid var(--line);
  }

  .s-name {
    color: var(--muted);
    font-size: var(--text-xs);
  }
</style>
