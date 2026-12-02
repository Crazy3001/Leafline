<script lang="ts">
  // The top of the Me character sheet on the desk: the character's look from the Character Info
  // window, standing in a plain frame, beside the four stats and the AP left, large. Name, level and job
  // are on the desk's top strip, so they aren't said again here. The numbers are the ones the
  // Character Stat window last showed, never fed into any rate; the Stats card below dates them.
  import { untrack } from "svelte";

  import { damage, followDamage } from "$lib/damage.svelte";
  import { formatNumber } from "$lib/format";
  import { tip } from "$lib/tip.svelte";
  import LookPicture from "$lib/ui/LookPicture.svelte";
  import type { CharacterLook, StatSheet } from "$lib/types";

  let {
    name,
    look = null,
    lookAgo = null,
    mesos = null,
    mesosNote = null,
    hint = null,
  }: {
    name: string | null;
    look?: CharacterLook | null;
    lookAgo?: string | null;
    mesos?: number | null;
    /** "(as of 3h ago)" and the like, where the mesos are remembered. */
    mesosNote?: string | null;
    /** How to get a look, where there is none. */
    hint?: string | null;
  } = $props();

  $effect(() => {
    const who = name;
    untrack(() => followDamage(who));
  });

  const stats = $derived(damage.name && name && damage.name.toLowerCase() === name.toLowerCase() ? damage.stats : null);
  const sheet = $derived((stats?.base ?? stats?.sheet ?? null) as StatSheet | null);

  const BASE = [
    { label: "STR", key: "str", gear: "gearStr" },
    { label: "DEX", key: "dex", gear: "gearDex" },
    { label: "INT", key: "int", gear: "gearInt" },
    { label: "LUK", key: "luk", gear: "gearLuk" },
  ] as const;

  const spend = $derived((sheet?.abilityPoints ?? 0) > 0);
</script>

<section class="head" aria-label="Character sheet">
  <div class="who">
    <div class="stage" role="img" aria-label={look ? `${name ?? "Your character"}'s look` : "No look saved yet"} use:tip={lookAgo ? `Look as of ${lookAgo}` : undefined}>
      <span class="spot">
        <span class="shadow"></span>
        {#if look}
          <span class="figure"><LookPicture {look} size={144} height={148} crop="stage" /></span>
        {:else}
          <svg class="blank" viewBox="0 0 64 104" width="64" height="104" aria-hidden="true">
            <circle cx="32" cy="30" r="28" />
            <path d="M14 104V74a18 18 0 0 1 36 0v30H37V90H27v14z" />
          </svg>
        {/if}
      </span>
    </div>
    {#if mesos != null}
      <span class="mesos tabular"><i aria-hidden="true"></i>{formatNumber(mesos)} mesos{#if mesosNote}<span class="seen">{mesosNote}</span>{/if}</span>
    {/if}
    {#if hint}<span class="hint">{hint}</span>{/if}
  </div>

  <div class="figures">
    <dl>
      {#each BASE as stat (stat.key)}
        {@const own = sheet?.[stat.key] ?? null}
        {@const gear = sheet?.[stat.gear] ?? 0}
        <div class="fig">
          <dt>{stat.label}</dt>
          <dd class="num tabular">{own == null ? "—" : formatNumber(own + gear)}</dd>
          <span class="sub" use:tip={own != null && gear ? `${own} you put in, +${gear} from gear` : undefined}>
            {#if own != null && gear}+{gear} gear{:else}&nbsp;{/if}
          </span>
        </div>
      {/each}
      <div class="fig ap" class:spend>
        <dt>AP left</dt>
        <dd class="num tabular">{sheet?.abilityPoints ?? "—"}</dd>
        <span class="sub">{spend ? "to spend" : " "}</span>
      </div>
    </dl>
  </div>
</section>

<style>
  .head {
    display: grid;
    grid-template-columns: 150px minmax(0, 1fr);
    gap: var(--space-6);
    align-items: center;
    padding: var(--space-3);
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-lg);
    background: linear-gradient(135deg, var(--accent-soft), transparent 55%), var(--surface);
    box-shadow: var(--card-shadow);
  }

  @media (max-width: 760px) {
    .head {
      grid-template-columns: 1fr;
    }
  }

  .who {
    display: grid;
    justify-items: center;
    gap: var(--space-2);
    min-width: 0;
    text-align: center;
  }

  .stage {
    position: relative;
    width: 150px;
    height: 164px;
    overflow: hidden;
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface-2);
  }

  .spot {
    position: absolute;
    bottom: 12px;
    left: 50%;
    display: flex;
    justify-content: center;
    width: 144px;
    transform: translateX(-50%);
  }

  .figure {
    position: relative;
  }

  .shadow {
    position: absolute;
    bottom: -6px;
    left: 50%;
    width: 80px;
    height: 12px;
    border-radius: 50%;
    background: rgb(0 0 0 / 0.28);
    filter: blur(2px);
    transform: translateX(-50%);
  }

  .blank {
    position: relative;
    fill: var(--surface-3);
  }

  .hint {
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .seen {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .mesos {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: var(--space-1-5);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .mesos i {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--mesos, var(--accent));
  }

  .figures {
    min-width: 0;
  }

  dl {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--space-2);
    margin: 0;
  }

  .fig {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 0;
    padding: var(--space-2) var(--space-1);
    border-radius: var(--radius-lg);
    background: var(--surface-2);
    text-align: center;
  }

  dt {
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    letter-spacing: 0.04em;
  }

  .num {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-hero);
    font-weight: var(--weight-strong);
    line-height: 1.15;
  }

  .sub {
    color: var(--faint);
    font-size: var(--text-xs);
    cursor: help;
  }

  .ap.spend {
    background: var(--accent-soft);
  }

  .ap.spend dt,
  .ap.spend .num {
    color: var(--accent-text);
  }
</style>
