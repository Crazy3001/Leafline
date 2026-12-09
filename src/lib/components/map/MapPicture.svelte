<script lang="ts">
  // A map's picture, cut to what is drawn and dimmed, with its portals, NPCs and spawn points
  // marked where they stand, at the same size however wide the panel. Each mark opens its card;
  // a teleport within the map points out where it comes out instead. The picture is downloaded
  // the first time it is shown.
  //
  // Clicking the picture opens it large (BigMap), and only there does it zoom: the zoom buttons or
  // a double-click zoom in, and dragging moves around; the marks stay the same size, so a crowded
  // town spreads out. The wheel only ever scrolls. The portal the trip takes next, and portals
  // pointed at in the Portals section, stand out. Spawn points show the monster's own picture, growing a little as
  // the zoom goes in; a dot stands in when pictures are off or missing. NPCs the player's quests
  // under way lead to (who takes each in, or gave it when that isn't known) get a gold ring and badge.
  // A spawn's monster stands on its spot at the size the picture draws it, so it covers the
  // monster already in the picture; the legend can hide our spawn marks.
  // Given the map, the heat of where the player stood there (MapHeatLayer) lies under the marks,
  // and the legend can hide it. Its zones can be picked, on the picture or under it (HeatCompare),
  // and compared with each other and the whole map.
  import { Check, LoaderCircle, Maximize2, Minus, Plus, Scan, ScrollText } from "@lucide/svelte";

  import { openBigMap } from "$lib/bigmap.svelte";
  import { openPeek } from "$lib/peek.svelte";
  import { pictureUrl } from "$lib/pictures";
  import { backend } from "$lib/api";
  import { characters } from "$lib/characters.svelte";
  import { history, watchHistory } from "$lib/history.svelte";
  import { mapLabel } from "$lib/format";
  import { mapTotals } from "$lib/communityShare.svelte";
  import HeatCompare from "./HeatCompare.svelte";
  import { growSpots, heatUnits, loadSpots } from "$lib/heatSpots.svelte";
  import MapHeatLayer from "./MapHeatLayer.svelte";
  import { formatNumber } from "$lib/format";
  import { questNpcs, watchNextUp, type QuestNpcPart } from "$lib/nextup.svelte";
  import { fold, logged, markOf } from "$lib/questlog.svelte";
  import { tip } from "$lib/tip.svelte";
  import type { MapHeat, MapPicture, MapRef, MobRow, ViewPoint } from "$lib/types";
  import Pic from "$lib/ui/Pic.svelte";

  let {
    mapId,
    map = null,
    picture,
    done,
    highlight = null,
    mobs = [],
    npcs = [],
    next = null,
    lit = null,
    onhoverportal,
    tallest,
    large = false,
  }: {
    mapId: number;
    /** The map itself, for the heat of where the player stood on it; none is drawn without it. */
    map?: MapRef | null;
    /** The picture's size and marks, fetched by the map's card; null while loading or missing. */
    picture: MapPicture | null;
    /** The fetch has finished, found or not. */
    done: boolean;
    /** The map's monsters, for their levels in a spawn point's tooltip. */
    mobs?: Pick<MobRow, "id" | "name" | "level" | "hp" | "exp" | "boss">[];
    /** The map's NPCs, for how many quests each gives. */
    npcs?: { id: number; quests: { id: number; name: string }[] }[];
    /** A monster whose spawn points stand out, such as the one under the pointer in the list. */
    highlight?: string | null;
    /** The portal the trip being followed takes next from this map. */
    next?: { portal: string | null; to: number } | null;
    /** A map whose portals stand out, as when its card in the Portals section is pointed at. */
    lit?: number | null;
    /** Pointing at a portal out, or leaving it. */
    onhoverportal?: (to: number | null) => void;
    /** The most height the picture takes, in pixels; a squarer map is then narrower and centred. */
    tallest?: number;
    /** This is the large view itself: it zooms, where a picture in the page opens that view. */
    large?: boolean;
  } = $props();

  watchNextUp();

  let failed = $state(false);
  let loaded = $state(false);
  /** The teleport whose exit is pointed out, by the clicked one's index. */
  let paired = $state<number | null>(null);

  // Zoom: how many times bigger, and the picture's point (0 to 1 across and down) at the middle.
  const MAX_ZOOM = 6;
  let zoom = $state(1);

  // Where the player stood here, over the active character's saved sessions (or everyone's).
  watchHistory();
  let heat = $state<MapHeat | null>(null);
  let showHeat = $state(true);
  /** Spots and zones picked to compare, by key, and whether the whole map is. */
  let picked = $state<string[]>([]);
  let wholePicked = $state(false);
  const pick = (key: string) => (picked = picked.includes(key) ? picked.filter((p) => p !== key) : [...picked, key]);
  /** The player's kept spots with time here, then the zones in none. */
  const heatMap = $derived(map ? mapLabel(map) : "");
  const units = $derived(heat && heatMap ? heatUnits(heatMap, heat) : []);
  $effect(() => growSpots(heatMap, units));
  let showSpawns = $state(true);

  // Where everyone who shares trains here, from the community totals (3 or more players). Off until
  // the player turns it on; it and their own heat take turns, so the two colours never mix.
  let playersHeat = $state<MapHeat | null>(null);
  let showPlayers = $state(false);
  $effect(() => {
    const id = mapId;
    playersHeat = null;
    showPlayers = false;
    let gone = false;
    mapTotals(id).then(
      (t) => {
        if (gone || !t?.heat?.squares.length) return;
        const cells = t.heat.squares.map(([x, y, h]) => ({ x, y, heat: h }));
        const none = { left: 0, top: 0, right: 1, bottom: 1, x: 0.5, y: 0.5, seconds: 0, exp: 0, kills: 0, mesos: 0, percent: 0, enough: false };
        playersHeat = { map: "", sessions: t.heat.reporters, areas: [], whole: { ...none, cells } };
      },
      () => {},
    );
    return () => (gone = true);
  });
  const togglePlayers = () => {
    showPlayers = !showPlayers;
    if (showPlayers) showHeat = false;
  };
  const toggleHeat = () => {
    showHeat = !showHeat;
    if (showHeat) showPlayers = false;
  };
  $effect(() => {
    void history.value;
    const label = map ? mapLabel(map) : null;
    const character = characters.viewing;
    heat = null;
    if (!label) return;
    let gone = false;
    Promise.all([backend.mapHeat(label, character), loadSpots(label).catch(() => {})]).then(
      ([h]) => !gone && (heat = h.areas.length ? h : null),
      () => {},
    );
    return () => (gone = true);
  });
  /** The shown part in game pixels, where heat is kept; without it heat can't be placed. */
  const frame = $derived(picture?.gameFrame ?? null);
  let cx = $state(0.5);
  let cy = $state(0.5);
  let width = $state(0);

  $effect(() => {
    void mapId;
    failed = false;
    loaded = false;
    paired = null;
    picked = [];
    wholePicked = false;
    zoom = 1;
    cx = 0.5;
    cy = 0.5;
  });

  const src = $derived(picture ? pictureUrl("mapview", mapId) : null);
  const height = $derived(picture && width ? (width * picture.height) / picture.width : 0);
  /** Keeps the middle where the picture still fills the frame. */
  function settle() {
    const half = 1 / (2 * zoom);
    cx = Math.min(Math.max(cx, half), 1 - half);
    cy = Math.min(Math.max(cy, half), 1 - half);
  }
  const left = $derived(width / 2 - cx * width * zoom);
  const top = $derived(height / 2 - cy * height * zoom);

  /** Zooms to `to`, keeping the picture's point under (x, y) in the frame where it is. */
  function zoomTo(to: number, x = width / 2, y = height / 2) {
    const next = Math.min(Math.max(to, 1), MAX_ZOOM);
    if (!width || !height || next === zoom) return;
    const u = (x - left) / (width * zoom);
    const v = (y - top) / (height * zoom);
    cx = u - (x - width / 2) / (width * next);
    cy = v - (y - height / 2) / (height * next);
    zoom = next;
    settle();
  }

  function reset() {
    zoom = 1;
    cx = 0.5;
    cy = 0.5;
  }

  // Dragging moves around a zoomed picture. A press only becomes a drag once it moves a little,
  // so clicking a mark still opens its card; the click that ends a drag opens nothing.
  let press: { id: number; x: number; y: number; cx: number; cy: number } | null = null;
  let dragging = $state(false);
  let dragged = false;

  function down(e: PointerEvent) {
    if (e.button !== 0 || zoom === 1) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, cx, cy };
  }

  function move(e: PointerEvent) {
    if (!press || e.pointerId !== press.id) return;
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    if (!dragging) {
      if (Math.hypot(dx, dy) < 4) return;
      dragging = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    cx = press.cx - dx / (width * zoom);
    cy = press.cy - dy / (height * zoom);
    settle();
  }

  function up(e: PointerEvent) {
    if (!press || e.pointerId !== press.id) return;
    dragged = dragging;
    press = null;
    dragging = false;
  }

  function swallowDragClick(e: MouseEvent) {
    if (!dragged) return;
    dragged = false;
    e.stopPropagation();
    e.preventDefault();
  }

  const enlarge = () => openBigMap(mapId, next);

  /** A click on the picture itself, not on a mark or a button, opens it large. */
  function click(e: MouseEvent) {
    if (large || !loaded || (e.target as Element).closest(".mark, .zoom, .area")) return;
    enlarge();
  }

  /** Double-click in the large view: zoom in on the spot, or back out when already in. Not on a mark. */
  function doubleClick(e: MouseEvent) {
    if (!large || (e.target as Element).closest(".mark, .zoom, .area")) return;
    if (zoom > 1) return reset();
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    zoomTo(2.5, e.clientX - box.left, e.clientY - box.top);
  }

  /** Drawn bottom to top: teleports, spawns, NPCs, then portals out on top. */
  const ORDER = (p: ViewPoint) => (p.teleport ? 0 : p.kind === "mob" ? 1 : p.kind === "npc" ? 2 : 3);
  const marks = $derived(picture ? [...picture.points].sort((a, b) => ORDER(a) - ORDER(b)) : []);
  /** How many spawn points each monster has here, by id. */
  const spawnsOf = $derived(
    marks.reduce((n, p) => (p.kind === "mob" ? n.set(p.id, (n.get(p.id) ?? 0) + 1) : n), new Map<number, number>()),
  );
  const mobOf = (id: number) => mobs.find((m) => m.id === id) ?? null;
  const questsOf = (id: number) => npcs.find((n) => n.id === id)?.quests.length ?? 0;
  /** The NPCs the player's quests under way lead to, by name folded. */
  const questParts = $derived(questNpcs());
  const partsOf = (p: ViewPoint): QuestNpcPart[] | null => (p.kind === "npc" ? (questParts.get(fold(p.name)) ?? null) : null);
  /**
   * Quests an NPC gives that the player can take now: only ones the Quest window's Available tab
   * listed (or the player marked so), never ones the data merely suggests they could.
   */
  const offersOf = (p: ViewPoint): string[] | null => {
    if (p.kind !== "npc") return null;
    const gives = npcs.find((n) => n.id === p.id)?.quests ?? [];
    const open = gives.filter((q) => markOf(logged(q.id), q.id) === "available").map((q) => q.name);
    return open.length ? open : null;
  };
  const partLine = (part: QuestNpcPart) =>
    part.handIn
      ? `${part.ready ? "Ready to turn in" : "Turn in"} ${part.quest} here`
      : `Gave you ${part.quest}${part.ready ? " · ready to turn in" : ""}`;
  const counts = $derived({
    portals: marks.filter((p) => p.kind === "portal" && !p.teleport && !p.hidden).length,
    hidden: marks.filter((p) => p.kind === "portal" && !p.teleport && p.hidden).length,
    teleports: marks.filter((p) => p.teleport).length,
    npcs: marks.filter((p) => p.kind === "npc").length,
    questNpcs: marks.filter((p) => partsOf(p)).length,
    offers: marks.filter((p) => !partsOf(p) && offersOf(p)).length,
    spawns: marks.filter((p) => p.kind === "mob").length,
  });

  /** The portals out that the trip takes next: by the portal's own name, or else any to that map. */
  const nextMarks = $derived.by(() => {
    if (!next) return new Set<ViewPoint>();
    const out = marks.filter((p) => p.kind === "portal" && !p.teleport);
    const named = next.portal ? out.filter((p) => p.portal === next.portal) : [];
    return new Set(named.length ? named : out.filter((p) => p.id === next.to));
  });

  /** The other end of a teleport: where it comes out, or the teleports that come out here. */
  function endsOf(index: number): Set<number> {
    const from = marks[index];
    const ends = new Set<number>([index]);
    marks.forEach((p, i) => {
      if (!p.teleport || i === index) return;
      if ((from.toPortal && p.portal === from.toPortal) || (from.portal && p.toPortal === from.portal)) ends.add(i);
    });
    return ends;
  }

  function open(index: number, target: Element) {
    const point = marks[index];
    if (point.teleport) {
      paired = paired === index ? null : index;
      return;
    }
    if (!point.known) return;
    const kind = point.kind === "portal" ? "map" : point.kind;
    openPeek({ kind, id: point.id, name: point.name }, target);
  }

  function label(point: ViewPoint) {
    if (point.teleport) return `Teleport ${point.portal ?? ""} within this map`;
    if (point.kind === "portal") return `${point.hidden ? "Hidden portal" : "Portal"} to ${point.name}`;
    if (point.kind === "npc") {
      const parts = partsOf(point);
      const lines = [...(parts ?? []).map(partLine), ...(offersOf(point) ?? []).map((q) => `You can take ${q}`)];
      return lines.length ? `${point.name}: ${lines.join(", ")}` : point.name;
    }
    return `${point.name} spawn`;
  }

  const pairedEnds = $derived(paired == null ? new Set<number>() : endsOf(paired));

  /** A spawn point's monster picture: small enough that a crowded map stays readable, bigger zoomed in. */
  const mobSize = $derived(Math.round(Math.min(34, 18 + (zoom - 1) * 6)));
  /** Each monster picture's own size in game pixels, by monster, once it has loaded. */
  let natural = $state<Record<number, { width: number; height: number }>>({});
  /** Screen pixels per game pixel: the picture is drawn one game pixel to one of its own. */
  const scale = $derived(picture && width ? (width * zoom) / (picture.nativeWidth || picture.width) : 0);
  /**
   * A monster as big as the picture draws it, a little over so it hides the one drawn there, and
   * never so small it's hard to point at. Before its size is known, the old fixed size.
   */
  function spawnSize(id: number): number | null {
    const own = natural[id];
    if (!own || !scale) return null;
    return Math.round(Math.min(140, Math.max(16, Math.max(own.width, own.height) * scale * 1.12)));
  }
</script>

{#if picture && src && !failed}
  <!-- The corner button does the same for the keyboard. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <div
    class="stage"
    class:large
    class:zoomed={zoom > 1}
    class:dragging
    style:aspect-ratio="{picture.width} / {picture.height}"
    style:max-width={tallest ? `${(tallest * picture.width) / picture.height}px` : null}
    bind:clientWidth={width}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onclickcapture={swallowDragClick}
    onclick={click}
    ondblclick={doubleClick}
    role="group"
    aria-label="Map picture"
  >
    <div class="layer" style:width="{zoom * 100}%" style:height="{zoom * 100}%" style:left="{left}px" style:top="{top}px">
      <img
        {src}
        alt=""
        class:ready={loaded}
        draggable="false"
        onload={() => (loaded = true)}
        onerror={() => (failed = true)}
      />
      {#if loaded && heat && frame && showHeat}
        <MapHeatLayer {heat} {frame} {units} {picked} onpick={pick} />
      {:else if loaded && playersHeat && frame && showPlayers}
        <MapHeatLayer heat={playersHeat} {frame} players />
      {/if}
      {#if loaded}
        {#each marks as point, i (i)}
          {#if point.kind !== "mob" || showSpawns}
          {@const out = point.kind === "portal" && !point.teleport}
          {@const parts = partsOf(point)}
          {@const offers = parts ? null : offersOf(point)}
          <button
            class="mark {point.kind}"
            class:teleport={point.teleport}
            class:hidden={point.hidden && !point.teleport}
            class:lit={(point.kind === "mob" && highlight != null && point.name === highlight) || (out && lit === point.id)}
            class:dim={point.kind === "mob" && highlight != null && point.name !== highlight}
            class:next={nextMarks.has(point)}
            class:paired={pairedEnds.has(i)}
            class:unknown={!point.known && !point.teleport}
            class:quest={parts != null}
            class:ready={parts?.some((p) => p.ready) ?? false}
            class:offer={offers != null}
            class:feet={point.kind === "mob" && spawnSize(point.id) != null}
            style:left="{point.x * 100}%"
            style:top="{point.y * 100}%"
            aria-label={label(point)}
            use:tip={markTip}
            onclick={(e) => open(i, e.currentTarget)}
            onmouseenter={out ? () => onhoverportal?.(point.id) : undefined}
            onmouseleave={out ? () => onhoverportal?.(null) : undefined}
          >
            {#if point.kind === "mob"}
              <Pic
                kind="mob"
                id={point.id}
                name={point.name}
                size={spawnSize(point.id) ?? mobSize}
                class="mob-pic"
                onstate={(shown, size) => {
                  if (shown && size && !natural[point.id]) natural[point.id] = size;
                }}
              >
                {#snippet fallback()}<span class="shape"></span>{/snippet}
              </Pic>
            {:else}
              <span class="shape"></span>
              {#if parts}
                <span class="badge" aria-hidden="true">
                  {#if parts.some((p) => p.ready)}<Check size={10} strokeWidth={3.5} />{:else}<ScrollText size={10} strokeWidth={2.5} />{/if}
                </span>
              {:else if offers}
                <span class="badge" aria-hidden="true">!</span>
              {/if}
            {/if}
          </button>
          {#snippet markTip()}
            {#if point.teleport}
              <span class="tip-head">
                <span class="tip-key teleport" aria-hidden="true"></span>
                <span>
                  <span class="tip-title">Teleport within this map</span>
                  <span class="tip-sub">{point.toPortal ? "Click to see where it comes out" : "Where a teleport comes out"}</span>
                </span>
              </span>
            {:else if point.kind === "portal"}
              <span class="tip-head">
                <Pic kind="mark" id={point.id} name={point.name} size={26}>
                  {#snippet fallback()}<span class="tip-key portal" aria-hidden="true"></span>{/snippet}
                </Pic>
                <span>
                  <span class="tip-title">{point.name}</span>
                  <span class="tip-sub"
                    >{nextMarks.has(point) ? "Your next step · " : ""}{point.hidden ? "Hidden portal" : "Portal"}{point.known
                      ? " · click for the map's card"
                      : " · not in the map data"}</span
                  >
                </span>
              </span>
            {:else if point.kind === "npc"}
              {@const quests = questsOf(point.id)}
              {@const offers = offersOf(point)}
              <span class="tip-head">
                <Pic kind="npc" id={point.id} name={point.name} size={34} />
                <span>
                  <span class="tip-title">{point.name}</span>
                  <span class="tip-sub">NPC{quests ? ` · ${quests} quest${quests === 1 ? "" : "s"}` : ""}</span>
                </span>
              </span>
              {#if parts}
                <span class="tip-quests">
                  {#each parts as part (part.quest)}<span class:ready={part.ready}>{partLine(part)}</span>{/each}
                </span>
              {/if}
              {#if offers}
                <span class="tip-quests tip-offers">
                  {#each offers as quest (quest)}<span>You can take {quest}</span>{/each}
                </span>
              {/if}
            {:else}
              {@const mob = mobOf(point.id)}
              {@const spots = spawnsOf.get(point.id) ?? 1}
              <span class="tip-head">
                <Pic kind="mob" id={point.id} name={point.name} size={34} />
                <span>
                  <span class="tip-title">{point.name}{mob?.boss ? " · boss" : ""}</span>
                  <span class="tip-sub tabular">{spots} spawn point{spots === 1 ? "" : "s"} on this map</span>
                </span>
              </span>
              {#if mob}
                <span class="tip-stats tabular">
                  <span><b>Lv</b> {mob.level}</span><span><b>HP</b> {formatNumber(mob.hp)}</span><span
                    ><b>EXP</b> {formatNumber(mob.exp)}</span
                  >
                </span>
              {/if}
            {/if}
          {/snippet}
          {/if}
        {/each}
      {/if}
    </div>

    {#if loaded && !large}
      <div class="zoom">
        <button use:tip={"Enlarge the map"} aria-label="Enlarge the map" onclick={enlarge}><Maximize2 size={12} /></button>
      </div>
    {:else if loaded}
      <div class="zoom" role="toolbar" aria-label="Zoom">
        <button use:tip={"Zoom out"} aria-label="Zoom out" disabled={zoom <= 1} onclick={() => zoomTo(zoom / 1.6)}
          ><Minus size={12} /></button
        >
        <span class="level tabular" aria-live="polite">{zoom < 1.05 ? "1" : zoom.toFixed(1)}×</span>
        <button use:tip={"Zoom in"} aria-label="Zoom in" disabled={zoom >= MAX_ZOOM} onclick={() => zoomTo(zoom * 1.6)}
          ><Plus size={12} /></button
        >
        {#if zoom > 1}
          <button use:tip={"Fit the whole map"} aria-label="Fit the whole map" onclick={reset}><Scan size={12} /></button>
        {/if}
      </div>
    {/if}
  </div>
  <p class="legend">
    {#if counts.portals}<span><i class="key portal"></i>Portals</span>{/if}
    {#if counts.hidden}<span><i class="key portal hidden"></i>Hidden</span>{/if}
    {#if counts.teleports}<span><i class="key teleport"></i>Teleports</span>{/if}
    {#if counts.npcs}<span><i class="key npc"></i>NPCs</span>{/if}
    {#if counts.questNpcs}<span><i class="key npc quest"></i>For your quests</span>{/if}
    {#if counts.offers}<span><i class="key npc offer"></i>Quests you can take</span>{/if}
    {#if counts.spawns}
      <button
        class="heat-toggle"
        class:off={!showSpawns}
        aria-pressed={showSpawns}
        use:tip={showSpawns ? "Hide the spawn marks (the map's own picture still shows its monsters)" : "Show the spawn marks"}
        onclick={() => (showSpawns = !showSpawns)}><i class="key mob"></i>Spawns</button
      >
    {/if}
    {#if heat && frame}
      <button
        class="heat-toggle"
        class:off={!showHeat}
        aria-pressed={showHeat}
        use:tip={"Where you stood, from your minimap over your saved sessions: light orange for a little time, red for a lot. Placed roughly, and it stays on this PC. Point at a zone for its rates, click to compare."}
        onclick={toggleHeat}><i class="key heat"></i>Where you trained</button
      >
    {/if}
    {#if playersHeat && frame}
      <button
        class="heat-toggle"
        class:off={!showPlayers}
        aria-pressed={showPlayers}
        use:tip={`Where ${playersHeat.sessions} players who share their sessions trained here, as shares of their time: light blue for a little, deep blue for a lot. Placed roughly.`}
        onclick={togglePlayers}><i class="key players"></i>Where players train</button
      >
    {/if}
    <span class="hint"
      >{!large
        ? "Click to enlarge · click a mark for its card"
        : zoom > 1
          ? "Drag to move · double-click to fit"
          : "Double-click to zoom · click a mark for its card"}</span
    >
  </p>
  {#if heat && frame && showHeat}
    <HeatCompare
      {heat}
      map={heatMap}
      {units}
      {picked}
      whole={wholePicked}
      onkept={(keys) => (picked = keys)}
      onpick={pick}
      onwhole={() => (wholePicked = !wholePicked)}
      onclear={() => {
        picked = [];
        wholePicked = false;
      }}
    />
  {/if}
{:else if !done}
  <p class="note"><span class="spin"><LoaderCircle size={13} /></span> Getting the map picture…</p>
{:else}
  <p class="note">No picture of this map. Game pictures may be off in Settings → Data.</p>
{/if}

<style>
  .stage {
    position: relative;
    margin: 0 auto;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    container-type: inline-size;
  }

  /* The picture is dimmed on the window's own dark, so the marks stand out on it. */
  .stage {
    background: var(--bg);
  }

  .stage:not(.large) {
    cursor: zoom-in;
  }

  .stage.zoomed {
    cursor: grab;
    touch-action: none;
  }

  .stage.dragging {
    cursor: grabbing;
  }

  .stage.dragging .mark {
    pointer-events: none;
  }

  .layer {
    position: absolute;
  }

  img {
    display: block;
    width: 100%;
    height: 100%;
    opacity: 0;
    filter: saturate(0.8) brightness(0.72);
    transition: opacity 0.2s ease;
    user-select: none;
    pointer-events: none;
  }

  img.ready {
    opacity: 1;
  }

  /* The corner buttons: enlarge, quiet until the pointer is on the picture; zoom, always there in
     the large view. */
  .zoom {
    position: absolute;
    top: 6px;
    right: 6px;
    z-index: 6;
    display: flex;
    align-items: center;
    gap: 1px;
    padding: var(--space-0-5);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--bg) 82%, transparent);
    opacity: 0;
    transition: opacity 0.14s ease;
    cursor: default;
  }

  .stage:hover .zoom,
  .stage.large .zoom,
  .zoom:focus-within {
    opacity: 1;
  }

  .zoom button {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .zoom button:hover:not(:disabled),
  .zoom button:focus-visible {
    background: var(--hover);
    color: var(--text);
    outline: none;
  }

  .zoom button:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .level {
    min-width: 28px;
    color: var(--muted);
    font-size: var(--text-xs);
    text-align: center;
  }

  /*
   * Each mark is a 24 px target centred on its point, the same size however wide the panel or
   * far in the zoom, with its shape drawn inside. A dark outline keeps every shape clear of the
   * picture under it.
   */
  .mark {
    position: absolute;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    cursor: pointer;
    transform: translate(-50%, -50%);
  }

  .mark.unknown {
    cursor: default;
  }

  .mark:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .shape {
    display: block;
    box-sizing: content-box;
    transition:
      transform 0.14s ease,
      opacity 0.14s ease,
      box-shadow 0.14s ease;
  }

  /* Spawns: red-orange dots. Pointing at a monster in the list lights its own and dims the rest. */
  .mob .shape {
    width: 12px;
    height: 12px;
    border: 2px solid var(--bg);
    border-radius: 50%;
    background: var(--marker-mob);
  }

  .mob.dim {
    z-index: 0;
  }

  .mob.dim .shape {
    opacity: 0.65;
    transform: scale(0.67);
  }

  .mob.lit {
    z-index: 3;
  }

  .mob.lit .shape,
  .mob:hover .shape {
    box-shadow: 0 0 0 6px color-mix(in srgb, var(--marker-mob) 35%, transparent);
  }

  /* A monster's own picture on its spawn point, outlined so it stands off the map behind it. */
  .mob :global(.mob-pic) {
    max-width: none;
    filter: drop-shadow(0 0 1px rgba(0, 0, 0, 0.9)) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6));
    transition:
      transform 0.14s ease,
      opacity 0.14s ease,
      filter 0.14s ease;
    pointer-events: none;
  }

  /* Standing on its spot: the picture's feet on the point, as the map picture draws its monsters. */
  .mark.mob.feet {
    width: auto;
    height: auto;
    border-radius: 0;
    transform: translate(-50%, -100%);
  }

  .mob.feet :global(.mob-pic) {
    display: block;
    object-position: 50% 100%;
    transform-origin: 50% 100%;
  }

  .mob.dim :global(.mob-pic) {
    opacity: 0.45;
    transform: scale(0.8);
  }

  .mob.lit :global(.mob-pic),
  .mob:hover :global(.mob-pic) {
    transform: scale(1.25);
    filter: drop-shadow(0 0 1px rgba(0, 0, 0, 0.9)) drop-shadow(0 0 6px var(--marker-mob));
  }

  /* NPCs: green rounded squares, ringed white then dark: green alone gets lost in grass and
     leaves. Fixed colours, as the picture under them is the same in every look. */
  .npc {
    z-index: 2;
  }

  .npc .shape {
    width: 12px;
    height: 12px;
    border: 2px solid #fff;
    border-radius: 4px;
    background: var(--marker-npc);
    box-shadow:
      0 0 0 2px #10130f,
      0 0 7px 3px rgba(0, 0, 0, 0.55);
  }

  .npc:hover .shape {
    transform: scale(1.15);
  }

  /* NPCs a quest under way leads to: bigger, ringed gold, with a small gold badge (a check once it
     can be handed in). Above portals, as these are where the player is headed. */
  .npc.quest {
    z-index: 4;
  }

  .npc.quest .shape {
    width: 15px;
    height: 15px;
    box-shadow:
      0 0 0 2px #10130f,
      0 0 0 4.5px var(--accent-strong),
      0 0 12px 5px color-mix(in srgb, var(--accent) 55%, transparent);
  }

  .npc.quest.ready .shape {
    animation: quest-npc 2.4s ease-in-out infinite;
  }

  @keyframes quest-npc {
    0%,
    100% {
      box-shadow:
        0 0 0 2px #10130f,
        0 0 0 4.5px var(--accent-strong),
        0 0 12px 5px color-mix(in srgb, var(--accent) 55%, transparent);
    }
    50% {
      box-shadow:
        0 0 0 2px #10130f,
        0 0 0 4.5px var(--accent-strong),
        0 0 20px 9px color-mix(in srgb, var(--accent) 40%, transparent);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .npc.quest.ready .shape {
      animation: none;
    }
  }

  .npc .badge {
    position: absolute;
    left: 50%;
    bottom: calc(50% + 11px);
    display: grid;
    place-items: center;
    width: 17px;
    height: 17px;
    border: 1.5px solid #10130f;
    border-radius: 50%;
    background: var(--accent-strong);
    color: #10130f;
    transform: translateX(-50%);
    pointer-events: none;
  }

  .tip-quests {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: var(--space-1);
    color: var(--accent-strong);
    font-size: var(--text-xs);
  }

  /* NPCs with a quest the Quest window says the player can take: a white ring and a "!" badge,
     quieter than the gold of quests under way. */
  .npc.offer {
    z-index: 4;
  }

  .npc.offer .shape {
    width: 14px;
    height: 14px;
    box-shadow:
      0 0 0 2px #10130f,
      0 0 0 4px #f4f6f8,
      0 0 9px 3px rgba(255, 255, 255, 0.3);
  }

  .npc.offer .badge {
    background: #f4f6f8;
    font-size: 11px;
    font-weight: 800;
    line-height: 1;
  }

  .tip-offers {
    color: var(--text);
  }

  .tip-quests .ready {
    font-weight: 600;
  }

  /* Portals out: a blue ring with a blue dot inside, on a dark disc; hidden ones have a dashed ring. */
  .portal {
    z-index: 3;
  }

  .portal .shape {
    position: relative;
    width: 14px;
    height: 14px;
    border: 3px solid var(--marker-portal);
    border-radius: 50%;
    background: radial-gradient(circle, var(--marker-portal) 0 4px, var(--bg) 4.5px);
    box-shadow: 0 0 0 2px var(--bg);
  }

  .portal.hidden .shape {
    border-style: dashed;
  }

  .portal:hover .shape {
    transform: scale(1.15);
  }

  /* A portal pointed at in the Portals section. */
  .portal.lit {
    z-index: 5;
  }

  .portal.lit .shape {
    transform: scale(1.25);
    box-shadow:
      0 0 0 2px var(--bg),
      0 0 0 7px color-mix(in srgb, var(--marker-portal) 40%, transparent);
  }

  /* The trip's next portal: a bigger amber ring that breathes, with no words over the picture. */
  .portal.next {
    z-index: 4;
  }

  .portal.next .shape {
    border-color: var(--accent-strong);
    background: radial-gradient(circle, var(--accent-strong) 0 4px, var(--bg) 4.5px);
    transform: scale(1.3);
    animation: next-portal 2.4s ease-in-out infinite;
  }

  @keyframes next-portal {
    0%,
    100% {
      box-shadow:
        0 0 0 2px var(--bg),
        0 0 0 4px color-mix(in srgb, var(--accent) 65%, transparent),
        0 0 14px 4px color-mix(in srgb, var(--accent) 70%, transparent);
    }
    50% {
      box-shadow:
        0 0 0 2px var(--bg),
        0 0 0 9px color-mix(in srgb, var(--accent) 25%, transparent),
        0 0 18px 8px color-mix(in srgb, var(--accent) 45%, transparent);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .portal.next .shape {
      animation: none;
      box-shadow:
        0 0 0 2px var(--bg),
        0 0 0 6px color-mix(in srgb, var(--accent) 50%, transparent),
        0 0 14px 6px color-mix(in srgb, var(--accent) 60%, transparent);
    }
  }

  /* Teleports within the map: smaller than a portal out, with a light dashed ring on a dark disc
     and a dark outline, so they read on bright and busy pictures alike. Fixed colours, as the
     picture under them is the same in every look. */
  .portal.teleport {
    z-index: 1;
  }

  .portal.teleport .shape {
    width: 11px;
    height: 11px;
    border-width: 3px;
    border-style: dashed;
    border-color: color-mix(in srgb, var(--marker-portal) 45%, #fff);
    background: rgba(16, 19, 15, 0.8);
    box-shadow:
      0 0 0 1.5px #10130f,
      0 0 6px 2px rgba(0, 0, 0, 0.5);
  }

  .portal.teleport:hover .shape {
    border-style: solid;
  }

  .portal.teleport.paired {
    z-index: 4;
  }

  .portal.teleport.paired .shape {
    opacity: 1;
    border-style: solid;
    box-shadow: 0 0 0 5px color-mix(in srgb, var(--marker-portal) 35%, transparent);
    transform: scale(1.3);
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    margin: var(--space-1-5) 0 0;
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .legend span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }

  .hint {
    margin-left: auto;
  }

  .heat-toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .heat-toggle:hover {
    color: var(--text);
  }

  .heat-toggle.off {
    text-decoration: line-through;
  }

  .key.heat {
    border-radius: 50%;
    background: radial-gradient(circle, #ff2418 30%, #ffb54d 75%);
  }
  .key.players {
    border-radius: 50%;
    background: radial-gradient(circle, #2f6bff 30%, #7fe0ff 75%);
  }

  .key {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }

  .key.mob {
    background: var(--marker-mob);
  }

  .key.npc {
    border: 1px solid #fff;
    border-radius: 3px;
    box-sizing: border-box;
    width: 9px;
    height: 9px;
    background: var(--marker-npc);
    box-shadow: 0 0 0 1px #10130f;
  }

  .key.portal {
    border: 2px solid var(--marker-portal);
    background: radial-gradient(circle, var(--marker-portal) 0 1.5px, transparent 2px);
  }

  .key.portal.hidden {
    border-style: dashed;
  }

  .key.teleport {
    width: 8px;
    height: 8px;
    border: 1.5px dashed color-mix(in srgb, var(--marker-portal) 55%, #fff);
    background: #10130f;
  }

  .key.npc.offer {
    box-shadow:
      0 0 0 1px #10130f,
      0 0 0 2.5px #f4f6f8;
  }

  .key.npc.quest {
    box-shadow:
      0 0 0 1px #10130f,
      0 0 0 2.5px var(--accent-strong);
  }

  .note {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    margin: 0;
    color: var(--faint);
    font-size: var(--text-md);
  }

  .spin {
    display: inline-grid;
    animation: spin 0.9s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
