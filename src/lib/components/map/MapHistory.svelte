<script lang="ts">
  // The player's own record on one map, from the saved sessions and the one running now: rates,
  // the best run, rates by level, the latest sessions, and items picked up. Sessions with under
  // ten minutes here are left out, and with nothing to show the section isn't there at all.
  import Ref from "$lib/components/Ref.svelte";
  import { characters } from "$lib/characters.svelte";
  import { formatCompact, formatDay, formatNumber, formatSpan, mapLabel } from "$lib/format";
  import { history, watchHistory } from "$lib/history.svelte";
  import { live } from "$lib/readings.svelte";
  import { longEnough, mapRecords, mapStats, partySizes } from "$lib/training";
  import type { LootItem, MapRef, SavedSession, SessionSummary } from "$lib/types";
  import Pic from "$lib/ui/Pic.svelte";
  import Section from "./Section.svelte";

  let { map, open = true, memory, anchor }: { map: MapRef; open?: boolean; memory?: string; anchor?: string } = $props();

  watchHistory();

  const SESSIONS_SHOWN = 5;
  const ITEMS_SHOWN = 8;

  const plain = (label: string) => label.replace(/\s+/g, " ").trim().toLowerCase();
  const wanted = $derived(plain(mapLabel(map)));
  const isHere = (label: string | null) => label != null && plain(label) === wanted;

  /** The session running now, in a saved one's shape. */
  function running(s: SessionSummary): SavedSession {
    return {
      id: -1,
      startedAt: s.startedAt,
      savedAt: s.updatedAt ?? s.startedAt ?? 0,
      activeSeconds: s.activeSeconds,
      character: s.name,
      potionCost: 0,
      lines: s.lines,
      loot: s.loot?.watched ? s.loot : null,
    } as SavedSession;
  }

  /** The character's sessions with enough play on this map, newest first, cut to this map. */
  const here = $derived.by(() => {
    const now = live.session && live.session.activeSeconds > 0 && characters.isActive(live.session.name) ? live.session : null;
    // A running session is saved as it goes, so its saved row is left out.
    const saved = characters
      .sessions(history.value?.sessions ?? [])
      .filter((s) => !(now?.startedAt != null && s.startedAt === now.startedAt));
    return (now ? [running(now), ...saved] : saved).flatMap((session) => {
      const lines = session.lines.filter((l) => !l.town && l.activeSeconds > 0 && isHere(l.map));
      const seconds = lines.reduce((sum, l) => sum + l.activeSeconds, 0);
      if (!longEnough({ activeSeconds: seconds })) return [];
      // The map's own label throughout, so spacing or case read differently still sums as one.
      const label = mapLabel(map);
      return [{ session, seconds, lines: lines.map((l) => ({ ...l, map: label })) }];
    });
  });

  const cut = $derived(here.map((h) => ({ ...h.session, lines: h.lines })));
  const record = $derived(mapRecords(cut)[0] ?? null);
  const best = $derived(mapStats(cut)[0]?.best ?? null);
  const levels = $derived(record?.rows.filter(longEnough) ?? []);

  const rate = (exp: number | null, percent: number | null) =>
    exp != null && exp > 0 ? formatCompact(exp) : percent != null ? `${percent.toFixed(1)}%` : "—";

  const recent = $derived(
    here.slice(0, SESSIONS_SHOWN).map(({ session, seconds, lines }) => {
      const one = mapRecords([{ ...session, lines }])[0];
      const known = lines.map((l) => l.level).filter((l): l is number => l != null);
      const low = Math.min(...known);
      const high = Math.max(...known);
      return {
        id: session.id,
        when: session.id === -1 ? "This session" : formatDay(session.startedAt ?? session.savedAt),
        level: known.length ? (low === high ? `Lv ${low}` : `Lv ${low}–${high}`) : "",
        seconds,
        exp: rate(one?.expPerHour ?? null, one?.percentPerHour ?? null),
        deaths: lines.reduce((sum, l) => sum + (l.deaths ?? 0), 0),
      };
    }),
  );

  // Sessions keep each item's count by map. Older ones kept totals only, so of those just a
  // session spent on this map alone can say its items were picked up here.
  const pickups = $derived.by(() => {
    const items = new Map<string, LootItem>();
    let sessions = 0;
    for (const { session } of here) {
      const loot = session.loot;
      if (!loot) continue;
      const alone = session.lines.every((l) => l.activeSeconds <= 0 || isHere(l.map));
      const found = loot.byMap?.length ? loot.byMap.filter((e) => isHere(e.map)) : alone ? loot.items : [];
      if (!found.length) continue;
      sessions += 1;
      for (const item of found) {
        const sum = items.get(item.name);
        if (sum) sum.count += item.count;
        else items.set(item.name, { id: item.id, name: item.name, count: item.count });
      }
    }
    return { sessions, items: [...items.values()].sort((a, b) => b.count - a.count) };
  });
</script>

{#if record}
  <Section title="Your play here" count={here.length} {open} {memory} {anchor}>
    {#snippet aside()}{#if characters.viewing}<span>{characters.viewing}</span>{/if}{/snippet}

    <dl class="totals">
      <div><dt>Time</dt><dd>{formatSpan(record.activeSeconds)}</dd></div>
      <div>
        <dt>{record.expPerHour == null ? "Level %" : "EXP"} / hr</dt>
        <dd>{rate(record.expPerHour, record.percentPerHour)}</dd>
      </div>
      <div><dt>Mesos / hr</dt><dd>{formatCompact(record.mesosPerHour)}</dd></div>
    </dl>
    {#if best && best.expPerHour > 0 && here.length > 1}
      <p class="line">
        Best: <strong>{formatCompact(best.expPerHour)} EXP/hr</strong>{best.level != null ? ` at Lv ${best.level}` : ""}{(best.party ?? 1) > 1 ? ` in a party of ${best.party}` : ""},
        {formatDay(best.at)}
      </p>
    {/if}
    {#if record.party}
      <p class="line">
        {#if record.solo}
          Solo {rate(record.solo.expPerHour, record.solo.percentPerHour)}/hr · parties of {partySizes(record.partySizes)}
          {rate(record.party.expPerHour, record.party.percentPerHour)}/hr
        {:else}
          All in parties of {partySizes(record.partySizes)}
        {/if}
      </p>
    {/if}

    {#if levels.length > 1}
      <h4>By level</h4>
      <table>
        <tbody>
          {#each levels as row (row.key)}
            <tr>
              <td>{row.level != null ? `Lv ${row.level}` : "Level unread"}{(row.party ?? 1) > 1 ? ` · party of ${row.party}` : ""}</td>
              <td>{formatSpan(row.activeSeconds)}</td>
              <td>{rate(row.expPerHour, row.percentPerHour)}<span class="unit">/hr</span></td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}

    <h4>Sessions</h4>
    <table>
      <tbody>
        {#each recent as s (s.id)}
          <tr>
            <td>{s.when}{#if s.level}<span class="unit">{" · "}{s.level}</span>{/if}{#if s.deaths}<span class="deaths">{" · "}{s.deaths === 1 ? "1 death" : `${s.deaths} deaths`}</span>{/if}</td>
            <td>{formatSpan(s.seconds)}</td>
            <td>{s.exp}<span class="unit">/hr</span></td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if here.length > recent.length}<p class="note">{here.length - recent.length} older in the Training log.</p>{/if}

    {#if pickups.items.length}
      <h4>Picked up here</h4>
      <ul>
        {#each pickups.items.slice(0, ITEMS_SHOWN) as item (item.name)}
          <li><Pic kind="item" id={item.id || null} name={item.name} size={20} /><Ref kind="item" name={item.name} icon={false} /><span class="unit">×{formatNumber(item.count)}</span></li>
        {/each}
      </ul>
      <p class="note">
        From {pickups.sessions === 1 ? "1 session" : `${pickups.sessions} sessions`} here{pickups.items.length > ITEMS_SHOWN ? `; ${pickups.items.length - ITEMS_SHOWN} more kinds not shown` : ""}.
      </p>
    {/if}
  </Section>
{/if}

<style>
  .totals {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
    margin: 0;
  }

  .totals div {
    padding: var(--space-2);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }

  dt {
    color: var(--muted);
    font-size: var(--text-xs);
  }

  dd {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
  }

  .line {
    margin: var(--space-1-5) 0 0;
    color: var(--muted);
    font-size: var(--text-md);
  }

  .line strong {
    color: var(--text);
    font-weight: var(--weight-strong);
  }

  h4 {
    margin: var(--space-3) 0 var(--space-0-5);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-md);
    font-variant-numeric: tabular-nums;
  }

  td {
    padding: var(--space-0-5) 0;
    border-top: 1px solid var(--border);
    text-align: right;
  }

  td:first-child {
    text-align: left;
  }

  td + td {
    padding-left: var(--space-2);
    white-space: nowrap;
  }

  .unit {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .deaths {
    color: var(--bad);
    font-size: var(--text-xs);
  }

  ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-md);
  }

  li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }

  .note {
    margin: var(--space-1) 0 0;
    color: var(--faint);
    font-size: var(--text-xs);
  }
</style>
