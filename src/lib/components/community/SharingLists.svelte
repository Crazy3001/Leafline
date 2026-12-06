<script lang="ts">
  // What sharing sends and never sends, from communityWording.ts, beside the Share switch and in the
  // one-time offer. With a session already played, the upload it made (or would have made) shows too.
  import { DROPS_LICENCE } from "$lib/communityDrops";
  import { community } from "$lib/communityShare.svelte";
  import { NEVER_SHARED, SHARED } from "$lib/communityWording";

  const example = $derived(community.example ? JSON.stringify({ licence: DROPS_LICENCE, ...community.example }, null, 1) : null);
</script>

<div class="lists">
  <div>
    <span class="head">Shared</span>
    <ul>
      {#each SHARED as thing (thing.text)}<li>{thing.text}</li>{/each}
    </ul>
  </div>
  <div>
    <span class="head">Never shared</span>
    <ul>
      {#each NEVER_SHARED as thing (thing)}<li>{thing}</li>{/each}
    </ul>
  </div>
</div>
{#if example}
  <details>
    <summary>Your last session's upload</summary>
    <pre class="tabular">{example}</pre>
  </details>
{/if}

<style>
  .lists {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(14em, 1fr));
    gap: var(--space-2) var(--space-4);
  }

  .head {
    color: var(--text);
    font-size: var(--text-xs);
    font-weight: 600;
  }

  ul {
    display: grid;
    gap: 2px;
    margin: var(--space-1) 0 0;
    padding-left: var(--space-4);
    color: var(--muted);
    font-size: var(--text-xs);
  }

  details {
    margin-top: var(--space-1-5);
    color: var(--muted);
    font-size: var(--text-xs);
  }

  summary {
    cursor: pointer;
  }

  pre {
    max-height: 16em;
    margin: var(--space-1) 0 0;
    padding: var(--space-1-5) var(--space-2);
    overflow: auto;
    border-radius: var(--radius-sm, 6px);
    background: var(--surface, transparent);
    color: var(--text);
    font-size: var(--text-xs);
    white-space: pre-wrap;
  }
</style>
