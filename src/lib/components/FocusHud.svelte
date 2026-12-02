<script lang="ts">
  // The Focus look of the compact overlay: what is worth a glance mid-fight and nothing else.
  // EXP towards the level, the two rates, how long the session has run, the top Next up step and
  // the quest counters. Charcoal and amber like the desk's Now; text 14px or more, and nothing is
  // told by colour alone (arrows and words go with every colour). Passive: it reads, never sends.
  import { Check, CircleArrowUp, CircleCheck, Clock, Maximize2, Pause, Play, Swords } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { backend } from "$lib/api";
  import NextStep from "$lib/components/NextStep.svelte";
  import { formatClockIn, formatCompact, formatDuration, objectiveProgress } from "$lib/format";
  import { nextSteps, watchNextUp } from "$lib/nextup.svelte";
  import { isWeb } from "$lib/platform";
  import { live } from "$lib/readings.svelte";
  import { display, keyHint } from "$lib/settings.svelte";
  import { tip } from "$lib/tip.svelte";
  import { mesosCoverage } from "$lib/training";
  import Pic from "$lib/ui/Pic.svelte";

  /** Width in screen units at Normal size; the window grows with the text size. */
  const WIDTH = 400;
  /** More counters than this scroll instead of growing the window. */
  const MAX_HEIGHT = 440;

  let frame = $state<HTMLElement>();
  watchNextUp();

  const session = $derived(live.session);
  const reading = $derived(live.liveStatus.state === "reading" ? live.liveStatus : null);
  const percent = $derived(live.analysis?.hud?.exp?.percent ?? live.analysis?.hud?.expPercent ?? session?.percent ?? null);
  const level = $derived(session?.level ?? live.analysis?.hud?.level ?? null);
  const percentOnly = $derived(session?.percentOnly ?? false);
  const coverage = $derived(session ? mesosCoverage(session) : null);
  const paused = $derived(session?.held || session?.paused);
  const thin = $derived(coverage?.partial && coverage.thin);

  const expRate = $derived(
    !session ? "—" : percentOnly ? (session.percentPerHour != null ? `${session.percentPerHour.toFixed(1)}%` : "—") : formatCompact(session.expPerHour),
  );
  /** The last five minutes against the whole session, in percent. */
  const pace = $derived.by(() => {
    const recent = percentOnly ? session?.recentPercentPerHour : session?.recentExpPerHour;
    const whole = percentOnly ? session?.percentPerHour : session?.expPerHour;
    if (recent == null || !whole) return null;
    return Math.round((recent / whole - 1) * 100);
  });
  const levelAt = $derived(session?.secondsToLevel != null && !session.paused ? formatClockIn(session.secondsToLevel) : "");

  const step = $derived(nextSteps()[0] ?? null);
  const withCounters = $derived((live.analysis?.quest?.quests ?? []).filter((q) => q.objectives.length));
  const quest = $derived(withCounters[0] ?? null);
  const more = $derived(withCounters.length - 1);

  let asked = "";

  /** Sizes the window to the content, in screen units; only a change in what it needs asks again. */
  function fit() {
    if (!frame) return;
    const size = [WIDTH * display.scale, Math.min(MAX_HEIGHT, Math.ceil(frame.scrollHeight)) * display.scale];
    if (size.join() === asked) return;
    asked = size.join();
    backend.fitWindow(size[0], size[1]);
  }

  onMount(() => {
    if (!frame) return;
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    return () => observer.disconnect();
  });

  $effect(() => {
    void display.scale;
    fit();
  });
</script>

<div class="focus" bind:this={frame}>
  <header class="top" data-tauri-drag-region>
    <span class="lv" data-tauri-drag-region>{level != null ? `Lv ${level}` : "Lv –"}</span>
    <span class="clock" use:tip={"This session's playing time"} data-tauri-drag-region>
      <Clock size={14} aria-hidden="true" />
      <b class="num" data-tauri-drag-region>{session?.activeSeconds ? formatDuration(session.activeSeconds) : "—"}</b>
      {#if paused}<span class="flag">Paused</span>{:else if session?.measuring}<span class="flag">Measuring</span>{/if}
    </span>
    <span class="buttons">
      {#if reading}
        <button
          class="icon"
          use:tip={`${reading.held ? "Resume" : "Pause"} tracking${keyHint("PauseTracking")}`}
          aria-label={reading.held ? "Resume tracking" : "Pause tracking"}
          onclick={() => backend.setLiveHeld(!reading.held)}
        >
          {#if reading.held}<Play size={16} />{:else}<Pause size={16} />{/if}
        </button>
      {/if}
      {#if !isWeb}
        <button class="icon" use:tip={`Full overlay${keyHint("ToggleCompact")}`} aria-label="Full overlay" onclick={() => backend.setCompact(false)}>
          <Maximize2 size={16} />
        </button>
      {/if}
    </span>
  </header>

  <section class="exp" aria-label="EXP towards the next level" data-tauri-drag-region>
    <p class="big num" data-tauri-drag-region>{percent != null ? percent.toFixed(2) : "–"}<span class="pct">%</span></p>
    <div class="bar" role="meter" aria-label="EXP" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent ?? 0)}>
      <span style:width="{Math.max(0, Math.min(100, percent ?? 0))}%"></span>
    </div>
    {#if session?.secondsToLevel != null}
      <p class="sub" use:tip={levelAt ? `About ${levelAt}` : null} data-tauri-drag-region>
        Lv {level != null ? level + 1 : "up"} in <b class="num">{formatDuration(session.secondsToLevel)}</b>
      </p>
    {/if}
  </section>

  <section class="rates" aria-label="This session's rates">
    <div class="rate">
      <span class="label">EXP per hour</span>
      <b class="value num">{expRate}</b>
      {#if !paused && !session?.measuring && pace != null && pace !== 0}
        <span class="pace" use:tip={"The last 5 minutes against the whole session"}>{pace > 0 ? "▲ up" : "▼ down"} {Math.abs(pace)}%</span>
      {/if}
    </div>
    <div class="rate">
      <span class="label">Mesos per hour</span>
      <b class="value num" class:dim={thin}>{formatCompact(session?.mesosPerHour)}</b>
      {#if thin}<span class="pace">Partly counted</span>{/if}
    </div>
  </section>

  {#if !session}<p class="wait">Starts with your first EXP.</p>{/if}

  <NextStep variant="hud" />

  {#if step}
    <section class="next" aria-label="Next up">
      <span class="icon-lg" aria-hidden="true">
        {#if step.kind === "handin"}<CircleCheck size={20} />{:else if step.kind === "ap"}<CircleArrowUp size={20} />{:else}<Swords size={20} />{/if}
      </span>
      <div class="text">
        <span class="kicker">Next up</span>
        <b class="title">{step.title}</b>
        {#if step.detail || step.map?.name || step.npc}
          <span class="where">{[step.npc, step.map?.name, step.detail].filter(Boolean).join(" · ")}</span>
        {/if}
      </div>
    </section>
  {/if}

  {#if quest}
    <section class="quest" aria-label="Current quest">
      <p class="quest-title" title={quest.title}>
        <span class="kicker">Quest</span>
        <span class="name">{quest.title}</span>
        {#if more > 0}<span class="more">+{more} more</span>{/if}
      </p>
      <ul class="counters">
        {#each quest.objectives as objective, i (i)}
          {@const progress = objective.unread ? 0 : objectiveProgress(objective)}
          {@const done = progress >= 1}
          <li class:done>
            <span class="target">
              {#if done}<Check size={14} aria-hidden="true" />{/if}
              <Pic kind="item" name={objective.target} size={18} /><Pic kind="mob" name={objective.target} size={18} />
              <span class="tname">{objective.target}</span>
            </span>
            <span class="count num">{objective.unread ? "–" : objective.current}/{objective.required}{#if done}<span> Done</span>{/if}</span>
            <span class="track"><span class="fill" style:width="{progress * 100}%"></span></span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  /* The desk Now's charcoal and amber, held here so the card reads the same under any theme. */
  .focus {
    --f-bg: #0c1016;
    --f-surface: #161c25;
    --f-surface-2: #1d2430;
    --f-track: #3b455b;
    --f-text: #f4f5f9;
    --f-muted: #c1c9d8;
    --f-faint: #a6b2c7;
    --f-amber: #ffbb50;
    --f-amber-text: #ffca72;
    --f-good: #8fe3a3;
    --f-warn: #ffb067;
    max-height: calc(100vh / var(--page-zoom, 1));
    overflow-y: auto;
    background: var(--f-bg);
    color: var(--f-text);
    font-family: "Atkinson Hyperlegible Next", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
    font-size: 14px;
    line-height: 1.35;
    user-select: none;
  }

  .focus b {
    font-weight: 700;
  }

  .num {
    font-variant-numeric: tabular-nums;
  }

  .top {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 8px 0 14px;
    cursor: grab;
  }

  .lv {
    padding: 2px 10px;
    border-radius: 999px;
    background: var(--f-amber);
    color: #1c1200;
    font-size: 14px;
    font-weight: 700;
  }

  .clock {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--f-muted);
  }

  .clock b {
    color: var(--f-text);
  }

  .flag {
    margin-left: 4px;
    color: var(--f-warn);
    font-weight: 700;
  }

  .buttons {
    display: inline-flex;
    margin-left: auto;
  }

  .icon {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--f-muted);
    cursor: pointer;
  }

  .icon:hover {
    background: var(--f-surface-2);
    color: var(--f-text);
  }

  .exp {
    padding: 4px 14px 10px;
    cursor: grab;
  }

  .big {
    margin: 0;
    color: var(--f-amber-text);
    font-size: 40px;
    font-weight: 700;
    line-height: 1.1;
  }

  .pct {
    margin-left: 2px;
    font-size: 22px;
  }

  .bar {
    height: 10px;
    margin-top: 4px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--f-track);
  }

  .bar span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--f-amber);
  }

  .sub {
    margin: 6px 0 0;
    color: var(--f-muted);
  }

  .sub b {
    color: var(--f-text);
  }

  .rates {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    padding: 0 10px 10px;
  }

  .rate {
    display: grid;
    gap: 1px;
    padding: 8px 12px;
    border-radius: 12px;
    background: var(--f-surface);
  }

  .rate .label {
    color: var(--f-faint);
    font-size: 14px;
  }

  .value {
    font-size: 24px;
    line-height: 1.15;
  }

  .value.dim {
    color: var(--f-muted);
  }

  .pace {
    color: var(--f-muted);
    font-weight: 700;
  }

  .wait {
    margin: 0 14px 10px;
    color: var(--f-muted);
  }

  .next {
    display: flex;
    gap: 10px;
    margin: 0 10px 10px;
    padding: 10px 12px;
    border-left: 4px solid var(--f-amber);
    border-radius: 12px;
    background: var(--f-surface);
  }

  .icon-lg {
    flex: none;
    margin-top: 2px;
    color: var(--f-amber-text);
  }

  .text {
    display: grid;
    min-width: 0;
  }

  .kicker {
    color: var(--f-amber-text);
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .title {
    font-size: 16px;
  }

  .where {
    color: var(--f-muted);
  }

  .quest {
    padding: 0 14px 12px;
  }

  .quest-title {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    margin: 0 0 6px;
  }

  .quest-title .name {
    min-width: 0;
    overflow: hidden;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .more {
    flex: none;
    margin-left: auto;
    color: var(--f-faint);
  }

  .counters {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .counters li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 3px 10px;
  }

  .target {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }

  .tname {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count {
    color: var(--f-muted);
    font-weight: 700;
  }

  .track {
    grid-column: 1 / -1;
    height: 6px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--f-track);
  }

  .fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--f-amber);
  }

  .done .target,
  .done .count {
    color: var(--f-good);
  }

  .done .fill {
    background: var(--f-good);
  }
</style>
