<script lang="ts">
  import { websiteDesk } from "$lib/website/desk.svelte";
  // The desk view's player bar, over every view: who you are and whether Leafline is reading (on
  // the website, the Share button on the top row says that), how far through the level and when
  // the next one comes, the two rates and the session's clock. These numbers live here and nowhere
  // else on the desk, Now included, so the views under it don't repeat them.
  import { tip } from "$lib/tip.svelte";

  import Ref from "$lib/components/Ref.svelte";
  import SessionControls from "$lib/components/SessionControls.svelte";
  import { formatClockIn, formatCompact, formatDuration, formatNumber, partyLabel, sessionCoverage } from "$lib/format";
  import { ago, shownCharacter, watchProfile } from "$lib/profile.svelte";
  import meadow from "$lib/website/player-header-meadow.webp";
  import PlayerSwitch from "./PlayerSwitch.svelte";
  import { can } from "$lib/platform";
  import { display } from "$lib/settings.svelte";
  import { live, readingStopped } from "$lib/readings.svelte";
  import { place, regionHue, watchRegion } from "$lib/region.svelte";
  import { mesosCoverage } from "$lib/training";
  import LevelRing from "$lib/ui/LevelRing.svelte";
  import LookPicture from "$lib/ui/LookPicture.svelte";
  import { characters } from "$lib/characters.svelte";
  import { LOOK_TIP, lookOf, watchLooks } from "$lib/looks.svelte";
  import Sparkline from "$lib/ui/Sparkline.svelte";

  let { slim = false }: { /** A shorter bar, for a page whose results need the height. */ slim?: boolean } = $props();

  const webDesk = $derived(websiteDesk());

  watchRegion();
  const hue = $derived(regionHue(place.region));

  watchProfile();
  watchLooks();

  // Read now when this character is on screen; else what was read of them last, faded and dated.
  // The session and its rates are only ever the one on screen's.
  const who = $derived(shownCharacter());
  const session = $derived(who.onScreen ? live.session : null);
  const tracking = $derived(session != null && session.activeSeconds > 0);
  /** When the session started and how much of the time since was play. */
  const cover = $derived(sessionCoverage(session));
  const percentOnly = $derived(session?.percentOnly ?? false);
  const level = $derived(who.level.value);
  const percent = $derived(who.percent.value);
  const name = $derived(who.name);
  /** Their look from the game's Character Info window, kept from an earlier read. */
  const look = $derived(characters.all ? null : lookOf(name));
  const lookTip = $derived(
    look ? `${name}'s look, as of ${ago(look.readAt)}` : can.liveReading && display.live.characterLook !== false ? LOOK_TIP : null,
  );
  const job = $derived(who.job.value);
  const points = $derived(who.points);
  /** The map's own name, without its street, which the Map view gives; or the one they were last on. */
  const mapName = $derived(
    (who.onScreen ? (live.analysis?.map?.name ?? session?.map?.split(" : ").pop()) : null) ?? who.lastMap,
  );
  const party = $derived(partyLabel(session?.party));
  const reading = $derived(live.liveStatus.state === "reading");

  /** Reading has stopped: the session's figures stand, but nothing is counting down or changing. */
  const stopped = $derived(readingStopped());

  const status = $derived.by(() => {
    const s = live.liveStatus;
    if (s.state === "reading") return { tone: "good", text: "Reading", tip: `Reading ${s.window}` };
    if (s.state === "waiting") return { tone: "warn", text: "Waiting", tip: s.reason };
    if (s.state === "failed") return { tone: "bad", text: "Stopped", tip: `Live reading stopped: ${s.message}` };
    return {
      tone: "quiet",
      text: "Not reading",
      tip: can.liveReading ? "Not reading the game. Turn live reading on in the overlay" : "Not reading the game",
    };
  });

  const big = (value: number | null | undefined) =>
    value == null ? "—" : Math.abs(value) >= 1e5 ? formatCompact(value) : formatNumber(Math.round(value));

  const rate = $derived.by(() => {
    if (!tracking || !session) return "—";
    if (percentOnly) return session.percentPerHour != null ? `${session.percentPerHour.toFixed(1)}%` : "—";
    return big(session.expPerHour);
  });
  const recent = $derived(percentOnly ? session?.recentPercentPerHour : session?.recentExpPerHour);
  const whole = $derived(percentOnly ? session?.percentPerHour : session?.expPerHour);
  /** How the last five minutes compare with the session, in percent. */
  const pace = $derived(!stopped && recent != null && whole ? Math.round((recent / whole - 1) * 100) : null);
  const coverage = $derived(session ? mesosCoverage(session) : null);
  // Mesos picked up, from the Pickup Log, when the inventory's were never seen twice.
  const picked = $derived(session?.mesosPerHour == null && session?.loot?.watched ? (session.loot.mesosPerHour ?? null) : null);
  const toLevel = $derived(!stopped && tracking && session && !session.paused ? session.secondsToLevel : null);
  const clockAt = $derived(formatClockIn(toLevel));

  /** Nothing being read and no session to show: one line says how to start, not three empty figures. */
  const idle = $derived(!tracking && !reading);
  /** How old the level and map are, where they weren't read now. */
  const seenTip = $derived(who.seenAt != null ? `Last seen ${ago(who.seenAt)}` : null);

  /** A session's length as a clock: `24:10`, `1:02:45`. */
  function clock(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
  }
</script>

<section class="bar" class:slim class:washed={hue != null} style:--region-hue={hue} aria-label="Your character and this session">
  <div class="cell ident">
    {#if webDesk}
      <span class="portrait" use:tip={lookTip}>
        {#if look}<LookPicture {look} size={84} crop="fit" />
        {:else}<LevelRing {level} {percent} size={46}><span class="num lv-none">?</span></LevelRing>{/if}
      </span>
    {:else}
      {#snippet pictured(inner: number)}{#if look}<LookPicture {look} size={inner} crop="bust" />{/if}{/snippet}
      <span class="ring" class:stale={who.level.at != null} use:tip={lookTip}
        ><LevelRing {level} {percent} size={46} picture={look ? pictured : undefined}><span class="num lv-none">?</span></LevelRing></span
      >
    {/if}
    <div class="who">
      {#if webDesk}
        <PlayerSwitch />
      {:else}
        <div class="name-row">
          <b class="name">{name ?? "Your character"}</b>
          <!-- On the website, the Share button on the top row says this, so it isn't said twice. -->
          {#if !can.readWindow}<span class="status {status.tone}" use:tip={status.tip}><span class="dot" aria-hidden="true"></span>{status.text}</span>{/if}
        </div>
      {/if}
      <div class="sub" class:stale={who.seenAt != null} use:tip={seenTip}>
        {#if level != null}Lv {level}{job ? ` ${job}` : ""}{:else}Level not read yet{/if}
      </div>
      <!-- The map on a line of its own, whole: it wraps rather than being cut off. -->
      {#if mapName}
        <div class="where" class:stale={who.seenAt != null}>
          <Ref kind="map" name={mapName} />{#if who.onScreen && place.region}<span class="party">{` · ${place.region}`}</span>{/if}{#if party}<span class="party">{` · ${party}`}</span>{/if}
        </div>
      {/if}
    </div>
  </div>

  <div class="cell level">
    {#if webDesk}
      <div class="level-row" class:stale={who.percent.at != null}>
        <span class="label">EXP</span>
        <span class="num pct" class:dim={!reading}>{percent != null ? `${percent.toFixed(percent >= 100 ? 0 : 1)}%` : "—"}</span>
      </div>
      <div class="track" aria-hidden="true"><span class:dim={!reading} style:width="{Math.max(0, Math.min(100, percent ?? 0))}%"></span></div>
      {#if points != null}
        <span class="points num">{formatNumber(points)}{session?.expNeeded ? ` / ${formatNumber(session.expNeeded)}` : ""} EXP</span>
      {/if}
    {:else}
      <div class="level-row" class:stale={who.percent.at != null}>
        <span class="num pct" class:dim={!reading}>{percent != null ? `${percent.toFixed(percent >= 100 ? 0 : 1)}%` : "—"}</span>
        {#if points != null}
          <span class="points num">{formatNumber(points)}{session?.expNeeded ? ` / ${formatNumber(session.expNeeded)}` : ""}</span>
        {/if}
      </div>
      <div class="track" aria-hidden="true"><span class:dim={!reading} style:width="{Math.max(0, Math.min(100, percent ?? 0))}%"></span></div>
    {/if}
    {#if toLevel != null && level != null}
      <span class="when" use:tip={clockAt ? `About ${clockAt} at this pace` : null}>
        Lv {level + 1} in <b>{formatDuration(toLevel)}</b>{#if clockAt}<span class="at">{" · "}about {clockAt}</span>{/if}
      </span>
    {/if}
  </div>

  {#if idle}
  <div class="cell start">
    <b>{can.readWindow ? "No session yet" : "Turn on live reading to start tracking"}</b>
    <span class="sub">EXP an hour, mesos an hour and the session clock show here.</span>
  </div>
  {:else}
  <div class="cell">
    <span class="label">{percentOnly ? "Level / hr" : "EXP / hr"}{session?.measuring ? " · first estimate" : ""}</span>
    <div class="rate-row">
      <span class="num fig exp" class:early={session?.measuring} class:stale={stopped}>{rate}</span>
      {#if tracking && session?.trend.length}
        <span class="spark"><Sparkline values={session.trend} color="var(--exp-text)" height={28} label="EXP an hour over the last minutes" /></span>
      {/if}
    </div>
    <span class="sub" class:up={pace != null && pace > 0} class:down={pace != null && pace < 0}>
      {#if !tracking}
        Starts with your first EXP
      {:else if pace == null || pace === 0}
        {pace === 0 ? "Steady over the last 5 min" : "Whole session"}
      {:else}
        {pace > 0 ? "▲" : "▼"} {Math.abs(pace)}% in the last 5 min
      {/if}
    </span>
  </div>

  <div class="cell">
    <span class="label">Mesos / hr</span>
    <span class="num fig mesos" class:thin={picked == null && coverage?.thin} class:stale={stopped}>{tracking ? big(session?.mesosPerHour ?? picked) : "—"}</span>
    <span class="sub">
      {#if tracking && picked != null}Picked up{:else if tracking && coverage?.partial}Counted {coverage.label}{:else if tracking && session?.mesosGained}{session.mesosGained > 0 ? "+" : ""}{formatNumber(session.mesosGained)} so far{:else}&nbsp;{/if}
    </span>
  </div>

  <div class="cell">
    <span class="label">Session{stopped && tracking ? " · stopped" : session?.held ? " · paused" : session?.paused && tracking ? " · idle" : ""}</span>
    <span class="num fig" class:held={session?.held} class:stale={stopped && tracking}>{session && tracking ? clock(session.activeSeconds) : "0:00"}</span>
    {#if tracking && cover}<span class="sub" use:tip={cover.line}>Since {cover.started}</span>{/if}
    <SessionControls compact />
  </div>
  {/if}
  {#if webDesk}
    <span class="meadow"><img src={meadow} alt="" /></span>
  {/if}
</section>

<style>
  .stale {
    opacity: 0.6;
  }

  .start {
    grid-column: span 3;
  }

  .start b {
    font-weight: var(--weight-strong);
  }

  :global(:where(html:not([data-theme^="website-"]))) .ring {
    display: block;
    flex: none;
  }

  :global(:where(html[data-theme^="website-"])) .portrait {
    display: grid;
    place-items: end center;
    flex: none;
    width: 106px;
    padding-left: 22px;
    min-height: 84px;
  }

  :global(:where(html[data-theme^="website-"])) .portrait:has(:global(.ring)) {
    place-items: center;
  }

  .bar {
    position: relative;
    isolation: isolate;
    display: grid;
    grid-template-columns: minmax(0, 1.5fr) minmax(0, 1.4fr) minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr);
    align-items: center;
    padding: var(--space-3) var(--space-1);
    background: var(--surface);
  }

  :global(:where(html:not([data-theme^="website-"]))) .bar {
    border-bottom: 1px solid var(--border);
  }

  :global(:where(html[data-theme^="website-"])) .bar {
    z-index: 4;
    grid-template-columns: minmax(0, 2.1fr) minmax(0, 1.35fr) minmax(0, 1fr) minmax(0, .9fr) minmax(0, .9fr);
    min-height: 112px;
    margin: 0 var(--space-4);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
  }

  .bar::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    background: radial-gradient(70% 260% at 0% 0%, hsl(var(--region-hue) 62% 52% / var(--wash, 0.2)), transparent 72%);
    opacity: 0;
    transition: opacity 0.8s ease,
      --region-hue 1.2s ease;
    pointer-events: none;
  }

  :global(:where(html[data-theme^="website-"])) .bar::before {
    border-radius: inherit;
  }

  .bar.washed::before {
    opacity: 1;
  }

  :global([data-theme$="light"]) .bar::before {
    --wash: 0.16;
  }

  :global(:where(html[data-theme^="website-"])) .meadow {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: -1;
    /* Anchor the grass to the portrait's feet, even when the stats wrap onto another row. */
    grid-row: 1 / 2;
    inset-block: calc(-1 * var(--space-3));
    width: min(100%, 260px);
    overflow: hidden;
    border-radius: var(--radius-lg) 0 0 var(--radius-lg);
    pointer-events: none;
  }

  .meadow img {
    position: absolute;
    top: calc(50% - 55px);
    width: 260px;
    max-width: none;
    height: 124px;
  }

  /* The art thins out before the name's lines run over it, so they stay readable. A mask, not a
     panel of card colour: the region's wash shows through with no edge where the art ends. */
  .meadow img {
    mask-image: linear-gradient(to right, black 34%, rgb(0 0 0 / 0.18) 56%, transparent 94%);
  }

  .ident .sub,
  .ident .party {
    color: var(--text);
  }

  :global(html[data-theme="website-dark"]) .meadow img {
    filter: brightness(.82) saturate(.92);
  }

  .portrait :global(.look img) {
    transform: scaleX(-1);
  }

  .portrait :global(.look) {
    transform: translateX(12px);
  }

  .ident {
    --header-text: var(--text);
    --header-faint: var(--faint);
    --header-track: var(--track);
  }

  .cell {
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
    min-width: 0;
    padding: var(--space-0-5) var(--space-4);
    border-left: 1px solid var(--border);
  }

  .cell:first-child {
    border-left: 0;
  }

  .ident {
    flex-direction: row;
    align-items: center;
    gap: var(--space-3);
  }

  .who {
    min-width: 0;
  }

  :global(:where(html:not([data-theme^="website-"]))) .name-row {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }

  :global(:where(html:not([data-theme^="website-"]))) .name {
    min-width: 0;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sub {
    overflow: hidden;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  :global(:where(html:not([data-theme^="website-"]))) .sub {
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(:where(html[data-theme^="website-"])) .sub {
    overflow-wrap: anywhere;
  }

  .where {
    font-size: var(--text-xs);
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .party {
    color: var(--muted);
  }

  .label {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .num {
    font-family: var(--font-display);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
  }

  .lv-none {
    color: var(--faint);
    font-weight: var(--weight-strong);
  }

  :global(:where(html:not([data-theme^="website-"]))) .status {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    color: var(--faint);
    font-size: var(--text-xs);
  }

  :global(:where(html:not([data-theme^="website-"]))) .status.good {
    color: var(--good);
  }

  :global(:where(html:not([data-theme^="website-"]))) .status.warn {
    color: var(--warn);
  }

  :global(:where(html:not([data-theme^="website-"]))) .status.bad {
    color: var(--bad);
  }

  :global(:where(html:not([data-theme^="website-"]))) .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }

  :global(:where(html:not([data-theme^="website-"]))) .status.good .dot {
    animation: pulse 1.6s ease-in-out infinite;
  }

@keyframes pulse {
    50% {
      opacity: 0.35;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(:where(html:not([data-theme^="website-"]))) .status.good .dot {
      animation: none;
    }
  }

  .level-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    min-width: 0;
  }

  .pct {
    color: var(--exp-text);
    font-size: var(--text-hero);
    font-weight: var(--weight-strong);
    line-height: 1.1;
  }

  :global(:where(html[data-theme^="website-"])) .pct {
    color: var(--text);
    font-size: var(--text-md);
  }

  .pct.dim {
    color: var(--muted);
  }

  .points {
    overflow: hidden;
    color: var(--faint);
    font-size: var(--text-xs);
  }

  :global(:where(html:not([data-theme^="website-"]))) .points {
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(:where(html[data-theme^="website-"])) .points {
    overflow-wrap: anywhere;
  }

  .when {
    overflow: hidden;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  :global(:where(html:not([data-theme^="website-"]))) .when {
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(:where(html[data-theme^="website-"])) .when {
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    color: var(--text);
    overflow-wrap: anywhere;
  }

  .when b {
    color: var(--text);
    font-weight: var(--weight-strong);
  }

  .at {
    font-size: var(--text-xs);
    font-weight: var(--weight-body);
    color: var(--faint);
  }

  .track {
    height: 6px;
    margin-top: var(--space-1);
    border-radius: var(--radius-pill);
    background: var(--track);
    overflow: hidden;
  }

  :global(:where(html[data-theme^="website-"])) .track {
    height: 8px;
  }

  .track span {
    display: block;
    height: 100%;
    border-radius: var(--radius-pill);
    background: var(--exp);
    transition: width 0.6s var(--ease);
  }

  .track span.dim {
    background: var(--faint);
  }

  .rate-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
  }

  .fig {
    font-size: var(--text-hero);
    font-weight: var(--weight-strong);
    line-height: 1.1;
    white-space: nowrap;
  }

  :global(:where(html[data-theme^="website-"])) .fig {
    font-size: clamp(20px, 1.65vw, 28px);
  }

  .fig.early {
    opacity: 0.7;
  }

  .exp {
    color: var(--exp-text);
  }

  :global(:where(html[data-theme^="website-"])) .exp {
    color: var(--text);
  }

  .mesos {
    color: var(--mesos);
  }

  :global(:where(html[data-theme^="website-"])) .mesos {
    color: var(--text);
  }

  .mesos.thin {
    opacity: 0.55;
  }

  .held {
    color: var(--warn);
  }

  .spark {
    flex: 1;
    min-width: 48px;
    max-width: 130px;
  }

  .sub.up {
    color: var(--good);
  }

  .sub.down {
    color: var(--warn);
  }

  @container desk-main (max-width: 1100px) {
    :global(:where(html:not([data-theme^="website-"]))) .bar {
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: var(--space-3) 0;
    }

    :global(:where(html:not([data-theme^="website-"]))) .ident,
    :global(:where(html:not([data-theme^="website-"]))) .level {
      grid-column: span 3;
    }

    :global(:where(html:not([data-theme^="website-"]))) .cell:not(.ident):not(.level) {
      grid-column: span 2;
    }

    :global(:where(html:not([data-theme^="website-"]))) .cell:nth-child(3) {
      border-left: 0;
    }
  }

  @container desk-main (max-width: 620px) {
    :global(:where(html:not([data-theme^="website-"]))) .ident,
    :global(:where(html:not([data-theme^="website-"]))) .level,
    :global(:where(html:not([data-theme^="website-"]))) .cell:not(.ident):not(.level) {
      grid-column: 1 / -1;
      border-left: 0;
    }
  }

  @container desk-main (max-width: 980px) {
    :global(:where(html[data-theme^="website-"])) .meadow {
      mask-image: linear-gradient(to bottom, black calc(100% - 16px), transparent);
    }

    :global(:where(html[data-theme^="website-"])) .bar {
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: var(--space-3) 0;
    }

    :global(:where(html[data-theme^="website-"])) .ident,
    :global(:where(html[data-theme^="website-"])) .level {
      grid-column: span 3;
    }

    :global(:where(html[data-theme^="website-"])) .cell:not(.ident):not(.level) {
      grid-column: span 2;
    }

    :global(:where(html[data-theme^="website-"])) .cell:nth-child(3) {
      border-left: 0;
    }
  }

  @container desk-main (max-width: 1100px) {
    :global(:where(html:not([data-theme^="website-"]))) .bar .cell.start {
      grid-column: 1 / -1;
      border-left: 0;
    }
  }

  @container desk-main (max-width: 980px) {
    :global(:where(html[data-theme^="website-"])) .bar .cell.start {
      grid-column: 1 / -1;
      border-left: 0;
    }
  }

  @container desk-main (max-width: 320px) {
    :global(:where(html[data-theme^="website-"])) .portrait {
      width: 72px;
      padding-left: 10px;
    }


    :global(:where(html[data-theme^="website-"])) .cell:not(.ident):not(.level) {
      grid-column: span 3;
    }

    :global(:where(html[data-theme^="website-"])) .cell:last-of-type:not(.ident):not(.level) {
      grid-column: 1 / -1;
      border: 0;
    }
  }

  @container desk-main (max-width: 560px) {
    :global(:where(html[data-theme^="website-"])) .ident {
      position: relative;
    }

    :global(:where(html[data-theme^="website-"])) .ident,
    :global(:where(html[data-theme^="website-"])) .level {
      grid-column: 1 / -1;
      border: 0;
    }

    :global(:where(html[data-theme^="website-"])) .cell {
      padding-inline: 9px;
    }

    :global(:where(html[data-theme^="website-"])) .bar {
      padding-block: 10px;
    }

    :global(:where(html[data-theme^="website-"])) .meadow {
      inset-block: -10px;
    }

    :global(:where(html[data-theme^="website-"])) .fig {
      font-size: 19px;
    }

    :global(:where(html[data-theme^="website-"])) .spark {
      display: none;
    }

    :global(:where(html[data-theme^="website-"])) .sub,
    :global(:where(html[data-theme^="website-"])) .when,
    :global(:where(html[data-theme^="website-"])) .points {
      white-space: normal;
    }
  }

  /* Look up: who and how far on one short strip, without the art, the map or the footnotes. */
  .bar.slim.slim {
    min-height: 0;
    padding-block: var(--space-1);
  }

  .slim.slim :is(.meadow, .portrait, .ring, .where, .spark, .points, .when, .cell:not(.ident) > .sub, .start .sub) {
    display: none;
  }

  .slim.slim .ident {
    padding-left: var(--space-3);
  }
</style>
