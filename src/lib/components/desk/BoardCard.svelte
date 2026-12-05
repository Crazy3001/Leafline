<script lang="ts">
  // One card of a board: the same pieces the desk's views are built of. Those that are whole
  // pages elsewhere (Look up, the quest list, the log, the planner) get a frame with their name.
  import BuildSection from "$lib/components/BuildSection.svelte";
  import Card from "$lib/components/Card.svelte";
  import CharacterCard from "$lib/components/CharacterCard.svelte";
  import DeskMap from "$lib/components/desk/DeskMap.svelte";
  import DeskPickups from "$lib/components/desk/DeskPickups.svelte";
  import DeskQuests from "$lib/components/desk/DeskQuests.svelte";
  import DeskToday from "$lib/components/desk/DeskToday.svelte";
  import NextUp from "$lib/components/desk/NextUp.svelte";
  import LastReadItem from "$lib/components/item/LastReadItem.svelte";
  import TrackedItems from "$lib/components/item/TrackedItems.svelte";
  import LevelGoal from "$lib/components/LevelGoal.svelte";
  import PanelView from "$lib/components/PanelView.svelte";
  import BuildPlanner from "$lib/components/planner/BuildPlanner.svelte";
  import TimersCard from "$lib/components/TimersCard.svelte";
  import TrainingLog from "$lib/components/TrainingLog.svelte";
  import TrainPanel from "$lib/components/TrainPanel.svelte";
  import type { CardId, CardSize } from "$lib/board";
  import { CARD_ICONS, FRAMED, type BoardLinks } from "$lib/components/desk/cards";
  import { spec } from "$lib/board";
  import { characters } from "$lib/characters.svelte";
  import { isWeb } from "$lib/platform";
  import { profile, shownCharacter } from "$lib/profile.svelte";
  import { live } from "$lib/readings.svelte";
  import type { ItemTooltip } from "$lib/types";

  let { id, size, links, item }: { id: CardId; size: CardSize; links: BoardLinks; item: ItemTooltip | null } = $props();

  const info = $derived(spec(id));
  const Icon = $derived(CARD_ICONS[id]);
  const framed = $derived(FRAMED.includes(id));

  const session = $derived(live.session);
  const map = $derived(live.analysis?.map ?? null);
  const level = $derived(live.analysis?.hud?.level ?? session?.level ?? null);
  /** Train's cards go by the level last seen when none is read now. */
  const trainLevel = $derived(level ?? shownCharacter().level.value);
</script>

{#snippet body()}
  {#if id === "next"}
    <NextUp onme={links.me} onquests={links.quests} />
  {:else if id === "quests"}
    <DeskQuests ongo={links.quests} />
  {:else if id === "map"}
    <DeskMap ongo={links.map} onmaps={links.maps} onfind={links.findMap} />
  {:else if id === "pickups"}
    <DeskPickups ongo={links.session} />
  {:else if id === "today"}
    <DeskToday ongo={links.log} keep />
  {:else if id === "item"}
    <LastReadItem {item} onlookup={links.item} />
  {:else if id === "timers"}
    <TimersCard explain />
  {:else if id === "session"}
    <TrainPanel level={trainLevel} {map} {session} only="session" timers={false} onwhere={links.where} />
  {:else if id === "chart"}
    <TrainPanel level={trainLevel} {map} {session} only="chart" />
  {:else if id === "goal"}
    <Card title="Level goal" icon={Icon}>
      <LevelGoal
        level={session?.level ?? trainLevel}
        percent={session?.percent ?? null}
        character={session?.name ?? characters.active}
        rate={session ? { expPerHour: session.expPerHour, percentPerHour: session.percentPerHour } : null}
      />
    </Card>
  {:else if id === "where"}
    <TrainPanel level={trainLevel} {map} {session} only="where" />
  {:else if id === "log"}
    <TrainingLog embedded />
  {:else if id === "character"}
    <CharacterCard hud={live.analysis?.hud ?? null} mesos={live.analysis?.mesos ?? null} {session} remember linkTrain />
  {:else if id === "build"}
    <BuildSection level={level} character={profile.live ? (live.analysis?.hud?.name ?? profile.name) : profile.name} />
  {:else if id === "tracked"}
    <TrackedItems {map} explain onfind={links.findItem} />
  {:else if id === "planner"}
    <BuildPlanner embedded />
  {:else if id === "lookup"}
    <PanelView panel="item" analysis={live.analysis} {session} roomy inventoryInDesk={isWeb} />
  {:else if id === "questlist"}
    <PanelView panel="quests" analysis={live.analysis} {session} roomy />
  {/if}
{/snippet}

{#if framed}
  <section class="framed {size}" class:fixed={id === "planner"} aria-label={info.title}>
    <h2><Icon size={14} />{info.title}</h2>
    <div class="body">{@render body()}</div>
  </section>
{:else}
  <div class="plain {size}">{@render body()}</div>
{/if}

<style>
  .framed {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--surface) 45%, var(--bg));
    box-shadow: var(--card-shadow);
  }

  h2 {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1-5);
    margin: 0;
    padding: var(--space-3) var(--space-4) var(--space-2);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
  }

  h2 :global(svg) {
    color: var(--accent-text);
  }

  .body {
    min-height: 0;
    padding-bottom: var(--space-3);
  }

  .framed.short .body,
  .framed.tall .body {
    overflow-y: auto;
  }

  .framed.short {
    max-height: 380px;
  }

  .framed.tall {
    max-height: max(420px, 75vh);
  }

  /* The planner lays itself out to the height it is given. */
  .framed.fixed {
    height: max(520px, 75vh);
    max-height: none;
  }

  .framed.fixed .body {
    flex: 1;
    padding: 0;
    overflow: hidden;
  }

  .plain {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }

  .plain.short,
  .plain.tall {
    overflow-y: auto;
    border-radius: var(--radius-lg);
  }

  .plain.short {
    max-height: 380px;
  }

  .plain.tall {
    max-height: max(420px, 75vh);
  }

  .plain > :global(*) {
    flex: none;
  }

  .plain :global(.card) {
    margin: 0;
  }
</style>
