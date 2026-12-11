<script lang="ts">
  import { websiteDesk } from "$lib/website/desk.svelte";
  // Next up: a short list of what's worth doing now, the best first, each with one button (see
  // nextup.svelte.ts for what goes in it). Suggestions to act on, never alerts.
  import { Footprints, Gift, Plus, Sparkles, TrendingUp } from "@lucide/svelte";

  import Pic from "$lib/ui/Pic.svelte";
  import GoButton from "$lib/components/GoButton.svelte";
  import Ref from "$lib/components/Ref.svelte";
  import SpotList, { type BetterMap } from "$lib/components/SpotList.svelte";
  import { faster, nextBoard, watchNextUp } from "$lib/nextup.svelte";
  import { ago, watchProfile } from "$lib/profile.svelte";
  import { live, readingStopped } from "$lib/readings.svelte";
  import TitledCard from "$lib/ui/TitledCard.svelte";

  const webDesk = $derived(websiteDesk());

  let { onme, onquests }: { onme: () => void; onquests: () => void } = $props();

  watchNextUp();
  watchProfile();
  const board = $derived(nextBoard());
  const steps = $derived(board.steps);
  const asOf = $derived(readingStopped() && live.analysis && live.readAt != null ? ago(live.readAt) : null);

  const ICONS = { handin: Gift, ap: Plus, hunt: Footprints, faster: TrendingUp };

  // The faster-map step comes from Where to train's forecast, which SpotList works out; it stays
  // out of sight here and hands over the map it would nudge towards.
  let better = $state<BetterMap | null>(null);
  let spotList = $state<{ wave: () => void } | null>(null);
  $effect(() => {
    faster.better = better;
    faster.wave = spotList ? () => spotList?.wave() : null;
    return () => {
      faster.better = null;
      faster.wave = null;
    };
  });
  const level = $derived(live.analysis?.hud?.level ?? live.session?.level ?? null);
</script>

<TitledCard title="Next up" icon={Sparkles}>
  {#snippet aside()}{#if !webDesk}best first{/if}{/snippet}
  {#if steps.length}
    {#if readingStopped() && live.analysis}<p class="asof">Not reading now: as last read{asOf ? ` ${asOf}` : ""}.</p>{/if}
    <ol class="steps">
      {#each steps as s, i (s.key)}
        {@const Icon = ICONS[s.kind]}
        <li class="step {s.kind}" class:top={i === 0}>
          <span class="ic" aria-hidden="true">
            {#if webDesk && s.kind === "handin" && s.npc}
              <Pic kind="npc" name={s.npc} size={44}>{#snippet fallback()}<Icon size={20} />{/snippet}</Pic>
            {:else}<Icon size={20} />{/if}
          </span>
          <span class="t">
            {#if webDesk && s.kind === "handin" && s.npc}<span class="badge good">Ready to hand in</span>{/if}
            {s.title}
          </span>
          <span class="d">
            {#if s.kind === "handin"}
              {#if s.npc}To <Ref kind="npc" name={s.npc} />{#if s.map}{" "}· <Ref kind="map" id={s.map.id} name={s.map.name} />{/if}{:else}Ready to hand in{/if}
              {#if s.seen}<span class="seen">· Quest window, {ago(s.seen)}</span>{/if}
            {:else if s.kind === "faster" && s.map}
              <Ref kind="map" id={s.map.id} name={s.map.name} /> · {s.detail}
            {:else if s.kind === "hunt" && s.map}
              {#if s.quest}For {s.quest} ·{" "}{/if}Most on <Ref kind="map" id={s.map.id} name={s.map.name} />{#if s.detail}{" "}· {s.detail}{/if}
            {:else}
              {s.detail}
            {/if}
          </span>
          <span class="act">
            {#if s.kind === "ap"}
              <button class="btn sm" onclick={onme}>Build</button>
            {:else if s.place}
              <GoButton place={s.place} />
            {/if}
            {#if s.kind === "faster"}<button class="link" onclick={() => faster.wave?.()}>Not now</button>{/if}
          </span>
        </li>
      {/each}
    </ol>
    {#if board.moreHandIns}<button class="link more" onclick={onquests}>{board.moreHandIns} more ready to hand in</button>{/if}
  {:else}
    {#if level != null && level <= 1}
      <p class="empty">Nothing yet. Take your first quest in game and it shows up here, along with AP to spend and where to hunt.</p>
    {:else}
      <p class="empty">Nothing waiting. Quests ready to hand in, AP to spend and where to hunt show here as they come up.</p>
    {/if}
  {/if}
</TitledCard>

<div class="unseen" hidden>
  <SpotList {level} map={live.analysis?.map ?? null} session={live.session} bind:better bind:this={spotList} />
</div>

<style>
  .steps {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .step {
    display: grid;
    grid-template-columns: 38px minmax(0, 1fr) auto;
    column-gap: var(--space-3);
    row-gap: var(--space-0-5);
    align-items: center;
    padding: var(--space-3);
    border-radius: var(--radius);
    background: var(--surface-2);
  }

  :global(:where(html[data-theme^="website-"])) .step {
    grid-template-columns: 46px minmax(0, 1fr) auto;
    padding: 5px 0;
    background: transparent;
  }

  :global(:where(html:not([data-theme^="website-"]))) .step.top {
    background: color-mix(in srgb, var(--exp) 15%, var(--surface-2));
  }

  .ic {
    display: grid;
    grid-row: span 2;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: var(--radius);
    background: var(--accent-soft);
    color: var(--accent-text);
  }

  :global(:where(html[data-theme^="website-"])) .ic {
    grid-column: 1;
    grid-row: 1 / 3;
    width: 46px;
    height: 46px;
  }

  .handin .ic {
    background: color-mix(in srgb, var(--exp) 22%, transparent);
    color: var(--exp-text);
  }

  .hunt .ic {
    background: color-mix(in srgb, var(--ref-mob) 18%, transparent);
    color: var(--ref-mob);
  }

  :global(:where(html[data-theme^="website-"])) .t .badge {
    display: table;
    margin-bottom: 3px;
  }

  .t {
    overflow: hidden;
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
  }

  :global(:where(html:not([data-theme^="website-"]))) .t {
    white-space: nowrap;
  }

  :global(:where(html[data-theme^="website-"])) .t {
    overflow-wrap: anywhere;
  }

  .d {
    grid-column: 2;
    min-width: 0;
    overflow: hidden;
    color: var(--muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
  }

  :global(:where(html:not([data-theme^="website-"]))) .d {
    white-space: nowrap;
  }

  :global(:where(html[data-theme^="website-"])) .d {
    overflow-wrap: anywhere;
  }

  :global(:where(html[data-theme^="website-"])) .act :global(.go) {
    min-height: 30px;
    padding-inline: 10px;
    gap: 5px;
    background: var(--accent);
    color: var(--accent-ink);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  :global(:where(html[data-theme^="website-"])) .act :global(.go.on) {
    background: var(--accent-soft);
    color: var(--accent-text-strong);
  }

  :global(:where(html[data-theme^="website-"])) .act :global(.go:focus-visible) {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }

  .act {
    grid-column: 3;
    grid-row: 1 / 3;
  }

  .link {
    display: block;
    margin-top: var(--space-1);
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: var(--text-xs);
    text-decoration: underline;
    cursor: pointer;
  }

  .faster .ic {
    background: color-mix(in srgb, var(--exp) 22%, transparent);
    color: var(--exp-text);
  }

  .asof {
    margin: 0;
    color: var(--warn);
    font-size: var(--text-xs);
  }

  .more {
    align-self: flex-start;
    margin: 0;
  }

  .seen {
    color: var(--faint);
  }

  .empty {
    margin: 0;
    color: var(--muted);
  }
</style>
