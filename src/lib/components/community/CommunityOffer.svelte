<script lang="ts">
  // The one offer to share drops: after the first session with pickups ends, while sharing is off.
  // Either answer puts it away for good; Settings → Privacy has the switch after that.
  import { X } from "@lucide/svelte";

  import { closeOffer, community, setSharing } from "$lib/communityShare.svelte";
  import IconButton from "$lib/ui/IconButton.svelte";

  import SharingLists from "./SharingLists.svelte";

  const show = $derived(community.offerReady && !community.offerShown && !community.sharing);
</script>

{#if show}
  <div class="offer" role="note">
    <p>
      Share what drops where, and how fast maps train? When a session of 10 minutes or more ends, Leafline would send this to the public community
      lists. Totals only; nobody sees who sent what.
    </p>
    <SharingLists />
    <div class="actions">
      <button class="btn" onclick={() => setSharing(true)}>Share my drops</button>
      <button class="btn ghost" onclick={closeOffer}>No thanks</button>
    </div>
    <span class="close"><IconButton label="Not now" onclick={closeOffer}><X size={12} /></IconButton></span>
  </div>
{/if}

<style>
  .offer {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-1-5);
    margin: var(--space-1) 0;
    padding: var(--space-2) var(--space-6) var(--space-2) var(--space-2-5, 10px);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-raised);
  }

  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1-5);
  }

  .close {
    position: absolute;
    top: var(--space-1);
    right: var(--space-1);
  }
</style>
