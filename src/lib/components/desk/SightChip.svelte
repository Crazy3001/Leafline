<script lang="ts">
  // "What Leafline sees", kept out of the way: a small chip in the top row that says how many of the
  // always-on readings are coming through, and opens the full per-reader list over the page. The
  // page underneath doesn't move, so nothing about the game sits behind a permanent panel.
  import { Eye } from "@lucide/svelte";

  import { live } from "$lib/readings.svelte";
  import { tip } from "$lib/tip.svelte";
  import { READERS, sight, verdict, watchSight } from "$lib/sight.svelte";
  import ReaderStatus from "../ReaderStatus.svelte";

  watchSight();

  /** With reading off, the Share button beside this already says so. */
  const on = $derived(["reading", "waiting", "failed"].includes(live.liveStatus.state));

  let open = $state(false);
  let root = $state<HTMLElement>();

  const required = READERS.filter((r) => !r.optional);
  const tones = $derived(required.map((r) => verdict(r).tone));
  const good = $derived(tones.filter((t) => t === "good").length);
  const tone = $derived(good === required.length ? "good" : tones.includes("bad") ? "bad" : good > 0 ? "warn" : "quiet");

  function outside(event: PointerEvent) {
    if (open && root && !root.contains(event.target as Node)) open = false;
  }

  function key(event: KeyboardEvent) {
    if (open && event.key === "Escape") {
      event.preventDefault();
      open = false;
    }
  }
</script>

<svelte:window onpointerdown={outside} onkeydown={key} />

{#if on}
<div class="sight" bind:this={root}>
  <button
    class="chip {tone}"
    aria-expanded={open}
    aria-label="What Leafline sees"
    use:tip={"What Leafline sees: each part of the game, when it was last read or why not"}
    onclick={() => (open = !open)}
  >
    <Eye size={13} /><span class="count">Seeing {good} of {required.length}</span>
  </button>
  {#if open}
    <div class="panel" role="dialog" aria-label="What Leafline sees">
      <h2>What Leafline sees</h2>
      <ReaderStatus />
    </div>
  {/if}
</div>
{/if}

<style>
  .sight {
    position: relative;
    flex: none;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-height: 28px;
    padding-inline: 8px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: transparent;
    color: var(--faint);
    font-size: var(--text-xs);
    cursor: pointer;
  }

  .chip:hover,
  .chip[aria-expanded="true"] {
    background: var(--hover, color-mix(in srgb, currentColor 10%, transparent));
  }

  .chip.good {
    color: var(--good);
  }

  .chip.warn {
    color: var(--warn);
  }

  .chip.bad {
    color: var(--bad);
  }

  .count {
    font-variant-numeric: tabular-nums;
  }

  .panel {
    position: absolute;
    z-index: 30;
    top: calc(100% + var(--space-2));
    left: 0;
    width: min(440px, 90vw);
    max-height: 70vh;
    overflow-y: auto;
    padding: var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface-raised, var(--surface));
    color: var(--text);
    box-shadow: 0 12px 32px rgb(0 0 0 / 0.35);
  }

  h2 {
    margin: 0 0 var(--space-2);
    font-size: var(--text-md);
  }
</style>
