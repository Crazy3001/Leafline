<script lang="ts">
  // A newer release, said at the top of every Settings page, with its install.
  import { Download, ExternalLink } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import type { UpdateStatus } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";

  let { update }: { update: UpdateStatus } = $props();

  let installError = $state<string | null>(null);

  async function installNow() {
    installError = null;
    try {
      await backend.installUpdate();
    } catch (e) {
      installError = String(e);
    }
  }

  const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1);
</script>

{#if update.state === "available"}
  {@const notes = update.url}
  <div class="update" role="status">
    <span>Leafline {update.latest} is out. You have {update.current}.</span>
    {#if update.installable}<Button size="sm" variant="primary" onclick={installNow}><Download size={12} />Update</Button>{/if}
    <button class="s-link" onclick={() => backend.openLink(notes)}>Release notes<ExternalLink size={11} /></button>
    <span class="full">
      {#if update.installable}
        Downloads the installer from GitHub, checks it against the release's SHA-256 and runs it only if they match. Leafline closes while it
        installs and starts again after; your records and settings stay.
      {:else}
        This release has no installer Leafline can check, so download it from the release page.
      {/if}
    </span>
    {#if update.problem}<span class="full warn">{update.problem}</span>{/if}
    {#if installError}<span class="full warn">{installError}</span>{/if}
  </div>
{:else if update.state === "downloading"}
  <div class="update" role="status">
    <span>
      Downloading Leafline {update.latest}…
      <span class="tabular">{megabytes(update.received)}{#if update.total}&nbsp;of {megabytes(update.total)}{/if} MB</span>
    </span>
  </div>
{:else if update.state === "installing"}
  <div class="update" role="status">
    <span>The installer for Leafline {update.latest} checked out and is running. Leafline closes now and starts again in a moment.</span>
  </div>
{/if}

<style>
  .update {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    margin: 0 0 var(--space-4);
    padding: var(--space-2) var(--space-3);
    border-left: 2px solid var(--accent);
    background: var(--accent-soft);
    font-size: var(--text-md);
  }

  .full {
    flex-basis: 100%;
    color: var(--muted);
  }

  .warn {
    color: var(--warn);
  }
</style>
