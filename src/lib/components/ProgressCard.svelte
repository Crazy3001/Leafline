<script lang="ts">
  // The Me page's last line: how much of this character's levelling is tracked, and the way to the
  // training log, which has the sessions. Short play is left out, as everywhere.
  import { characters } from "$lib/characters.svelte";
  import { formatDuration } from "$lib/format";
  import { history, watchHistory } from "$lib/history.svelte";
  import { openTrainingLog } from "$lib/nav.svelte";
  import { longEnough } from "$lib/training";

  watchHistory();

  const mine = $derived(characters.sessions(history.value?.sessions ?? []).filter(longEnough));
  const played = $derived(mine.reduce((sum, s) => sum + s.activeSeconds, 0));
  const gained = $derived(mine.reduce((sum, s) => sum + s.levelUps, 0));
</script>

<div class="line">
  <p class="tabular">
    {#if mine.length}
      {formatDuration(played)} tracked{gained ? ` · ${gained} ${gained === 1 ? "level" : "levels"} gained` : ""}
    {:else}
      No sessions yet. Play for 10 minutes or more with Leafline reading.
    {/if}
  </p>
  {#if mine.length}<button onclick={openTrainingLog}>Training log</button>{/if}
</div>

<style>
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
  }

  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }

  button {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font-size: var(--text-md);
    cursor: pointer;
  }

  button:hover,
  button:focus-visible {
    text-decoration: underline;
  }
</style>
