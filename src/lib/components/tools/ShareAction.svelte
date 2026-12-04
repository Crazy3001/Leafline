<script lang="ts">
  // "Share game window", on a page that stays empty until the website is reading the game.
  // Nothing in the program, which finds the game by itself, or while it's already reading.
  import { MonitorPlay } from "@lucide/svelte";

  import { can } from "$lib/platform";
  import { shareState, startSharing } from "$lib/sharing.svelte";

  const tone = $derived(shareState().tone);
</script>

{#if can.readWindow && (tone === "off" || tone === "failed")}
  <button class="btn ghost sm share" onclick={() => startSharing()}><MonitorPlay size={12} /> Share game window</button>
{/if}

<style>
  .share {
    justify-self: start;
    align-self: flex-start;
    margin-top: var(--space-2);
  }
</style>
