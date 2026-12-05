<script lang="ts">
  // Today so far, for the character on screen: play time, EXP, mesos and items picked up across
  // today's sessions in the Training log, plus the one running now. A running session is saved as
  // it goes, so its own row (the same start) is left out of the log's part rather than counted twice.
  import { CalendarDays } from "@lucide/svelte";

  import { formatCompact, formatNumber, formatSpan } from "$lib/format";
  import { history, watchHistory } from "$lib/history.svelte";
  import { shownCharacter } from "$lib/profile.svelte";
  import { live } from "$lib/readings.svelte";
  import type { LootItem } from "$lib/types";
  import TitledCard from "$lib/ui/TitledCard.svelte";

  let {
    ongo,
    keep = false,
  }: {
    ongo?: () => void;
    /** On a board, the card keeps its place before there is anything for today. */
    keep?: boolean;
  } = $props();

  watchHistory();
  const who = $derived(shownCharacter());
  const session = $derived(who.onScreen ? live.session : null);

  const count = (items: LootItem[] | undefined) => (items ?? []).reduce((sum, i) => sum + i.count, 0);
  const sameDay = (unix: number | null) => unix != null && new Date(unix * 1000).toDateString() === new Date().toDateString();

  const today = $derived.by(() => {
    const name = who.name?.toLowerCase() ?? null;
    const saved = (history.value?.sessions ?? []).filter(
      (s) =>
        sameDay(s.startedAt) &&
        (name == null || s.character == null || s.character.toLowerCase() === name) &&
        !(session?.startedAt != null && s.startedAt === session.startedAt),
    );
    const sum = { seconds: 0, exp: 0, mesos: 0, pickups: 0, sessions: saved.length, running: false };
    for (const s of saved) {
      sum.seconds += s.activeSeconds;
      sum.exp += Math.max(0, s.expGained);
      sum.mesos += s.mesosGained;
      sum.pickups += count(s.loot?.items);
    }
    if (session && session.activeSeconds > 0 && sameDay(session.startedAt)) {
      sum.sessions += 1;
      sum.running = true;
      sum.seconds += session.activeSeconds;
      sum.exp += Math.max(0, session.expGained);
      sum.mesos += session.mesosGained;
      sum.pickups += count(session.loot?.items);
    }
    return sum;
  });

  const big = (n: number) => (Math.abs(n) >= 1e5 ? formatCompact(n) : formatNumber(Math.round(n)));
</script>

{#if today.sessions > 0}
  <TitledCard title="Today" icon={CalendarDays} more={ongo ? "Training log" : undefined} onmore={ongo}>
    <dl>
      <div><dt>Play</dt><dd>{formatSpan(today.seconds)}</dd></div>
      <div><dt>EXP</dt><dd>+{big(today.exp)}</dd></div>
      <div><dt>Mesos</dt><dd>{today.mesos >= 0 ? "+" : ""}{big(today.mesos)}</dd></div>
      <div><dt>Items</dt><dd>{formatNumber(today.pickups)}</dd></div>
    </dl>
    <p>{today.sessions === 1 ? "1 session" : `${today.sessions} sessions`}{today.running ? ", this one included" : ""}</p>
  </TitledCard>
{:else if keep}
  <TitledCard title="Today" icon={CalendarDays} more={ongo ? "Training log" : undefined} onmore={ongo}>
    <p>Nothing played yet today. Sessions add up here.</p>
  </TitledCard>
{/if}

<style>
  dl {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-2);
    margin: 0;
  }
  dl div {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  dt {
    color: var(--muted);
    font-size: 0.86em;
  }
  dd {
    margin: 0;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
  }
  p {
    margin: var(--space-2) 0 0;
    color: var(--muted);
    font-size: 0.86em;
  }
</style>
