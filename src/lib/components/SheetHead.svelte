<script lang="ts">
  // The top of the Me character sheet on the desk: who the character is (their look from the
  // Character Info window, name, level, job) beside the four stats and the AP left, large. The
  // numbers are the ones the Character Stat window last showed: dated, never fed into any rate.
  import { onMount, untrack } from "svelte";

  import { damage, followDamage } from "$lib/damage.svelte";
  import { formatAgo, formatNumber } from "$lib/format";
  import { tip } from "$lib/tip.svelte";
  import LookPicture from "$lib/ui/LookPicture.svelte";
  import type { CharacterLook, StatSheet } from "$lib/types";

  let {
    name,
    level,
    levelSeen = null,
    job,
    jobSeen = null,
    look = null,
    lookAgo = null,
    ago,
    mesos = null,
    mesosNote = null,
    live = false,
    hint = null,
  }: {
    name: string | null;
    level: number | null;
    /** When the level was last read, if it is not being read now. */
    levelSeen?: number | null;
    job: string | null;
    jobSeen?: number | null;
    look?: CharacterLook | null;
    lookAgo?: string | null;
    ago: (at: number) => string;
    mesos?: number | null;
    /** "(as of 3h ago)" and the like, where the mesos are remembered. */
    mesosNote?: string | null;
    /** Being read now, so only the last-known marks are shown for numbers that aren't. */
    live?: boolean;
    /** How to get a look, where there is none. */
    hint?: string | null;
  } = $props();

  $effect(() => {
    const who = name;
    untrack(() => followDamage(who));
  });

  const stats = $derived(damage.name && name && damage.name.toLowerCase() === name.toLowerCase() ? damage.stats : null);
  const sheet = $derived((stats?.base ?? stats?.sheet ?? null) as StatSheet | null);

  let clock = $state(Date.now() / 1000);
  onMount(() => {
    const timer = setInterval(() => (clock = Date.now() / 1000), 30_000);
    return () => clearInterval(timer);
  });
  const readAgo = $derived(stats?.readAt != null ? formatAgo(clock - stats.readAt) : null);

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
    <span class="portrait" use:tip={lookAgo ? `Look as of ${lookAgo}` : undefined}>
      {#if look}<LookPicture {look} size={104} />{:else}<span class="blank" aria-hidden="true"></span>{/if}
    </span>
    <div class="text">
      <h2 class="name">{name ?? "Unknown character"}</h2>
      <div class="line">
        <span class="lv tabular" class:stale={levelSeen != null}>
          <small>Lv</small>{level ?? "—"}
        </span>
        {#if job}<span class="job" class:stale={jobSeen != null}>{job}</span>{/if}
      </div>
      {#if levelSeen != null}<span class="seen">Last seen {ago(levelSeen)}</span>{/if}
      {#if mesos != null}
        <span class="mesos tabular"><i aria-hidden="true"></i>{formatNumber(mesos)} mesos{#if mesosNote}<span class="seen">{mesosNote}</span>{/if}</span>
      {/if}
      {#if hint}<span class="seen hint">{hint}</span>{/if}
    </div>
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
    <p class="when">
      {#if readAgo}As of the last Character Stat read, {readAgo}.{:else}Not read yet: open your Character Stat window in game.{/if}
    </p>
  </div>
</section>

<style>
  .head {
    display: grid;
    grid-template-columns: minmax(260px, auto) minmax(0, 1fr);
    gap: var(--space-6);
    align-items: center;
    padding: var(--space-5);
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
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
  }

  .portrait {
    display: grid;
    flex: none;
    place-items: end center;
    width: 120px;
    height: 120px;
    overflow: hidden;
    border-radius: var(--radius-lg);
    background: var(--surface-2);
  }

  .blank {
    width: 40px;
    height: 56px;
    margin-bottom: var(--space-3);
    border-radius: 50% 50% 8px 8px;
    background: var(--surface-3);
  }

  .text {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .name {
    margin: 0;
    overflow-wrap: anywhere;
    font-family: var(--font-display);
    font-size: var(--text-2xl);
    font-weight: var(--weight-strong);
    line-height: 1.15;
  }

  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
  }

  .lv {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
  }

  .lv small {
    margin-right: 3px;
    font-size: var(--text-xs);
    font-weight: var(--weight-body);
    color: var(--muted);
  }

  .job {
    padding: 1px var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--accent-soft);
    font-size: var(--text-md);
  }

  /* Remembered from an earlier read, not read now. */
  .stale {
    opacity: 0.65;
  }

  .seen {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .mesos {
    display: inline-flex;
    flex-wrap: wrap;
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
    padding: var(--space-3) var(--space-1);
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

  .when {
    margin: var(--space-2) 0 0;
    color: var(--faint);
    font-size: var(--text-xs);
  }
</style>
