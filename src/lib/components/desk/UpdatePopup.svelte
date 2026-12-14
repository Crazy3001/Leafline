<script lang="ts">
  // Program only: a newer Leafline is out. Pops up in the desk's corner with Update, which
  // downloads the release's setup, checks it against the release's SHA-256, installs it with
  // nothing to click and starts Leafline again; or Not now, which puts it away until the next
  // release. Settings keeps the same offer for later. The overlay shows it too, in line under its
  // header (`inline`), since many players never open the desk; Not now in one window puts both away.
  import { Download, ExternalLink, LoaderCircle, X } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import { isWeb } from "$lib/platform";
  import type { UpdateStatus } from "$lib/types";

  /** The release the player said Not now to, so it doesn't come back each start. */
  const DISMISSED_KEY = "leafline.updateDismissed";

  let { inline = false }: { inline?: boolean } = $props();

  let update = $state<UpdateStatus>({ state: "off" });
  let dismissed = $state(typeof localStorage === "undefined" ? null : localStorage.getItem(DISMISSED_KEY));
  let problem = $state<string | null>(null);

  $effect(() => {
    if (isWeb) return;
    let off: (() => void) | null = null;
    let gone = false;
    void backend.updateStatus().then((status) => {
      if (!gone) update = status;
    });
    void backend
      .onUpdateStatus((status) => (update = status))
      .then((unlisten) => {
        if (gone) unlisten();
        else off = unlisten;
      });
    return () => {
      gone = true;
      off?.();
    };
  });

  // Not now in the other window (desk or overlay) puts this one away too.
  $effect(() => {
    const changed = (e: StorageEvent) => {
      if (e.key === DISMISSED_KEY) dismissed = e.newValue;
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  });

  const shown = $derived(
    update.state === "downloading" ||
      update.state === "installing" ||
      (update.state === "available" && update.latest !== dismissed),
  );

  async function install() {
    problem = null;
    try {
      await backend.installUpdate();
    } catch (err) {
      problem = err instanceof Error ? err.message : String(err);
    }
  }

  function notNow() {
    if (update.state !== "available") return;
    dismissed = update.latest;
    localStorage.setItem(DISMISSED_KEY, update.latest);
  }

  const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1);
</script>

{#if shown}
  <div class="popup" class:inline role="status" aria-live="polite">
    {#if update.state === "available"}
      <div class="head">
        <span class="icon"><Download size={16} /></span>
        <b>Leafline {update.latest} is out</b>
        <button class="close" aria-label="Not now" onclick={notNow}><X size={14} /></button>
      </div>
      <p>
        You have {update.current}.
        {#if update.installable}Update downloads it, checks it and installs it, then Leafline starts again. Your records and settings
          stay.{:else}This release can't be installed from here, so get it from its page.{/if}
      </p>
      {#if update.problem || problem}<p class="warn">{update.problem ?? problem}</p>{/if}
      <div class="actions">
        {#if update.installable}
          <button class="primary" onclick={install}><Download size={14} />{update.problem || problem ? "Try again" : "Update"}</button>
        {/if}
        <button class="quiet" onclick={() => update.state === "available" && backend.openLink(update.url)}
          >What's new<ExternalLink size={12} /></button
        >
        <button class="quiet" onclick={notNow}>Not now</button>
      </div>
    {:else if update.state === "downloading"}
      <div class="head">
        <span class="icon spin"><LoaderCircle size={16} /></span>
        <b>Downloading Leafline {update.latest}…</b>
      </div>
      <p class="tabular">{megabytes(update.received)}{#if update.total}&nbsp;of {megabytes(update.total)}{/if} MB</p>
      {#if update.total}<div class="bar"><span style:width="{Math.min(100, (update.received / update.total) * 100)}%"></span></div>{/if}
    {:else if update.state === "installing"}
      <div class="head">
        <span class="icon spin"><LoaderCircle size={16} /></span>
        <b>Installing Leafline {update.latest}</b>
      </div>
      <p>Leafline closes now and starts again in a moment.</p>
    {/if}
  </div>
{/if}

<style>
  .popup {
    position: fixed;
    right: var(--space-4);
    bottom: var(--space-4);
    z-index: 50;
    display: grid;
    gap: var(--space-2);
    width: min(340px, calc(100vw - 2 * var(--space-4)));
    padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
    border: var(--line-w) solid color-mix(in srgb, var(--accent) 40%, transparent);
    border-left-width: 4px;
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--accent) 9%, var(--surface));
    box-shadow: var(--shadow-lg, 0 8px 24px rgb(0 0 0 / 0.25));
  }

  /* The overlay: a card in the column under the header, not floating over the tab bar. */
  .popup.inline {
    position: static;
    width: auto;
    margin: var(--space-2) var(--space-3) 0;
    box-shadow: var(--card-shadow);
  }

  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .head b {
    flex: 1;
    color: var(--text);
    font-weight: var(--weight-strong);
  }

  .icon {
    display: inline-grid;
    place-items: center;
    color: var(--accent);
  }

  .spin :global(svg) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
    line-height: 1.4;
  }

  .warn {
    color: var(--warn);
  }

  .bar {
    height: 4px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent) 20%, transparent);
    overflow: hidden;
  }

  .bar span {
    display: block;
    height: 100%;
    background: var(--accent);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  button {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    height: var(--control-h);
    padding: 0 var(--space-3);
    border: var(--line-w) solid transparent;
    border-radius: var(--radius-pill);
    font: inherit;
    font-size: var(--text-md);
    white-space: nowrap;
    cursor: pointer;
  }

  .primary {
    background: var(--accent);
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
  }

  .primary:hover {
    background: var(--accent-strong);
  }

  .quiet {
    padding: 0 var(--space-2);
    background: none;
    color: var(--muted);
  }

  .quiet:hover {
    color: var(--text);
  }

  .close {
    height: auto;
    padding: var(--space-1);
    background: none;
    color: var(--muted);
  }

  .close:hover {
    color: var(--text);
  }

  @media (prefers-reduced-motion: reduce) {
    .spin :global(svg) {
      animation: none;
    }
  }
</style>
