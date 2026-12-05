<script lang="ts">
  // The downloaded community data, and how routes use taxis and return scrolls.
  import { CarTaxiFront, ExternalLink, FilePenLine, ScrollText } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { backend } from "$lib/api";
  import DataSources from "$lib/components/DataSources.svelte";
  import { can } from "$lib/platform";
  import { changeSettings, display } from "$lib/settings.svelte";
  import type { TravelChoice, TravelFile, TravelInfo } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";
  import Switch from "$lib/ui/Switch.svelte";

  import SettingGroup from "./SettingGroup.svelte";
  import SettingRow from "./SettingRow.svelte";

  let travel = $state<TravelInfo | null>(null);

  const KINDS: { key: keyof Omit<TravelChoice, "enabled">; label: string; help: string; scroll?: boolean }[] = [
    { key: "cabs", label: "Taxis", help: "Regular Cab between towns, and Phil out of Lith Harbor" },
    { key: "vipCabs", label: "VIP Cab", help: "Straight to Ant Tunnel Park, for a much higher fare" },
    { key: "scrolls", label: "Return scrolls", help: "To a town from any map, if you carry one", scroll: true },
  ];

  async function setTravel(change: Partial<TravelChoice>) {
    await changeSettings({ travel: { ...display.travel, ...change } });
    // Turning travel on gets the connections at once.
    if (display.travel.enabled && travel?.origin === "none") travel = await backend.downloadTravel().catch(() => travel);
  }

  function loadTravel() {
    backend.travelInfo().then((t) => (travel = t));
  }

  onMount(loadTravel);

  async function editTravel() {
    await backend.editTravelFile();
    loadTravel();
  }

  /** A service's routes, grouped by where they leave from: `Henesys → Perion, Ellinia`. */
  function routeLines(service: TravelFile["services"][number]) {
    const groups = new Map<string, string[]>();
    for (const route of service.routes) {
      const from = route.from ?? "Any map";
      const fare = route.fare ? ` (${route.fare.toLocaleString()})` : "";
      groups.set(from, [...(groups.get(from) ?? []), route.to + fare]);
    }
    return [...groups].map(([from, to]) => ({ from, to: to.join(", ") }));
  }
</script>

<SettingGroup title="Downloads" bare>
  <DataSources bind:travel />
</SettingGroup>

<SettingGroup title="Travel in routes" lead="Routes count portals. Leafline only shows the way; it never moves your character.">
  <SettingRow id="set-travel" title="Taxis and return scrolls" help="Count a taxi ride or a return scroll as one step in routes, training spots and quest hints.">
    <Switch id="set-travel" label="Taxis and return scrolls" checked={display.travel.enabled} onchange={(enabled) => setTravel({ enabled })} />
  </SettingRow>
  {#if display.travel.enabled}
    {#each KINDS as kind (kind.key)}
      <SettingRow id="set-{kind.key}" title={kind.label} help={kind.help}>
        <span class="kind-icon">{#if kind.scroll}<ScrollText size={14} />{:else}<CarTaxiFront size={14} />{/if}</span>
        <Switch id="set-{kind.key}" label={kind.label} checked={display.travel[kind.key]} onchange={(on) => setTravel({ [kind.key]: on })} />
      </SettingRow>
    {/each}
    {#if travel?.origin === "none"}<p class="s-note s-pad">The taxis and scrolls haven't downloaded yet. Press Check now above.</p>{/if}
  {/if}
  {#if travel?.file}
    <details class="s-pad">
      <summary>
        The connections ({travel.file.services.length}){#if travel.origin === "custom"}<span class="badge travel tag">your copy</span>{/if}
      </summary>
      <ul>
        {#each travel.file.services as service (service.name)}
          <li>
            <div class="service-head">
              <span class="kind-icon">{#if service.kind === "scroll"}<ScrollText size={12} />{:else}<CarTaxiFront size={12} />{/if}</span>
              <span>{service.name}</span>
              <button class="s-link source" onclick={() => backend.openLink(service.source)}>Source<ExternalLink size={11} /></button>
            </div>
            {#if service.note}<p class="s-note indent">{service.note}</p>{/if}
            {#each routeLines(service) as line (line.from)}
              <p class="route-line indent"><span class="from">{line.from}</span> → {line.to}</p>
            {/each}
          </li>
        {/each}
      </ul>
      {#if travel.missing?.length}
        <p class="s-note s-after warn">Not found in the map data, so left out of routes: {travel.missing.join(", ")}.</p>
      {/if}
    </details>
  {/if}
  {#if travel && can.dataFolder}
    <SettingRow
      title="Edit the connections"
      help="Opens your own copy, which then replaces the download."
      detail="Fares are in mesos at level 20 and up. Delete your copy to go back to the download."
    >
      <Button onclick={editTravel}><FilePenLine size={13} />Edit file</Button>
    </SettingRow>
  {/if}
</SettingGroup>
{#if travel?.error}<p class="s-note s-after warn">Your travel file couldn't be read, so it isn't used: {travel.error}</p>{/if}
<p class="s-note s-after">
  Taxi routes, fares and scrolls are what players recorded on mapleclassic.wiki (CC BY-NC-SA 4.0), not the game's data, and may change. Check
  them in game.
</p>

<style>
  .kind-icon {
    display: inline-grid;
    flex: none;
    color: var(--travel);
  }

  summary {
    color: var(--muted);
    cursor: pointer;
  }

  .tag {
    margin-left: var(--space-2);
  }

  ul {
    display: grid;
    gap: var(--space-2);
    margin: var(--space-2) 0 0;
    padding: 0;
    list-style: none;
  }

  .service-head {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
  }

  .source {
    margin-left: auto;
    font-size: var(--text-md);
  }

  .indent {
    margin: var(--space-0-5) 0 0 18px;
  }

  .route-line {
    color: var(--muted);
    font-size: var(--text-md);
  }

  .from {
    color: var(--text);
  }
</style>
