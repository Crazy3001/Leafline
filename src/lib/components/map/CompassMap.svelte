<script lang="ts">
  // The compass's map: the map you're on, its picture in a box of fixed size, with every portal
  // out marked where it stands. The portal the trip takes next is a green ring with its name (in
  // the compact box the glowing ring alone, with no words over the small picture);
  // with no trip, the left-most and right-most ways out carry short names and the rest (doors,
  // buildings) are small dots named on hover. The whole map always shows, so every portal is in
  // view: a wide map fills the box, a tall one stands in its middle. A very tall map (Ellinia's
  // trees) makes the box taller, up to a limit, and its names go out beside it, each with a line
  // to its mark. Without the picture (game pictures off, or not downloaded yet) the marks stand
  // on a plain box in the same places; without the picture's marks, each portal sits in the third
  // of the map the data names, and the box says so. The way back to the map you were on before
  // carries a white ring and its name, as where you came in: the minimap's own dot isn't read, so
  // it is the nearest Leafline can say to where you stand.
  import { LogIn, Maximize2 } from "@lucide/svelte";

  import { openBigMap } from "$lib/bigmap.svelte";
  import { pictureUrl } from "$lib/pictures";
  import { display } from "$lib/settings.svelte";
  import { tip } from "$lib/tip.svelte";
  import type { MapExit, MapPicture, MapRef } from "$lib/types";

  let {
    map,
    picture,
    exits,
    next = null,
    came = null,
    compact = false,
    height = 96,
    tallest = 200,
    onportal,
  }: {
    map: MapRef;
    /** The picture's size and marks; null when the data has none. */
    picture: MapPicture | null;
    /** The map's ways out, for names, doors and hidden portals. */
    exits: MapExit[];
    /** The portal the trip takes next from this map. */
    next?: { portal: string | null; to: number } | null;
    /** The map the player was on before this one: the portals back to it are where they came in. */
    came?: number | null;
    compact?: boolean;
    /** The box's height in pixels; its width is the space it's given. */
    height?: number;
    /** How tall the box may grow for a tall map, so it isn't a sliver. */
    tallest?: number;
    /** A portal clicked, with its mark, so its map's card can open beside it. */
    onportal: (to: number, from: Element) => void;
  } = $props();

  type Mark = { x: number; y: number; to: number; name: string; portal: string | null; exit: MapExit | null };

  const exitTo = (to: number, portal: string | null) =>
    exits.find((e) => portal != null && e.portals.includes(portal)) ?? exits.find((e) => e.to.id === to) ?? null;

  const across = { left: 0.15, centre: 0.5, right: 0.85 };
  const down = { high: 0.2, middle: 0.5, low: 0.8 };
  /** From the picture's marks when it has them; otherwise roughly, from the data's thirds. */
  const placed = $derived(Boolean(picture?.points.some((p) => p.kind === "portal" && !p.teleport)));
  const marks = $derived.by<Mark[]>(() => {
    if (placed)
      return picture!.points
        .filter((p) => p.kind === "portal" && !p.teleport && p.id !== map.id)
        .map((p) => ({ x: p.x, y: p.y, to: p.id, name: p.name, portal: p.portal, exit: exitTo(p.id, p.portal) }));
    return exits.map((e) => ({
      x: across[e.side ?? (e.direction === "west" ? "left" : e.direction === "east" ? "right" : "centre")],
      y: down[e.height ?? "middle"],
      to: e.to.id,
      name: e.to.name,
      portal: e.portals[0] ?? null,
      exit: e,
    }));
  });

  /** The marks for the next portal: by its own name, or else any to the next map. */
  const nextMarks = $derived.by(() => {
    if (!next) return new Set<Mark>();
    const named = next.portal ? marks.filter((m) => m.portal === next.portal) : [];
    return new Set(named.length ? named : marks.filter((m) => m.to === next.to));
  });

  /** Where you came in: the portals back to the map before, unless one is the way on. */
  const cameMarks = $derived(new Set(came == null ? [] : marks.filter((m) => m.to === came && !nextMarks.has(m))));

  /** A way across rather than a door: the map's side portals, and anything the data doesn't call in or out. */
  const door = (m: Mark) => m.exit?.direction === "in" || m.exit?.direction === "out";
  /** With no trip, the furthest left and right ways across carry names. */
  const named = $derived.by(() => {
    if (next) return new Set(compact ? cameMarks : [...nextMarks, ...cameMarks]);
    const across = marks.filter((m) => !door(m) && !m.exit?.hidden);
    if (!across.length) return new Set<Mark>(cameMarks);
    const byX = [...across].sort((a, b) => a.x - b.x);
    return new Set([byX[0], byX[byX.length - 1], ...cameMarks]);
  });

  let width = $state(0);
  let failed = $state(false);
  let loaded = $state(false);
  const mapId = $derived(map.id);
  $effect(() => {
    void mapId;
    failed = false;
    loaded = false;
  });
  const src = $derived(picture && display.showPictures && !failed ? pictureUrl("mapview", mapId) : null);

  /** The compact box's width when the data has no picture to size it by. */
  const UNPLACED = 280;

  /** Room kept round the map, so marks and names at its edges stay in the box. */
  const EDGE = 10;
  /** Narrower than this, the box grows taller for the map. */
  const NARROWEST = 150;
  /** With this much room beside the map, its names go there. */
  const CALLOUT_ROOM = 96;

  const aspect = $derived(placed ? picture!.height / picture!.width : 0);
  /** The box's height: as given, or taller for a map that would otherwise be a sliver. */
  const boxHeight = $derived(
    placed && (height - 2 * EDGE) / aspect < NARROWEST ? Math.min(tallest, Math.round(NARROWEST * aspect + 2 * EDGE)) : height,
  );

  /** The whole map, as big as the box allows, in its middle. Without the picture's size, a wide box. */
  const frame = $derived.by(() => {
    if (!width) return null;
    const pw = placed ? picture!.width : width;
    const ph = placed ? picture!.height : boxHeight;
    const scale = Math.min((width - 2 * EDGE) / pw, (boxHeight - 2 * EDGE) / ph);
    const w = pw * scale;
    const h = ph * scale;
    return { w, h, left: (width - w) / 2, top: (boxHeight - h) / 2 };
  });

  /** Names out beside a narrow map, on its left or right as their portal is, kept apart and in the box. */
  const callouts = $derived.by(() => {
    if (!frame || (width - frame.w) / 2 < CALLOUT_ROOM) return null;
    const f = frame;
    const place = (side: "left" | "right") => {
      const list = [...named]
        .filter((m) => (side === "left" ? m.x < 0.5 : m.x >= 0.5))
        .map((m) => ({ m, dx: f.left + m.x * f.w, dy: f.top + m.y * f.h }))
        .sort((a, b) => a.dy - b.dy);
      let floor = EDGE;
      return list.map((c) => {
        const y = Math.min(Math.max(c.dy, floor), boxHeight - EDGE);
        floor = y + 20;
        return { ...c, y, side };
      });
    };
    return [...place("left"), ...place("right")];
  });

  const enlargeable = $derived(Boolean(src) && loaded);
  const enlarge = () => openBigMap(map.id, next);
  /** A click on the box itself, not on a portal or a button, opens the map large. */
  function click(e: MouseEvent) {
    if (enlargeable && !(e.target as Element).closest("button")) enlarge();
  }

  function title(m: Mark) {
    const what = m.exit?.hidden ? "Hidden portal" : door(m) ? "Door" : "Portal";
    const lead = nextMarks.has(m) ? "Next · " : cameMarks.has(m) ? "You came in here · " : "";
    return `${lead}${what} to ${m.name}`;
  }
</script>

<!-- The corner button does the same for the keyboard. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="box" class:rough={!placed} class:routing={compact && nextMarks.size > 0} class:enlargeable onclick={click}
  style:width={compact ? `${placed ? Math.round((boxHeight - 2 * EDGE) / aspect + 2 * EDGE) : UNPLACED}px` : null} style:height="{boxHeight}px" bind:clientWidth={width}>
  {#if frame}
    <div class="layer" style:width="{frame.w}px" style:height="{frame.h}px" style:left="{frame.left}px" style:top="{frame.top}px">
      <!-- The frame hugs the map; the box's room around it stays the card's. -->
      <span class="frame"></span>
      {#if src}
        <img {src} alt="" class:ready={loaded} draggable="false" onload={() => (loaded = true)} onerror={() => (failed = true)} />
      {/if}
      {#each marks as m, i (i)}
        {@const lit = nextMarks.has(m)}
        {@const label = named.has(m)}
        {@const entered = cameMarks.has(m)}
        <button
          class="mark"
          class:lit
          class:came={entered}
          class:door={door(m)}
          class:hidden={m.exit?.hidden}
          class:right={m.x > 0.6}
          style:left="{m.x * 100}%"
          style:top="{m.y * 100}%"
          aria-label={title(m)}
          use:tip={label && !callouts && !lit ? null : title(m)}
          onclick={(e) => onportal(m.to, e.currentTarget)}
        >
          <span class="dot"></span>
          {#if label && !callouts}<span class="name">{#if entered}<LogIn size={10} />{/if}{m.name}</span>{/if}
        </button>
      {/each}
    </div>
  {/if}
  {#if callouts && frame}
    <svg class="lines" aria-hidden="true">
      {#each callouts as c, i (i)}
        <line
          class:lit={nextMarks.has(c.m)}
          class:came={cameMarks.has(c.m)}
          x1={c.side === "left" ? frame.left - 6 : frame.left + frame.w + 6}
          y1={c.y}
          x2={c.dx}
          y2={c.dy}
        />
      {/each}
    </svg>
    {#each callouts as c, i (i)}
      <button
        class="callout {c.side}"
        class:lit={nextMarks.has(c.m)}
        class:came={cameMarks.has(c.m)}
        style:top="{c.y}px"
        style:left={c.side === "right" ? `${frame.left + frame.w + 6}px` : null}
        style:right={c.side === "left" ? `${width - frame.left + 6}px` : null}
        style:max-width="{(width - frame.w) / 2 - 10}px"
        aria-label={title(c.m)}
        onclick={(e) => onportal(c.m.to, e.currentTarget)}
        ><span class="name">{#if cameMarks.has(c.m)}<LogIn size={10} />{/if}{c.m.name}</span></button
      >
    {/each}
  {/if}
  {#if enlargeable}
    <button class="enlarge" use:tip={"Enlarge the map"} aria-label="Enlarge the map" onclick={enlarge}><Maximize2 size={11} /></button>
  {/if}
  {#if !placed && marks.length}
    <span class="rough-note" use:tip={"The data has no picture of this map: each portal stands in the third of it the data names"}>rough</span>
  {/if}
</div>

<style>
  .box {
    position: relative;
    max-width: 100%;
    overflow: hidden;
  }

  .layer {
    position: absolute;
  }

  .box.enlargeable {
    cursor: zoom-in;
  }

  /* In the top corner, out of the way until the pointer is on the map. */
  .enlarge {
    position: absolute;
    top: 3px;
    right: 3px;
    z-index: 2;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--bg) 85%, transparent);
    color: var(--muted);
    cursor: pointer;
    opacity: 0;
    transition: opacity 0.14s ease;
  }

  .box:hover .enlarge,
  .enlarge:focus-visible {
    opacity: 1;
  }

  .enlarge:hover {
    color: var(--text);
  }

  .frame {
    position: absolute;
    inset: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--bg) 70%, var(--surface));
  }

  img {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    border-radius: var(--radius-sm);
    opacity: 0;
    filter: saturate(0.75) brightness(0.62);
    transition: opacity 0.2s ease;
    user-select: none;
  }

  img.ready {
    opacity: 1;
  }

  .mark {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    transform: translate(-6px, -50%);
  }

  /* A mark on the right half puts its name on its left, so it stays in the box. */
  .mark.right {
    flex-direction: row-reverse;
    transform: translate(calc(-100% + 6px), -50%);
  }

  .mark:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .dot {
    flex: none;
    width: 12px;
    height: 12px;
    border: 2px solid var(--marker-portal);
    border-radius: 50%;
    background: var(--bg);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--bg) 70%, transparent);
  }

  .door .dot {
    width: 9px;
    height: 9px;
    margin: 0 1.5px;
    border-width: 1.5px;
    border-color: color-mix(in srgb, var(--marker-portal) 65%, transparent);
  }

  .hidden .dot {
    border-style: dashed;
    opacity: 0.6;
  }

  .routing .mark:not(.lit, .came, :hover, :focus-visible) .dot {
    opacity: 0.45;
  }

  .mark:hover .dot {
    background: var(--marker-portal);
  }

  .name {
    max-width: 150px;
    overflow: hidden;
    padding: 1px 5px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--bg) 82%, transparent);
    color: var(--text);
    font-size: var(--text-xs);
    line-height: 1.3;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  /* The next portal: a Leafline green ring that breathes, with its name on it. */
  .lit {
    z-index: 1;
  }

  .lit .dot {
    width: 14px;
    height: 14px;
    border: 3px solid var(--accent-strong);
    background: radial-gradient(circle, var(--accent-strong) 0 2.5px, var(--bg) 3px);
    animation: breathe 2.4s ease-in-out infinite;
  }

  .lit .name {
    background: var(--accent-strong);
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
  }

  .routing .lit .dot {
    width: 16px;
    height: 16px;
  }

  @keyframes breathe {
    0%,
    100% {
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 40%, transparent);
    }
    50% {
      box-shadow: 0 0 0 6px color-mix(in srgb, var(--accent) 12%, transparent);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .lit .dot {
      animation: none;
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 35%, transparent);
    }
  }

  /* Where you came in: a white ring round the portal and its name, quieter than the way on. */
  .came {
    z-index: 1;
  }

  .came .dot {
    box-shadow:
      0 0 0 2px var(--bg),
      0 0 0 4px var(--text);
  }

  .came .name {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 55%, transparent);
  }

  .came .name :global(svg) {
    flex: none;
  }

  /* Names beside a narrow map, joined to their marks by a thin line. */
  .lines {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .lines line {
    stroke: var(--border-strong);
    stroke-width: 1;
  }

  .lines line.came {
    stroke: color-mix(in srgb, var(--text) 60%, transparent);
  }

  .lines line.lit {
    stroke: var(--accent-strong);
    stroke-width: 1.5;
  }

  .callout {
    position: absolute;
    display: flex;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    transform: translateY(-50%);
  }

  .callout .name {
    max-width: 100%;
  }

  .callout.lit .name {
    background: var(--accent-strong);
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
  }

  .callout:hover .name {
    color: var(--map);
  }

  .callout:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .rough-note {
    position: absolute;
    right: 6px;
    bottom: 4px;
    color: var(--faint);
    font-size: var(--text-2xs, 10px);
  }
</style>
