<script lang="ts">
  // The website keeps your records in this browser, and only one tab can hold them at a time.
  // This says when another tab has them, or this browser can't keep them, and lets you take them.
  import { storage, takeOver } from "$lib/platform/storage.svelte";

  let taking = $state(false);
  let height = $state(0);
  const shown = $derived(storage.state === "in-use" || storage.state === "moved" || storage.state === "failed");

  // The notice takes its own room at the top, so it never covers the page's first row.
  $effect(() => {
    if (!shown || !height) return;
    const root = document.documentElement;
    root.style.setProperty("--notice-h", `${height}px`);
    document.body.style.paddingTop = `${height}px`;
    return () => {
      root.style.removeProperty("--notice-h");
      document.body.style.paddingTop = "";
    };
  });

  async function take() {
    taking = true;
    try {
      await takeOver();
    } finally {
      taking = false;
    }
  }
</script>

{#if shown}
  <div class="notice" role="status" bind:offsetHeight={height}>
    {#if storage.state === "failed"}
      <span>
        Leafline couldn't open its storage in this browser{storage.problem ? `: ${storage.problem}` : ""}. It works in
        current Chrome, Edge, Firefox and Safari, outside private windows.
      </span>
    {:else}
      <span>
        {storage.state === "moved" ? "Leafline moved to another tab." : "Leafline is open in another tab."} One tab at a
        time can use your records.
      </span>
      <button class="btn primary" onclick={take} disabled={taking}>{taking ? "Waiting…" : "Use it here"}</button>
    {/if}
  </div>
{/if}

<style>
  .notice {
    position: fixed;
    inset: 0 0 auto 0;
    z-index: 1000;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-4);
    border-bottom: var(--line-w) solid var(--accent);
    background: var(--surface);
    color: var(--text);
    font-size: var(--text-md);
  }

</style>
