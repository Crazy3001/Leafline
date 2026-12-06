<script lang="ts">
  // The desk view's quest card on Now: the quests the Quest Helper tracks that still have something
  // to do, then those followed by hand, each with its first step and how far along it is. Finished
  // ones are Next up's to say.
  import ReadMark from "$lib/ui/ReadMark.svelte";
  import { flash } from "$lib/flash";
  import { Flag } from "@lucide/svelte";

  import { objectiveProgress, questTitle } from "$lib/format";
  import { questDone } from "$lib/nextup.svelte";
  import { ago, watchProfile } from "$lib/profile.svelte";
  import { fold, logged, watchQuestLog } from "$lib/questlog.svelte";
  import { followedQuests, watchQuests } from "$lib/quests.svelte";
  import { live, readingStopped } from "$lib/readings.svelte";
  import TitledCard from "$lib/ui/TitledCard.svelte";

  let { ongo }: { ongo: () => void } = $props();

  watchProfile();
  watchQuests();
  watchQuestLog();

  const SHOWN = 4;
  const tracked = $derived((live.analysis?.quest?.quests ?? []).filter((q) => q.title));
  const open = $derived(tracked.filter((q) => !questDone(q.objectives)));
  const stopped = $derived(readingStopped() && live.analysis != null);

  type Row = { key: string; title: string; tag: string | null; line: string; current?: number; required?: number; done: number };

  /** Followed quests the Quest Helper doesn't show, with the counts the quest log last had. */
  const followed = $derived(
    followedQuests()
      .filter((f) => !tracked.some((q) => fold(q.title) === fold(f.name)))
      .map((f): Row => {
        const left = logged(f.id)?.counters.find((c) => c.have < c.need);
        return {
          key: `followed ${f.id}`,
          title: f.name,
          tag: "Followed",
          line: left ? left.name : "Where to go is on the Quests page",
          current: left?.have,
          required: left?.need,
          done: left ? left.have / left.need : 0,
        };
      }),
  );

  const helperRows = $derived(
    open.map((q): Row => {
      const next = q.objectives.find((o) => !o.unread && objectiveProgress(o) < 1) ?? q.objectives.find((o) => o.unread);
      const t = questTitle(q.title);
      return {
        key: q.title,
        title: t.name,
        tag: t.tag,
        line: next ? next.target : "Counts not read yet",
        current: next && !next.unread ? next.current : undefined,
        required: next && !next.unread ? next.required : undefined,
        done: next && !next.unread ? objectiveProgress(next) : 0,
      };
    }),
  );
  const listed = $derived([...helperRows, ...followed]);
  const rows = $derived(listed.slice(0, SHOWN));
</script>

<TitledCard title="Tracked quests" tone="rose" icon={Flag} more="Quest list" onmore={ongo}>
  {#snippet mark()}<ReadMark part="questHelper" compact />{/snippet}
  {#if rows.length}
    {#if stopped}<p class="asof">Not reading now: counts as last read{live.readAt != null ? ` ${ago(live.readAt)}` : ""}.</p>{/if}
    <ul class="rows" class:stopped>
      {#each rows as r (r.key)}
        <li>
          <div class="top">
            <span class="name">{r.title}</span>
            {#if r.tag}<span class="badge">{r.tag}</span>{/if}
            {#if r.current != null}<span class="count num" use:flash={[r.key, r.current]}>{r.current}<span class="of"> / {r.required}</span></span>{/if}
          </div>
          <div class="line">{r.line}</div>
          {#if r.current != null}
            <div class="bar" aria-hidden="true"><span style:width="{r.done * 100}%"></span></div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if listed.length > rows.length}<button class="rest" onclick={ongo}>{listed.length - rows.length} more</button>{/if}
  {:else if tracked.length}
    <p class="empty">Every tracked quest is ready to hand in.</p>
  {:else}
    <p class="empty">No quests tracked. Open the Quest Helper in game, or follow a quest from the Quests page.</p>
  {/if}
</TitledCard>

<style>
  .rows {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    padding: var(--space-3);
  }

  :global(:where(html:not([data-theme^="website-"]))) li {
    border-radius: var(--radius);
    background: var(--surface-2);
  }

  :global(:where(html[data-theme^="website-"])) li {
    padding: 3px 0 9px;
    border-bottom: 1px solid var(--border);
  }

  :global(:where(html[data-theme^="website-"])) li:last-child {
    border: 0;
    padding-bottom: 0;
  }

  .top {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  .name {
    min-width: 0;
    overflow: hidden;
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
  }

  :global(:where(html:not([data-theme^="website-"]))) .name {
    white-space: nowrap;
  }

  :global(:where(html[data-theme^="website-"])) .name {
    overflow-wrap: anywhere;
  }

  .count {
    margin-left: auto;
    flex: none;
    font-weight: var(--weight-strong);
  }

  .of {
    color: var(--faint);
    font-weight: var(--weight-body);
  }

  .line {
    margin-top: var(--space-0-5);
    overflow: hidden;
    color: var(--muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
  }

  :global(:where(html:not([data-theme^="website-"]))) .line {
    white-space: nowrap;
  }

  :global(:where(html[data-theme^="website-"])) .line {
    overflow-wrap: anywhere;
  }

  .bar {
    height: 6px;
    margin-top: var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--track);
    overflow: hidden;
  }

  :global(:where(html[data-theme^="website-"])) .bar {
    width: min(110px, 40%);
    margin-left: auto;
    height: 5px;
  }

  .bar span {
    display: block;
    height: 100%;
    border-radius: var(--radius-pill);
    background: var(--ref-item);
  }

  :global(:where(html[data-theme^="website-"])) .bar span {
    background: var(--exp);
  }

  .asof {
    margin: 0;
    color: var(--warn);
    font-size: var(--text-xs);
  }

  .stopped {
    opacity: 0.7;
  }

  .rest {
    align-self: flex-start;
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: var(--text-xs);
    text-decoration: underline;
    cursor: pointer;
  }

  .empty {
    margin: 0;
    color: var(--muted);
  }
</style>
