<script lang="ts">
  // Tools → Your fight: the monster card's fight estimate, for any monster picked here.
  import MapDataPanel from "$lib/components/map/MapDataPanel.svelte";
  import YourFight from "$lib/components/monster/YourFight.svelte";
  import Ref from "$lib/components/Ref.svelte";
  import { backend } from "$lib/api";
  import { picks, savePicks } from "$lib/calcpicks.svelte";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import { blankMonsterQuery } from "$lib/monsters.svelte";
  import { shownCharacter, watchProfile } from "$lib/profile.svelte";
  import { live } from "$lib/readings.svelte";
  import type { MonsterRow } from "$lib/types";
  import DataPicker from "./DataPicker.svelte";

  watchMapData();
  watchProfile();

  const ready = $derived(mapData.status?.ready ?? false);
  const level = $derived(live.analysis?.hud?.level ?? live.session?.level ?? shownCharacter().level.value);
  const search = async (text: string) => (await backend.searchMonsters({ ...blankMonsterQuery(), text })).monsters;

  function pick(m: MonsterRow) {
    picks.monster = { id: m.id, name: m.name, level: m.level };
    savePicks();
  }
</script>

<section class="card page">
  {#if !ready}
    {#if mapData.status}<MapDataPanel compact />{/if}
  {:else}
    <DataPicker label="Pick a monster" placeholder="Pick a monster…" picture="mob" {search} aside={(m) => `Lv ${m.level}`} onpick={pick} />
    {#if picks.monster}
      <p class="about"><Ref kind="mob" id={picks.monster.id} name={picks.monster.name} /> <span>Lv {picks.monster.level}</span></p>
      {#key picks.monster.id}
        <YourFight id={picks.monster.id} {level} session={live.session} />
      {/key}
    {:else}
      <p class="quiet">Pick a monster to see how many attacks it takes you to kill it.</p>
    {/if}
  {/if}
</section>

<style>
  .page {
    display: grid;
    gap: var(--space-3);
    margin: 0 var(--space-3) var(--space-2);
    padding: var(--space-3) var(--space-4);
  }

  .about {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
  }

  .about span,
  .quiet {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }
</style>
