<script lang="ts">
  // Every download in one place: the map data, the drop table, and taxis and return scrolls when
  // the player turned travel on. They download by themselves; one button checks them all now.
  // Nothing read from the game is sent anywhere.
  import { LoaderCircle, RefreshCw } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import { DROPS_URL, OSMS_URL, ago, downloadMapData, mapData, watchMapData } from "$lib/mapdata.svelte";
  import { changeSettings, display } from "$lib/settings.svelte";
  import type { TravelInfo } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";
  import Switch from "$lib/ui/Switch.svelte";

  let { travel = $bindable(null) }: { travel?: TravelInfo | null } = $props();

  watchMapData();

  let dropsAt = $state<number | null>(null);
  let dropsBusy = $state(false);
  let checking = $state(false);
  let problem = $state<string | null>(null);

  function loadDrops() {
    backend
      .dropsFetchedAt()
      .then((at) => (dropsAt = at))
      .catch(() => (dropsAt = null));
  }

  const status = $derived(mapData.status);
  const maps = $derived(status?.files.find((f) => f.name === "maps.json")?.records);
  const mapsReady = $derived(status?.ready ?? false);
  const travelOn = $derived(display.travel.enabled);
  const busy = $derived(mapData.downloading || checking);

  // The automatic download brings the drop table and travel with it.
  $effect(() => {
    if (mapData.downloading) return;
    loadDrops();
    if (travelOn) backend.travelInfo().then((t) => (travel = t));
  });

  /** Checks everything now, whatever its age. */
  async function checkNow() {
    checking = true;
    problem = null;
    try {
      await downloadMapData(true);
      await backend.downloadDrops(true);
    } catch (e) {
      problem = `Couldn't download the drop table: ${e}`;
    } finally {
      loadDrops();
      if (travelOn) travel = await backend.travelInfo();
      checking = false;
    }
  }
</script>

<div class="sources">
  <div class="source">
    <div class="about">
      <span class="name">Map data</span>
      <span class="help">
        Maps, monsters, NPCs, quests, skills and items for every tab, from
        <button class="link" onclick={() => backend.openLink(OSMS_URL)}>OSMS Data Explorer</button>. About 2 MB.
      </span>
      <span class="state tabular">
        {#if mapsReady}{maps} maps · checked {ago(status?.checkedAt)}{:else if mapData.downloading}Downloading…{:else}Not downloaded yet{/if}
      </span>
    </div>
  </div>

  <div class="source">
    <div class="about">
      <span class="name">Drop table</span>
      <span class="help">
        Which monsters drop which items, put together from the game's own item text,
        <button class="link" onclick={() => backend.openLink(DROPS_URL)}>StrategyWiki</button> and players' reports.
        Checked once a day.
      </span>
      <span class="state tabular">{dropsAt != null ? `Downloaded ${ago(dropsAt)}` : "Not downloaded yet"}</span>
    </div>
  </div>

  <div class="source">
    <div class="about">
      <span class="name">Game pictures</span>
      <span class="help">
        Item, monster and NPC icons and map pictures, from
        <button class="link" onclick={() => backend.openLink(OSMS_URL)}>OSMS Data Explorer</button>. Each is downloaded the
        first time it is shown and kept on this PC. Game art © Nexon.
      </span>
      <span class="state">{display.showPictures ? "Shown beside names and on cards" : "Off: names only, nothing downloaded"}</span>
    </div>
    <Switch label="Show game pictures" checked={display.showPictures} onchange={(on) => changeSettings({ showPictures: on })} />
  </div>

  {#if travelOn}
    <div class="source">
      <div class="about">
        <span class="name">Taxis and return scrolls</span>
        <span class="help">For routes, from what players recorded on mapleclassic.wiki.</span>
        <span class="state">
          {#if travel?.origin === "custom"}Your own copy is in use{:else if travel?.origin === "wiki"}Downloaded{:else}Not downloaded yet{/if}
        </span>
      </div>
    </div>
  {/if}

  <div class="footer">
    <span class="help">
      {#if mapData.error}<span class="warn">{mapData.error}</span>
      {:else if problem}<span class="warn">{problem}</span>
      {:else if mapData.message}{mapData.message}
      {:else}These update by themselves, once a day. Nothing read from your game leaves this PC.{/if}
    </span>
    <Button variant={mapsReady ? "ghost" : "primary"} disabled={busy} onclick={checkNow}>
      {#if busy}<span class="spin"><LoaderCircle size={13} /></span>{:else}<RefreshCw size={13} />{/if}
      {mapsReady ? "Check now" : "Try again"}
    </Button>
  </div>
</div>

<style>
  .sources {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }

  .source {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--border);
  }

  .about {
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
    min-width: 0;
  }

  .name {
    font-weight: var(--weight-body);
  }

  .help {
    font-size: var(--text-md);
    color: var(--muted);
  }

  .state {
    font-size: var(--text-xs);
    color: var(--faint);
  }

  .footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-4);
  }

  .warn {
    color: var(--warn);
  }

  .link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent-text-strong);
    font: inherit;
    cursor: pointer;
  }

  .link:hover {
    text-decoration: underline;
  }

  .spin {
    display: inline-grid;
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .spin {
      animation: none;
    }
  }
</style>
