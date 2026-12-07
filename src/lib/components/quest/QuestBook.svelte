<script lang="ts">
  // The Quests page's "All quests": every quest in the data, by region, with where each stands for
  // the character; the region nearest them first. Quests the data chains together fold into one
  // questline row that opens, showing how far along it is and the quest you're on; a switch in the
  // filters shows them flat. A search, and "Can take" sorted by distance, EXP or level, list the
  // quests flat in that order. Picking a quest opens it beside the list.
  // What the game's Quest window showed is only true as of the last look, which the card says.
  import type { Snippet } from "svelte";
  import { Check, ChevronDown, ChevronRight, CircleCheck, CircleDot, Info, Lock, Undo2 } from "@lucide/svelte";

  import Card from "../Card.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import { backend } from "$lib/api";
  import { can } from "$lib/platform";
  import { formatAgo, formatCompact } from "$lib/format";
  import { hasLog, look, questLog, watchQuestLog } from "$lib/questlog.svelte";
  import { tip } from "$lib/tip.svelte";
  import { questLines } from "$lib/quests.svelte";
  import { currentStep, helperCounts, isReady, lineSteps, type Count } from "./questbook";
  import type { QuestReading, QuestTab, Stand, WholeLog, WholeQuest } from "$lib/types";

  let {
    whole,
    helper = null,
    selected = null,
    onpick,
    found = null,
    searching = false,
    region = null,
    repeat = null,
    tools,
    below,
  }: {
    whole: WholeLog | null;
    /** What the Quest Helper shows now: its counts are the freshest. */
    helper?: QuestReading | null;
    /** The quest open beside the list. */
    selected?: number | null;
    onpick: (id: number) => void;
    /** A search's matches by id, best first; null while nothing is searched for. */
    found?: number[] | null;
    searching?: boolean;
    /** The filters' region and repeat. */
    region?: string | null;
    repeat?: string | null;
    /** More controls at the end of the chips' row, and what they open under it: the filters. */
    tools?: Snippet;
    below?: Snippet;
  } = $props();

  watchQuestLog();

  type Filter = "all" | "inProgress" | "canTake" | "notYet" | "done";
  const FILTER_KEY = "leafline.quests.whole";
  const GROUP: Record<Stand, Filter> = {
    ready: "inProgress",
    inProgress: "inProgress",
    canTake: "canTake",
    notYet: "notYet",
    done: "done",
    gone: "done",
  };
  const LABEL: Record<Filter, string> = {
    all: "All",
    inProgress: "In progress",
    canTake: "Can take",
    notYet: "Not yet",
    done: "Done",
  };
  const STAND_LABEL: Record<Stand, string> = {
    ready: "Ready to hand in",
    inProgress: "In progress",
    canTake: "Can take",
    notYet: "Not yet",
    done: "Done",
    gone: "Handed in or dropped",
  };
  const TABS: { tab: QuestTab; label: string }[] = [
    { tab: "available", label: "Available" },
    { tab: "inProgress", label: "In Progress" },
    { tab: "completed", label: "Completed" },
  ];

  function stored<T extends string>(key: string, ok: (v: string) => boolean, fallback: T): T {
    try {
      const saved = localStorage.getItem(key);
      if (saved != null && ok(saved)) return saved as T;
    } catch {
      // A convenience only.
    }
    return fallback;
  }
  function keep(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // A convenience only.
    }
  }

  let filter = $state<Filter>(stored(FILTER_KEY, (v) => v in LABEL, "all"));
  function setFilter(next: Filter) {
    filter = next;
    keep(FILTER_KEY, next);
  }
  /** Citizenship quests are many and rarely what you're after, so the list leaves them out until asked. */
  const CITIZEN_KEY = "leafline.quests.citizenship";
  let showCitizenship = $state(stored<string>(CITIZEN_KEY, (v) => v === "1" || v === "0", "0") === "1");
  function setCitizenship(next: boolean) {
    showCitizenship = next;
    keep(CITIZEN_KEY, next ? "1" : "0");
  }
  /** Questlines fold into one row each, unless the filters show every quest flat. */
  const grouped = $derived(questLines.on);

  type Sort = "near" | "exp" | "level" | "region";
  const SORT_KEY = "leafline.quests.canTakeSort";
  const SORT_LABEL: Record<Sort, string> = { near: "Nearest", exp: "Most EXP", level: "Level", region: "By region" };
  let sortSaved = $state<Sort>(stored(SORT_KEY, (v) => v in SORT_LABEL, "near"));
  function setSort(next: Sort) {
    sortSaved = next;
    keep(SORT_KEY, next);
  }

  /** The regions and quests the filters leave. */
  const filtered = $derived(
    (whole?.regions ?? [])
      .filter((r) => !region || r.region === region)
      .map((r) => ({ ...r, quests: r.quests.filter((q) => !repeat || q.repeat === repeat) })),
  );
  const all = $derived(filtered.flatMap((r) => r.quests));
  const regionOf = $derived(new Map(filtered.flatMap((r) => r.quests.map((q) => [q, r.region] as const))));
  /** The player's map is known, so "Nearest" means something. */
  const placed = $derived(all.some((q) => q.giverHops != null));
  const sort = $derived<Sort>(sortSaved === "near" && !placed ? "level" : sortSaved);
  const sortOptions = $derived(
    (Object.keys(SORT_LABEL) as Sort[]).filter((id) => id !== "near" || placed).map((id) => ({ id, label: SORT_LABEL[id] })),
  );
  /** A search's matches, best first. */
  const matches = $derived.by(() => {
    if (!found) return null;
    const byId = new Map(all.filter((q) => q.questId != null).map((q) => [q.questId!, q]));
    return found.map((id) => byId.get(id)).filter((q): q is WholeQuest => !!q);
  });
  /** The Quest Helper's counts for a quest, by its title. */
  const counts = (q: WholeQuest): Count[] => helperCounts(helper, q) ?? q.counters;
  /** Ready by the Quest Window, or by the Quest Helper's counts now. */
  const ready = (q: WholeQuest) => isReady(q, helper);
  const standOf = (q: WholeQuest): Stand => (q.stand === "inProgress" && ready(q) ? "ready" : q.stand);

  /** The chips count a search's own matches while there is one. */
  const tally = $derived.by(() => {
    const n: Record<Filter, number> = { all: 0, inProgress: 0, canTake: 0, notYet: 0, done: 0 };
    for (const q of matches ?? all) {
      n.all += 1;
      n[GROUP[standOf(q)]] += 1;
    }
    return n;
  });
  const options = $derived((Object.keys(LABEL) as Filter[]).map((id) => ({ id, label: `${LABEL[id]} ${tally[id].toLocaleString()}` })));
  const passes = (q: WholeQuest) => filter === "all" || GROUP[standOf(q)] === filter;

  /** The quests listed flat, in order: a search's matches, or what can be taken, sorted. */
  const flat = $derived.by((): WholeQuest[] | null => {
    if (matches) return matches.filter(passes);
    if (filter !== "canTake" || sort === "region") return null;
    const level = (q: WholeQuest) => q.levelMin ?? 0;
    const far = (q: WholeQuest) => q.giverHops ?? Number.MAX_SAFE_INTEGER;
    const by: Record<Exclude<Sort, "region">, (a: WholeQuest, b: WholeQuest) => number> = {
      near: (a, b) => far(a) - far(b) || level(b) - level(a),
      exp: (a, b) => b.exp - a.exp || far(a) - far(b),
      level: (a, b) => level(b) - level(a) || far(a) - far(b),
    };
    return all.filter(passes).sort(by[sort]);
  });
  const PAGE = 60;
  let shownFlat = $state(PAGE);
  $effect(() => {
    void found;
    void filter;
    void sort;
    shownFlat = PAGE;
  });
  const away = (hops: number) => (hops === 0 ? "On this map" : hops === 1 ? "1 map away" : `${hops} maps away`);

  /** In progress first, then what can be taken, what can't yet, and what's done. */
  const ORDER: Record<Stand, number> = { ready: 0, inProgress: 1, canTake: 2, notYet: 3, gone: 4, done: 5 };

  type Line = { head: number; name: string; steps: WholeQuest[]; shown: WholeQuest[]; current: WholeQuest | null; done: number; of: number };
  type Item = { kind: "quest"; q: WholeQuest } | { kind: "line"; line: Line };

  /** Each line once, in the region of its first step, with every step from any region. */
  const lines = $derived.by(() => {
    const out = new Map<number, { line: Line; home: string }>();
    if (!grouped) return out;
    for (const r of filtered)
      for (const q of r.quests) {
        if (!q.line) continue;
        let entry = out.get(q.line.head);
        if (!entry) {
          entry = { line: { head: q.line.head, name: q.line.name, steps: [], shown: [], current: null, done: 0, of: q.line.of }, home: r.region };
          out.set(q.line.head, entry);
        }
        if (q.line.step === 1) entry.home = r.region;
        entry.line.steps.push(q);
      }
    for (const { line } of out.values()) {
      line.steps = lineSteps(line.steps);
      line.shown = line.steps.filter(passes);
      line.current = currentStep(line.steps, helper);
      line.done = line.steps.filter((q) => q.line!.step > 0 && (q.stand === "done" || q.stand === "gone")).length;
    }
    return out;
  });

  /** The step a line's row names: where you are, or under a filter the first step that passes it.
   *  Done keeps where you are, so a line only partly done isn't ticked. */
  const pill = (line: Line) =>
    filter === "all" || filter === "done" || (line.current && passes(line.current)) ? line.current : (line.shown[0] ?? null);
  const PILL: Record<Stand, string> = { ready: "On", inProgress: "On", canTake: "Next", notYet: "Later", done: "Done", gone: "Done" };
  const itemOrder = (item: Item) => {
    if (item.kind === "quest") return ORDER[standOf(item.q)];
    const step = pill(item.line);
    return step ? ORDER[standOf(step)] : ORDER.done;
  };
  /** Regions in the order the game's Quest window lists them: Event, the job, Citizenship and
   *  Crafting, then the towns by name. */
  const GAME_ORDER: Record<string, number> = { Event: 0, Beginner: 1, Warrior: 1, Magician: 1, Bowman: 1, Thief: 1, Pirate: 1, Crafting: 3, Citizenship: 5 };
  const gameOrder = (a: string, b: string) => (GAME_ORDER[a] ?? 4) - (GAME_ORDER[b] ?? 4) || a.localeCompare(b);
  /** The fewest maps to any giver in a region: the smallest is the region you're in or next to. */
  const nearness = (quests: WholeQuest[]) => Math.min(Number.MAX_SAFE_INTEGER, ...quests.map((q) => q.giverHops ?? Number.MAX_SAFE_INTEGER));
  const everyRegion = $derived.by(() => {
    const listed = filtered
      .map((r) => {
        const items: Item[] = [];
        for (const q of r.quests) if (!(q.line && lines.has(q.line.head)) && passes(q)) items.push({ kind: "quest", q });
        for (const { line, home } of lines.values()) if (home === r.region && line.shown.length) items.push({ kind: "line", line });
        items.sort((a, b) => itemOrder(a) - itemOrder(b));
        const active = r.quests.filter((q) => GROUP[standOf(q)] === "inProgress").length;
        // Under All, what's finished folds away under its own link, so the open quests read first.
        const fold = filter === "all";
        const settled = fold ? items.filter((i) => itemOrder(i) >= ORDER.gone) : [];
        const open = fold ? items.filter((i) => itemOrder(i) < ORDER.gone) : items;
        return { ...r, items: open, settled, active, near: nearness(r.quests), here: false, tally: tallyRegion(r.region, r.quests) };
      })
      .filter((r) => r.items.length || r.settled.length)
      .sort((a, b) => gameOrder(a.region, b.region));
    const closest = Math.min(...listed.map((r) => r.near));
    // The nearest region starts open; of two as near, the one with more under way.
    const here = [...listed].sort((a, b) => b.active - a.active).find((r) => r.near === closest);
    if (here && closest !== Number.MAX_SAFE_INTEGER) here.here = true;
    return listed;
  });
  const citizenship = $derived(everyRegion.find((r) => r.region === "Citizenship"));
  const regions = $derived(showCitizenship ? everyRegion : everyRegion.filter((r) => r.region !== "Citizenship"));

  // How far through a region you are, the way the game's Completed tab counts with questlines on:
  // a line once, done when every step is; flat, every quest. Done is what the Quest window showed;
  // what Leafline only takes to be done (a later quest is) is counted apart. The filter doesn't
  // change it.
  const finished = (q: WholeQuest) => q.stand === "done" || q.stand === "gone";
  function tallyRegion(region: string, quests: WholeQuest[]) {
    const units: WholeQuest[][] = [];
    for (const q of quests) if (!(q.line && lines.has(q.line.head))) units.push([q]);
    for (const { line, home } of lines.values()) if (home === region) units.push(line.steps.filter((q) => q.questId != null));
    let done = 0;
    let likely = 0;
    for (const steps of units) {
      if (!steps.length || !steps.every(finished)) continue;
      if (steps.some((q) => !q.inferred)) done += 1;
      else likely += 1;
    }
    return { done, likely, total: units.length };
  }

  function tallyTip(r: { completedTab: number | null }, t: { done: number; likely: number; total: number }) {
    const what = grouped
      ? `${t.total} questlines and quests the quest data lists here; a questline counts once, as in the game's Completed tab.`
      : `${t.total} quests the quest data lists here, each counted.`;
    const likely = t.likely ? ` ${t.likely} more look done, since a later quest is, but the Quest window hasn't shown them done.` : "";
    const game =
      r.completedTab != null
        ? ` Your Completed tab showed ${r.completedTab} (it counts a questline once and a repeated quest each time).`
        : "";
    return `${t.done} done of ${what} The data may list quests Classic doesn't have.${likely}${game}`;
  }

  /** Regions and lines opened or closed by hand; the rest follow the filter and what's open. */
  let opened = $state<Record<string, boolean>>({});
  const regionOpen = (r: { region: string; active: number; here: boolean }) =>
    opened[`r:${r.region}`] ?? (filter !== "all" || r.active > 0 || r.here);
  const lineOpen = (line: Line) => opened[`l:${line.head}`] ?? line.steps.some((q) => q.questId != null && q.questId === selected);
  const holdsPick = (items: Item[]) =>
    selected != null && items.some((i) => (i.kind === "quest" ? i.q.questId === selected : i.line.steps.some((q) => q.questId === selected)));
  function toggle(key: string, now: boolean) {
    opened = { ...opened, [key]: !now };
  }

  const log = $derived(questLog.log);
  const lastLook = $derived(Math.max(0, ...(log?.looks ?? []).map((l) => l.seenAt)));
  /** The Quest window's tabs not yet scrolled through, by name. */
  const unseenTabs = $derived(TABS.filter(({ tab }) => !look(tab)?.wholeAt).map(({ label }) => label));
  const ago = (at: number) => formatAgo(Date.now() / 1000 - at);
  const repeatLabel = (r: string | null) => (r === "daily" ? "Daily" : r === "weekly" ? "Weekly" : r ? "Repeatable" : null);
  const key = (q: WholeQuest) => (q.questId != null ? `#${q.questId}` : `t:${q.title}`);
  const countLine = (list: Count[]) => list.map((c) => `${c.name} ${c.have}/${c.need}`).join(" · ");

  const HEDGE =
    "\"Can take\" goes by your level, job and earlier quests, and each quest's dates. Citizenship and crafting levels can't be read, so those quests show only once your quest log proves you have them. Your Available tab, scrolled to the end, settles the rest.";

  /** Forgetting the log can't be undone, so it asks first. */
  let forgetting = $state(false);
  async function forget() {
    forgetting = false;
    if (log?.character) await backend.forgetQuestLog(log.character);
  }
</script>

{#snippet icon(stand: Stand)}
  <span class="icon" aria-label={STAND_LABEL[stand]} use:tip={STAND_LABEL[stand]}>
    {#if stand === "done"}<Check size={12} strokeWidth={2.6} />
    {:else if stand === "ready"}<CircleCheck size={12} strokeWidth={2.4} />
    {:else if stand === "inProgress"}<CircleDot size={12} strokeWidth={2.4} />
    {:else if stand === "gone"}<Undo2 size={12} strokeWidth={2.4} />
    {:else if stand === "notYet"}<Lock size={11} strokeWidth={2.4} />
    {:else}<span class="bang">!</span>{/if}
  </span>
{/snippet}

{#snippet row(q: WholeQuest, inLine: boolean, inFlat: boolean = false)}
  {@const stand = standOf(q)}
  {@const repeat = repeatLabel(q.repeat)}
  {@const shown = stand === "inProgress" || stand === "ready" ? counts(q) : []}
  <li class="stand-{stand}" class:inferred={q.inferred} class:picked={q.questId != null && q.questId === selected}>
    {@render icon(stand)}
    <button class="pick" disabled={q.questId == null} aria-current={q.questId === selected || undefined} onclick={() => q.questId != null && onpick(q.questId)}>
      <span class="name">{#if inLine && q.line?.step}<span class="step tabular">{q.line.step}.</span>{/if}{q.title}</span>
      <span class="sub">
        {#if shown.length}<span class="counts tabular">{countLine(shown)}</span>{/if}
        {#if q.series && !inLine}<span>Listed as {q.series}</span>{/if}
        {#if q.notYet?.level != null}<span class="warn">Lv {q.notYet.level}</span>{/if}
        {#each q.notYet?.why ?? [] as why (why)}<span class="warn">{why}</span>{/each}
        {#if q.notYet?.after.length && !inLine}<span>After {q.notYet.after.map((b) => b.name).join(", ")}</span>{/if}
        {#if q.notYet?.notOfferedAt != null}<span>Not on your Available tab {ago(q.notYet.notOfferedAt)}</span>{/if}
        {#if q.inferred}<span>Probably done: a later quest is</span>{/if}
        {#if q.marked}<span>Your mark</span>{/if}
        {#if q.followed && stand !== "done"}<span class="good">Following</span>{/if}
        {#if q.questId == null && q.line}<span>The game's name for {q.line.name}</span>{:else if q.questId == null}<span>Not in the quest data</span>{/if}
        {#if q.levelMin != null && q.notYet?.level == null && stand !== "done"}<span>Lv {q.levelMin}</span>{/if}
        {#if q.giver && (stand === "canTake" || stand === "notYet") && !inLine}<span>From {q.giver}</span>{/if}
        {#if inFlat}
          <span>{regionOf.get(q)}</span>
          {#if q.giverHops != null && stand === "canTake"}<span>{away(q.giverHops)}</span>{/if}
          {#if q.exp && stand !== "done"}<span class="exp tabular">{formatCompact(q.exp)} EXP</span>{/if}
        {/if}
        {#if repeat}<span>{repeat}</span>{/if}
      </span>
    </button>
  </li>
{/snippet}

{#snippet entry(item: Item)}
                {#if item.kind === "quest"}
                  {@render row(item.q, false)}
                {:else}
                  {@const line = item.line}
                  {@const lopen = lineOpen(line)}
                  {@const cur = pill(line)}
                  {@const stand = cur ? standOf(cur) : "done"}
                  <li class="line stand-{stand}">
                    {@render icon(stand)}
                    <div class="line-body">
                      <button class="line-head" aria-expanded={lopen} onclick={() => toggle(`l:${line.head}`, lopen)}>
                        <span class="name">{line.name}</span>
                        <span class="line-count tabular">{line.done}<span class="faint">{` of ${line.of}`}</span></span>
                        {#if lopen}<ChevronDown size={13} />{:else}<ChevronRight size={13} />{/if}
                      </button>
                      {#if cur && cur.questId != null}
                        <button class="on-now" class:picked={cur.questId === selected} onclick={() => onpick(cur.questId!)}>
                          <span class="faint">{PILL[stand]}</span>
                          {cur.title}
                        </button>
                      {:else if !line.current}
                        <span class="sub">All done</span>
                      {/if}
                      {#if lopen}
                        <ul class="rows steps">
                          {#each line.shown as q (key(q))}{@render row(q, true)}{/each}
                        </ul>
                      {/if}
                    </div>
                  </li>
                {/if}
{/snippet}

<Card title="Every quest">
  {#snippet aside()}
    {#if lastLook}<span use:tip={"When the Quest window was last read"}>As of {ago(lastLook)}</span>{/if}
    {#if whole?.level != null}<span>Lv {whole.level}</span>{/if}
    <span class="help" use:tip={whole?.level == null ? `${HEDGE} Your level isn't read yet, so levels don't count against a quest.` : HEDGE}
      ><Info size={12} aria-label="How sure this is" /></span
    >
    {#if tools}<span class="tools">{@render tools()}</span>{/if}
  {/snippet}

  {#if !whole}
    <p class="lead">Loading the quest data…</p>
  {:else if !whole.regions.length}
    <p class="lead">Every quest shows here once the map data is downloaded.</p>
  {:else}
    <div class="bar-row">
      <div class="chips"><Segmented label="Which quests" size="sm" {options} value={filter} onchange={setFilter} /></div>
    </div>
    {@render below?.()}
    <!-- Only while something is still to be read: otherwise the list starts at the top. -->
    {#if !hasLog()}
      <p class="lead note">{can.liveReading ? "Open your Quest window in game" : "Share the game window and open your Quest window"}: keep it open with your mouse off it for a few seconds, and Leafline marks what you've done and what you're on.</p>
    {:else if unseenTabs.length}
      <p class="lead note">
        Scroll {unseenTabs.length > 1 ? `${unseenTabs.slice(0, -1).join(", ")} and ${unseenTabs.at(-1)}` : unseenTabs[0]} to the end in your Quest
        window to see every quest. Pause on each screenful with your mouse off the window while Leafline reads it.
      </p>
    {/if}

    {#if filter === "canTake" && !matches}
      <div class="sort">
        <span class="faint">Sort</span>
        <div class="chips"><Segmented label="Sort by" size="sm" options={sortOptions} value={sort} onchange={setSort} /></div>
      </div>
    {/if}

    {#if searching && !matches}
      <p class="lead">Searching…</p>
    {:else if flat}
      {#if matches}<p class="count tabular">{flat.length.toLocaleString()} {flat.length === 1 ? "quest" : "quests"}</p>{/if}
      {#if flat.length}
        <ul class="rows flat">
          {#each flat.slice(0, shownFlat) as q (key(q))}{@render row(q, false, true)}{/each}
        </ul>
        {#if flat.length > shownFlat}<button class="link" onclick={() => (shownFlat += PAGE)}>Show more</button>{/if}
      {:else if matches?.length}
        <p class="lead">None under {LABEL[filter]}. <button class="link" onclick={() => setFilter("all")}>Show all {matches.length}</button></p>
      {:else}
        <p class="lead">No quests match.</p>
      {/if}
    {:else}
      {#each regions as r (r.region)}
        {@const open = regionOpen(r)}
        {@const t = r.tally}
        <section>
          <button class="region" aria-expanded={open} onclick={() => toggle(`r:${r.region}`, open)}>
            {#if open}<ChevronDown size={13} />{:else}<ChevronRight size={13} />{/if}
            <span class="region-name">{r.region}</span>
            <span class="tabular done-count" use:tip={tallyTip(r, t)}>{t.done}<span class="faint">{` of ${t.total} done`}</span></span>
            <span class="bar"><span style:width="{t.total ? Math.min(100, (100 * t.done) / t.total) : 0}%"></span></span>
          </button>
          {#if open}
            <ul class="rows">
              {#each r.items as item (item.kind === "quest" ? key(item.q) : `l:${item.line.head}`)}{@render entry(item)}{/each}
              {#if r.settled.length}
                {@const dopen = opened[`d:${r.region}`] ?? holdsPick(r.settled)}
                <li class="fold">
                  <button class="link" aria-expanded={dopen} onclick={() => toggle(`d:${r.region}`, dopen)}>
                    {dopen ? "Hide" : "Show"} {r.settled.length} done
                  </button>
                </li>
                {#if dopen}
                  {#each r.settled as item (item.kind === "quest" ? key(item.q) : `l:${item.line.head}`)}{@render entry(item)}{/each}
                {/if}
              {/if}
            </ul>
          {/if}
        </section>
      {:else}
        <p class="lead">No quests here.</p>
      {/each}
      {#if citizenship}
        <p class="lead">
          <button class="link" onclick={() => setCitizenship(!showCitizenship)}>
            {showCitizenship ? "Hide" : "Show"} Citizenship quests ({citizenship.items.length + citizenship.settled.length})
          </button>
        </p>
      {/if}
    {/if}

    {#if hasLog()}
      <div class="foot">
        {#if forgetting}
          <span>Forget everything read from {log?.character ? `${log.character}'s` : "your"} Quest window? This can't be undone.</span>
          <button class="btn sm danger" onclick={forget}>Forget</button>
          <button class="btn sm" onclick={() => (forgetting = false)}>Keep it</button>
        {:else}
          <button class="link" onclick={() => (forgetting = true)}>Forget this log</button>
        {/if}
      </div>
    {/if}
  {/if}
</Card>

<style>
  .lead {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .lead.note {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .help {
    display: inline-flex;
    margin-left: var(--space-1);
    color: var(--faint);
    vertical-align: -1px;
    cursor: help;
  }

  .bar-row,
  .sort {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }

  .sort {
    font-size: var(--text-xs);
  }

  /* The chips scroll sideways when the list is narrower than them (a phone). */
  /* Close-set, so the five fit one row beside an open quest; they wrap rather than hide. */
  .chips {
    min-width: 0;
  }

  .chips :global(.seg) {
    flex-shrink: 1;
    max-width: 100%;
    gap: var(--space-1);
  }

  .chips :global(.seg button) {
    padding-inline: var(--space-1-5);
  }

  .tools {
    display: inline-flex;
    flex: none;
    gap: var(--space-1);
  }

  .count {
    margin: 0 0 var(--space-1);
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .rows.flat {
    padding-left: 0;
  }

  .exp {
    color: var(--exp-text);
  }

  section + section {
    border-top: 1px solid var(--border);
  }

  .region {
    display: grid;
    grid-template-columns: auto 1fr auto 64px;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    padding: var(--space-2-5, 10px) 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-lg);
    text-align: left;
    cursor: pointer;
  }

  .region:hover .region-name,
  .region:focus-visible .region-name {
    text-decoration: underline;
    text-decoration-color: var(--border-strong);
  }

  .region:focus-visible {
    outline: none;
  }

  .region-name {
    font-family: var(--font-display);
    font-weight: var(--weight-strong);
  }

  .done-count,
  .line-count {
    font-size: var(--text-xs);
  }

  .done-count {
    cursor: help;
  }

  /* Only taken to be done: a later quest is. */
  li.inferred > .icon {
    opacity: 0.55;
  }

  .bar {
    display: block;
    height: 4px;
    border-radius: var(--radius-pill);
    background: var(--surface-3);
    overflow: hidden;
  }

  .bar span {
    display: block;
    height: 100%;
    background: var(--good);
  }

  .rows {
    display: grid;
    gap: var(--space-1);
    margin: 0 0 var(--space-3);
    padding: 0 0 0 19px;
    list-style: none;
  }

  .rows.steps {
    gap: 0;
    margin: var(--space-1) 0 0;
    padding: 0;
  }

  .rows li {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr);
    gap: var(--space-1-5);
    padding: var(--space-1) var(--space-1-5);
    border-radius: var(--radius-sm);
  }

  .rows li.picked,
  .ready li.picked {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }

  .pick {
    display: grid;
    gap: 1px;
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .pick:disabled {
    cursor: default;
  }

  .pick:not(:disabled):hover .name,
  .pick:focus-visible .name,
  .pick.name:hover,
  .pick.name:focus-visible {
    text-decoration: underline;
    text-decoration-color: var(--border-strong);
    outline: none;
  }

  .icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 18px;
    color: var(--faint);
  }

  .stand-done > .icon,
  .stand-ready > .icon {
    color: var(--good);
  }

  .stand-inProgress > .icon {
    color: var(--accent-text);
  }

  .stand-canTake > .icon {
    color: var(--warn);
  }

  .bang {
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .name {
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .stand-done > .pick .name,
  .stand-gone > .pick .name {
    color: var(--muted);
    font-weight: var(--weight-body);
  }

  .step {
    margin-right: var(--space-1);
    color: var(--faint);
    font-weight: var(--weight-body);
  }

  .sub {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-2);
    margin-top: 1px;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  /* "Show 3 done": a quiet link where the finished quests fold away. */
  .rows li.fold {
    display: block;
    padding: var(--space-0-5) var(--space-1-5) var(--space-0-5) calc(16px + var(--space-3));
    font-size: var(--text-xs);
  }

  .sub:empty {
    display: none;
  }

  .counts {
    color: var(--text);
  }

  .line-body {
    min-width: 0;
  }

  .line-head {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    width: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .line-head .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .line-head:hover .name,
  .line-head:focus-visible .name {
    text-decoration: underline;
    text-decoration-color: var(--border-strong);
    outline: none;
  }

  .line-head :global(svg) {
    flex: none;
    margin-left: auto;
    color: var(--faint);
  }

  .on-now {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0 var(--space-1);
    max-width: 100%;
    margin-top: 2px;
    padding: 1px var(--space-2);
    border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    text-align: left;
    cursor: pointer;
  }

  .on-now:hover,
  .on-now:focus-visible,
  .on-now.picked {
    background: color-mix(in srgb, var(--accent) 22%, transparent);
    outline: none;
  }

  .on-now .faint {
    font-weight: var(--weight-body);
  }

  .warn {
    color: var(--warn);
  }

  .good {
    color: var(--good);
  }

  .faint {
    color: var(--faint);
  }

  .foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin: var(--space-2) 0 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--muted);
    font: inherit;
    text-decoration: underline;
    text-decoration-color: var(--border-strong);
    cursor: pointer;
  }

  .link:hover {
    color: var(--text);
  }
</style>
