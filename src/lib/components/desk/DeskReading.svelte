<script lang="ts">
  import { tip } from "$lib/tip.svelte";
  import { can } from "$lib/platform";
  import { live } from "$lib/readings.svelte";
  import ShareButton from "./ShareButton.svelte";
  const status = $derived.by(() => {
    const s = live.liveStatus;
    if (s.state === "reading") return { tone: "good", text: "Reading live", tip: `Reading ${s.window}` };
    if (s.state === "waiting") return { tone: "warn", text: "Waiting", tip: s.reason };
    if (s.state === "failed") return { tone: "bad", text: "Stopped", tip: `Live reading stopped: ${s.message}` };
    return {
      tone: "quiet",
      text: "Not reading",
      tip: can.liveReading ? "Not reading the game. Turn live reading on in the overlay" : "Not reading the game",
    };
  });

</script>

{#if can.readWindow}<div class="share"><ShareButton /></div>{:else}<span class="status {status.tone}" use:tip={status.tip}><span class="dot" aria-hidden="true"></span>{status.text}</span>{/if}

<style>
  .share { flex: none; }
  .share :global(.pill) { min-height: 28px; padding-inline: 8px 3px; }
  .share :global(.act) { height: 22px; }
  .status {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .status.good {
    color: var(--good);
  }

  .status.warn {
    color: var(--warn);
  }

  .status.bad {
    color: var(--bad);
  }

  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }

  .status.good .dot {
    animation: pulse 1.6s ease-in-out infinite;
  }

  @keyframes pulse {
    50% {
      opacity: 0.35;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .status.good .dot {
      animation: none;
    }
  }

</style>
