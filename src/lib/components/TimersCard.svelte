<script lang="ts">
  // Countdown timers the player starts themselves, for anything they want to keep time on. A
  // preset starts one in a click. A finished timer just reads "Done": no sound, popup or flashing
  // asks the player to act.
  import { clipped, tip } from "$lib/tip.svelte";
  import { Plus, RotateCcw, Timer, X } from "@lucide/svelte";
  import { onMount } from "svelte";

  import Card from "./Card.svelte";
  import { MAX_MINUTES, PRESETS, removeTimer, restartTimer, secondsLeft, startTimer, timers, usableMinutes } from "$lib/timers.svelte";

  let {
    explain = false,
  }: {
    /** On a tools page: the quick starts are always there, and it says what timers are for. */
    explain?: boolean;
  } = $props();

  let now = $state(Date.now());
  let adding = $state(false);
  let name = $state("");
  let minutes = $state<number | null>(null);
  let input = $state<HTMLInputElement>();
  const open = $derived(adding || explain);

  onMount(() => {
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(tick);
  });

  $effect(() => {
    if (adding) input?.focus();
  });

  function start(length: number | null) {
    if (!usableMinutes(length)) return;
    startTimer(length, name);
    now = Date.now();
    adding = false;
    name = "";
    minutes = null;
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    start(minutes);
  }

  function clock(seconds: number) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  }

  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") adding = false;
  }
</script>

{#if timers.list.length || open}
  <Card title="Timers">
    {#snippet aside()}
      {#if !open}
        <button class="icon-btn xs icon" use:tip={"Add a timer"} aria-label="Add a timer" onclick={() => (adding = true)}
          ><Plus size={13} /></button
        >
      {/if}
    {/snippet}

    {#if timers.list.length}
      <ul>
        {#each timers.list as timer (timer.id)}
          {@const remaining = secondsLeft(timer, now)}
          <li class:done={remaining === 0}>
            <div class="row">
              <span use:clipped class="name">{timer.name}</span>
              <span class="time tabular">{remaining === 0 ? "Done" : clock(remaining)}</span>
              <button class="icon-btn xs icon" use:tip={"Start again"} aria-label="Start {timer.name} again" onclick={() => restartTimer(timer.id)}
                ><RotateCcw size={11} /></button
              >
              <button class="icon-btn xs icon" use:tip={"Remove"} aria-label="Remove {timer.name}" onclick={() => removeTimer(timer.id)}
                ><X size={12} /></button
              >
            </div>
            <div class="track"><div class="fill" style:width="{(remaining / timer.seconds) * 100}%"></div></div>
          </li>
        {/each}
      </ul>
    {:else if explain}
      <p class="explain">Countdowns for a buff, a boss or a quest you can take again later. They count while Leafline is open.</p>
    {/if}

    {#if open}
      <form class="form" onsubmit={submit}>
        <input class="label" bind:this={input} bind:value={name} onkeydown={onKey} placeholder="Name (optional)" maxlength="30" />
        <div class="presets" role="group" aria-label="Start a timer">
          {#each PRESETS as preset (preset)}
            <button type="button" aria-label="Start {preset} minutes" onclick={() => start(preset)}>{preset}m</button>
          {/each}
          <input
            class="minutes tabular"
            type="number"
            min="0.1"
            max={MAX_MINUTES}
            step="any"
            placeholder="min"
            aria-label="Minutes"
            bind:value={minutes}
            onkeydown={onKey}
          />
        </div>
        <div class="actions">
          {#if !explain}<button type="button" class="link" onclick={() => (adding = false)}>Cancel</button>{/if}
          <button type="submit" class="go" disabled={!usableMinutes(minutes)}>Start</button>
        </div>
      </form>
    {/if}
  </Card>
{:else}
  <div class="add-row"><button class="btn ghost sm" onclick={() => (adding = true)}><Timer size={12} /> Start a timer</button></div>
{/if}

<style>
  ul {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    margin-bottom: var(--space-1);
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .time {
    font-weight: var(--weight-strong);
  }

  .done .time {
    color: var(--good);
    font-weight: var(--weight-body);
  }

  .done .name {
    color: var(--muted);
  }

  .track {
    height: 3px;
    border-radius: var(--radius-sm);
    background: var(--hover);
    overflow: hidden;
  }

  .fill {
    height: 100%;
    background: var(--muted);
    transition: width 1s linear;
  }

  .explain {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-sm);
  }

  .add-row {
    padding: var(--space-2) var(--space-3) var(--space-3);
    border-top: 1px solid var(--border);
  }

  .form {
    display: grid;
    gap: var(--space-1-5);
    margin-top: var(--space-2);
  }

  input {
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--bg);
    color: var(--text);
    font: inherit;
    font-size: var(--text-md);
  }

  input:focus {
    outline: none;
    border-color: var(--accent);
  }

  .presets {
    display: flex;
    gap: var(--space-1);
  }

  .presets button {
    padding: var(--space-0-5) var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    font-size: var(--text-md);
    cursor: pointer;
  }

  .minutes {
    width: 56px;
    margin-left: auto;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: var(--space-3);
  }

  .link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--muted);
    font-size: var(--text-md);
    cursor: pointer;
  }

  .go {
    padding: var(--space-1) var(--space-4);
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    cursor: pointer;
  }

  .icon:focus-visible,
  .presets button:focus-visible,
  .go:focus-visible,
  .link:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .go:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
