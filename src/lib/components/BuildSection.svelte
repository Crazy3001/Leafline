<script lang="ts">
  // The build plan's part of the Character tab: what the plan says at the character's level. It
  // moves on with the level, and catches up with what was really spent whenever the stat and
  // skill windows are read. The level itself is shown once, in the character's header above.
  import ReadMark from "$lib/ui/ReadMark.svelte";
  import { lastRead } from "$lib/gameReads.svelte";
  import { can } from "$lib/platform";
  import { clipped, tip } from "$lib/tip.svelte";
  import Pic from "$lib/ui/Pic.svelte";
  import Ref from "$lib/components/Ref.svelte";
  import { Check, ExternalLink, Pencil, Plus, RefreshCw, Search, X } from "@lucide/svelte";
  import { untrack, type Snippet } from "svelte";

  import AdvancementChecklist from "./AdvancementChecklist.svelte";
  import CharacterStats from "./CharacterStats.svelte";
  import CopyStats from "./item/CopyStats.svelte";
  import EquipmentPanel from "./item/EquipmentPanel.svelte";
  import ProgressCard from "./ProgressCard.svelte";
  import type { SheetExtra } from "$lib/sheet";
  import MapDataPanel from "./map/MapDataPanel.svelte";
  import { backend } from "$lib/api";
  import { STATS, buildState, statLabel, watchBuilds } from "$lib/builds.svelte";
  import { mapData, watchMapData } from "$lib/mapdata.svelte";
  import { gives, standardStat } from "$lib/items.svelte";
  import { openPlanner } from "$lib/nav.svelte";
  import { shownCharacter } from "$lib/profile.svelte";
  import { display, keyHint } from "$lib/settings.svelte";
  import type { BuildCatalog, BuildPlan, Fit, GearItem, GearPiece, ItemRecord, LevelStep, Outfit } from "$lib/types";
  import Segmented from "$lib/ui/Segmented.svelte";
  import StatValue from "$lib/ui/StatValue.svelte";

  let {
    level,
    character = null,
    glance = false,
    whole = false,
    extra,
  }: {
    /** Read from the HUD or the session. */
    level: number | null;
    character?: string | null;
    /** A pinned window's short form: this level's to-do and the next advancement, nothing to browse. */
    glance?: boolean;
    /** The desk view's Me page: what to do now and gear in a wide column, stats and skills beside. */
    whole?: boolean;
    /** The desk view's mesos and look hint, for the Stats card. */
    extra?: SheetExtra;
  } = $props();

  /** How many later levels with something to do are shown. */
  const COMING = 4;

  watchMapData();
  watchBuilds();

  const ready = $derived(mapData.status?.ready ?? false);

  let plan = $state<BuildPlan | null>(null);
  let loaded = $state(false);
  let error = $state<string | null>(null);

  const key = $derived(JSON.stringify([character, buildState.version, display.buildRules, ready]));

  // Follows the key alone: every live reading brings new objects with the same content.
  $effect(() => {
    const asked = key;
    if (!ready) {
      plan = null;
      return;
    }
    untrack(() => backend.activeBuild(character))
      .then((result) => {
        if (asked !== key) return;
        plan = result;
        error = null;
        loaded = true;
      })
      .catch((e) => {
        error = String(e);
        loaded = true;
      });
  });

  const steps = $derived(plan?.expansion.steps ?? []);
  /** The Character Stat window has been read, so the plan's stats start from the real ones. */
  const statsKnown = $derived(plan?.build.start.stats != null);
  /** What gear added to each stat when the window was last read. */
  const gearBonus = $derived(plan?.build.start.gearBonus ?? null);
  // Nothing read now: the level last seen, as Train uses, not the plan's first level.
  const at = $derived(level ?? shownCharacter().level.value ?? plan?.build.start.level ?? 0);
  const step = $derived(steps.findLast((s) => s.level <= at) ?? steps[0] ?? null);
  const hasWork = (s: LevelStep) => s.ap.length > 0 || s.sp.length > 0 || s.advance != null;
  const coming = $derived(steps.filter((s) => s.level > at && hasWork(s)).slice(0, COMING));
  const advance = $derived(steps.find((s) => s.level > at && s.advance));
  /** The timeline: the last couple of milestones behind, this level's step, and the next few with something to do. */
  const railSteps = $derived.by(() => {
    if (!step) return [];
    const behind = steps.filter((s) => s.level < step.level && hasWork(s)).slice(-2);
    const ahead = steps.filter((s) => s.level > step.level && hasWork(s)).slice(0, 6);
    return [...behind, step, ...ahead];
  });
  /** The next level that brings a gear goal within reach. */
  const nextGear = $derived(steps.find((s) => s.level > at && s.gear.length));
  /** The advancement the checklist is for: the next one, or this level's until the next level. */
  const nextAdvance = $derived(steps.find((s) => s.level >= at && s.advance));
  const warnings = $derived(plan?.expansion.problems.filter((p) => p.severity === "warning") ?? []);
  // The desk view's timeline: the level picked on it, else the next one with something to do.
  let pickedLevel = $state<number | null>(null);
  const shownStep = $derived(railSteps.find((s) => s.level === pickedLevel) ?? railSteps.find((s) => step && s.level > step.level) ?? null);
  /** The job advancement is this level's or the next one's: its checklist shows unasked. */
  const advanceSoon = $derived(nextAdvance != null && nextAdvance.level - at <= 1);
  const spTotal = (s: LevelStep) => s.sp.reduce((n, g) => n + g.to - g.from, 0);
  const apTotal = (s: LevelStep) => s.ap.reduce((n, g) => n + g.amount, 0);
  const past = $derived(level != null && steps.length > 0 && level > steps[steps.length - 1].level);

  // What to spend, the next job advancement and gear each get a view of their own, so the tab
  // stays short. The one last picked is remembered.
  type View = "plan" | "stats" | "advance" | "gear" | "skills";
  const VIEW_KEY = "leafline.build.view";
  let view = $state<View>(storedView());
  const canAdvance = $derived(!!nextAdvance?.advance && !!plan?.build.plan.job);
  const views = $derived([
    { id: "plan" as View, label: "Level up" },
    { id: "stats" as View, label: "Stats" },
    { id: "gear" as View, label: "Gear" },
    { id: "skills" as View, label: "Skills" },
    ...(canAdvance ? [{ id: "advance" as View, label: "Advance" }] : []),
  ]);

  // Gear, slot by slot: what is worn, the plan's next goal and a better pick. What is worn comes
  // from an item check, or from the search here for gear named rather than checked.
  const SEARCH_DELAY = 120;
  const FOUND_SHOWN = 6;
  let gearText = $state("");
  let gearFound = $state<GearItem[]>([]);
  /** The text the shown results answer, so "nothing found" waits for the answer. */
  let searched = $state("");
  let goalError = $state<string | null>(null);

  $effect(() => {
    const text = gearText;
    const job = plan?.build.plan.job ?? 0;
    if (text.trim().length < 2) {
      gearFound = [];
      searched = "";
      return;
    }
    const timer = setTimeout(() => {
      backend
        .searchGear(text, job)
        .then((found) => {
          if (text !== gearText) return;
          gearFound = found.slice(0, FOUND_SHOWN);
          searched = text;
        })
        .catch(() => {});
    }, SEARCH_DELAY);
    return () => clearTimeout(timer);
  });

  let outfit = $state<Outfit | null>(null);
  const outfitKey = $derived(plan ? JSON.stringify([plan.build.id, at, buildState.version, display.buildRules]) : null);

  // Follows the key alone, as the plan does.
  $effect(() => {
    const asked = outfitKey;
    const id = untrack(() => plan?.build.id);
    if (asked == null || id == null) {
      outfit = null;
      return;
    }
    untrack(() => backend.buildOutfit(id, at))
      .then((result) => {
        if (asked === outfitKey) outfit = result;
      })
      .catch(() => {});
  });

  const worn = $derived(new Set((plan?.build.start.pieces ?? []).map((p) => p.item)));

  /** The item data for the worn pieces, to say what their copies have gained or lost. */
  let wornRecords = $state<Map<number, ItemRecord>>(new Map());
  const wornIds = $derived(JSON.stringify([...new Set((plan?.build.start.pieces ?? []).map((p) => p.item).filter((id) => id != null))]));
  $effect(() => {
    const asked = wornIds;
    Promise.all((JSON.parse(asked) as number[]).map((id) => backend.itemRecord(id)))
      .then((found) => {
        if (asked === wornIds) wornRecords = new Map(found.filter((r) => r != null).map((r) => [r.id, r]));
      })
      .catch(() => {});
  });

  /** What the worn pieces add up to, stat by stat, beside what their items usually would. */
  const gearTotals = $derived.by(() => {
    const totals = new Map<string, { value: number; base: number | null }>();
    for (const piece of plan?.build.start.pieces ?? []) {
      const record = piece.item == null ? null : (wornRecords.get(piece.item) ?? null);
      for (const stat of piece.stats) {
        const sum = totals.get(stat.label) ?? { value: 0, base: 0 };
        const usual = standardStat(record, stat.label);
        totals.set(stat.label, { value: sum.value + stat.value, base: sum.base == null || usual == null ? null : sum.base + usual });
      }
    }
    const rank = (label: string) => (STAT_ORDER.indexOf(label) + 1 || STAT_ORDER.length + 1);
    return [...totals]
      .filter(([, t]) => t.value !== 0)
      .map(([label, t]) => ({ label, ...t }))
      .sort((a, b) => rank(a.label) - rank(b.label));
  });

  /** The order totals are listed in: your stats first, then attack, defence and the rest. */
  const STAT_ORDER = [
    "STR", "DEX", "INT", "LUK", "MaxHP", "MaxMP", "Weapon Attack", "Magic Attack", "Weapon Def.", "Magic Def.",
    "Accuracy", "Evasion", "Avoidability", "Crit. Rate", "Crit. Damage", "Speed", "Jump",
  ];

  /** How far up a slot's way the Me page lists before pointing to the editor. */
  const WAY_SHOWN = 5;

  /** Slot names as the game's equip window shows them. */
  const SLOT_NAMES: Record<string, string> = { Glove: "Gloves", Earring: "Earrings" };
  const slotName = (slot: string) => SLOT_NAMES[slot] ?? slot;

  async function wear(id: number) {
    try {
      await backend.wearItem(id, character);
      gearText = "";
      goalError = null;
    } catch (e) {
      goalError = String(e);
    }
  }

  /** Stats an equip's tooltip can show, as it spells them. */
  const STAT_LABELS = [
    "STR",
    "DEX",
    "INT",
    "LUK",
    "MaxHP",
    "MaxMP",
    "Weapon Attack",
    "Magic Attack",
    "Weapon Def.",
    "Magic Def.",
    "Accuracy",
    "Avoidability",
    "Speed",
    "Jump",
  ];

  /** A copy of the piece being put right; saved only on Save. */
  let editing = $state<GearPiece | null>(null);
  let editingName = "";

  function startEdit(piece: GearPiece) {
    editing = structuredClone($state.snapshot(piece));
    editingName = piece.name;
  }

  async function saveEdit() {
    if (!editing) return;
    const draft = $state.snapshot(editing);
    draft.name = draft.name.trim() || editingName;
    draft.stats = draft.stats.filter((s) => Number.isFinite(s.value));
    const whole = (n: number | null) => (n == null || !Number.isFinite(n) ? null : Math.max(0, Math.round(n)));
    draft.upgrades = whole(draft.upgrades);
    draft.slotsLeft = whole(draft.slotsLeft);
    try {
      // A new name is a different item: match it again, as an item check would.
      if (draft.name !== editingName) {
        const found = await backend.findItem(draft.name, draft.level);
        draft.item = found?.id ?? null;
        draft.slots = found?.upgradeSlots ?? null;
        if (found) draft.itemType = found.weaponType ?? found.slot ?? draft.itemType;
      }
      await backend.updatePiece(draft, character);
      editing = null;
      goalError = null;
    } catch (e) {
      goalError = String(e);
    }
  }

  async function removePiece(id: number) {
    try {
      await backend.removePiece(id, character);
      goalError = null;
    } catch (e) {
      goalError = String(e);
    }
  }

  async function setGoal(id: number, wanted: boolean) {
    try {
      await backend.setGearGoal(id, wanted, character);
      goalError = null;
    } catch (e) {
      goalError = String(e);
    }
  }
  // Skills: what the skill window last showed, what the plan wants by its end, and when the next point goes in.
  let catalog = $state<BuildCatalog | null>(null);
  // The desk view's Me page always shows the skills, whichever view the tab was last left on.
  $effect(() => {
    if (!ready || catalog || !(whole || shown === "skills")) return;
    backend.buildCatalog().then((c) => (catalog = c)).catch(() => {});
  });
  const skillRows = $derived.by(() => {
    const info = new Map((catalog?.skills ?? []).map((k) => [k.id, k]));
    const now = new Map((plan?.build.start.skills ?? []).map((k) => [k.skillId, k.level]));
    const goal = new Map((plan?.expansion.skills ?? []).map((k) => [k.skillId, k.level]));
    // Every skill of the job and the jobs before it, so skills not yet touched show too.
    const job = plan?.build.plan.job ?? 0;
    const path = new Set([0, Math.floor(job / 100) * 100, job]);
    const ids = new Set([...now.keys(), ...goal.keys(), ...(catalog?.skills ?? []).filter((k) => path.has(k.jobId)).map((k) => k.id)]);
    return [...ids]
      .map((id) => {
        const next = steps.find((st) => st.level > at && st.sp.some((g) => g.skillId === id));
        const gain = next?.sp.find((g) => g.skillId === id);
        const name = info.get(id)?.name ?? steps.flatMap((st) => st.sp).find((g) => g.skillId === id)?.name ?? `Skill ${id}`;
        return {
          id,
          name,
          level: now.get(id) ?? 0,
          goal: goal.get(id) ?? now.get(id) ?? 0,
          max: info.get(id)?.maxLevel ?? null,
          passive: info.get(id)?.passive ?? false,
          description: info.get(id)?.description ?? null,
          tier: info.get(id)?.jobTier ?? "",
          className: info.get(id)?.className ?? "",
          nextLevel: next?.level ?? null,
          nextGain: gain ? gain.to - gain.from : null,
        };
      })
      .sort((a, b) => a.id - b.id);
  });
  type SkillRow = (typeof skillRows)[number];
  const isMaxed = (k: SkillRow) => k.max != null && k.level >= k.max;
  const TIERS = ["2nd Job", "1st Job", "Beginner"];
  /** Where the 2nd job's points end: the 3rd job takes over. */
  const THIRD_JOB_LEVEL = 70;
  /** Skills by job, the latest job first, in the order the game's skill window lists them. */
  const skillGroups = $derived.by(() => {
    const tiers = [...new Set(skillRows.map((k) => k.tier))].sort((a, b) => {
      const rank = (t: string) => (TIERS.includes(t) ? TIERS.indexOf(t) : TIERS.length);
      return rank(a) - rank(b);
    });
    return tiers
      .map((tier) => {
        const rows = skillRows.filter((k) => k.tier === tier);
        const title = tier ? `${tier}${rows[0]?.className && tier !== "Beginner" ? ` · ${rows[0].className}` : ""}` : "Other";
        // The points a job gives over its whole span, or what its skills can take if that is less.
        const r = display.buildRules;
        const given =
          tier === "Beginner"
            ? (r.firstJobLevel - 1) * r.beginnerSpPerLevel
            : tier === "1st Job"
              ? (r.secondJobLevel - r.firstJobLevel) * r.spPerLevel + r.advancementSp
              : tier === "2nd Job"
                ? (THIRD_JOB_LEVEL - r.secondJobLevel) * r.spPerLevel + r.advancementSp
                : Infinity;
        const room = rows.reduce((n, k) => n + (k.max ?? k.level), 0);
        return { title, rows, spent: rows.reduce((n, k) => n + k.level, 0), total: Math.min(room, given) };
      })
      .filter((g) => g.rows.length);
  });
  const skillsRead = $derived((plan?.build.start.skills?.length ?? 0) > 0);
  const shown = $derived(view === "advance" && !canAdvance ? "plan" : view);

  function storedView(): View {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      return saved === "advance" || saved === "skills" || saved === "stats" ? saved : saved === "gear" || saved === "worn" ? "gear" : "plan";
    } catch {
      return "plan";
    }
  }

  /** What a gear line's level says on hover: what falls short, or that it can be worn. */
  function fitTitle(fit: Fit | null | undefined): string | undefined {
    if (!fit) return undefined;
    return fit.ok ? "You meet its requirements" : `Needs ${fit.short.join(", ")}`;
  }

  function pickView(next: View) {
    view = next;
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // A convenience only.
    }
  }
</script>

{#snippet wearing(row: Outfit["slots"][number], label = "Wearing")}
  {@const piece = row.wearing}
            {#if piece || !(row.suggested || row.next)}
            <div class="line">
              <span class="label">{label}</span>
              {#if piece}
                <Ref kind="item" id={piece.item} name={piece.name} class={piece.upgrades ? "upgraded" : ""}
                  >{piece.name}{#if piece.upgrades}{` (+${piece.upgrades})`}{/if}</Ref
                >
                <span class="end">
                  {#if piece.level != null}<span class="lv tabular" class:good={row.wearingFit?.ok} class:bad={row.wearingFit && !row.wearingFit.ok} use:tip={fitTitle(row.wearingFit)}
                      >{piece.level ? `Lv ${piece.level}` : "Any level"}</span
                    >{/if}
                  <button class="icon-btn xs remove" use:tip={"Edit"} aria-label="Edit {piece.name}" onclick={() => startEdit(piece)}
                    ><Pencil size={11} /></button
                  >
                  <button class="icon-btn xs remove" use:tip={"Take it off"} aria-label="Take off {piece.name}" onclick={() => removePiece(piece.id)}
                    ><X size={12} /></button
                  >
                </span>
              {:else}
                <span class="none">Not added</span>
              {/if}
            </div>
            {/if}
            {#if piece && editing?.id === piece.id}
              <div class="edit">
                <label class="edit-field">
                  <span>Name</span>
                  <input bind:value={editing.name} />
                </label>
                {#each editing.stats as stat, k}
                  <div class="stat-edit">
                    <select bind:value={stat.label} aria-label="Stat">
                      {#each STAT_LABELS as label (label)}<option>{label}</option>{/each}
                      {#if !STAT_LABELS.includes(stat.label)}<option>{stat.label}</option>{/if}
                    </select>
                    <input type="number" bind:value={stat.value} aria-label="{stat.label} value" />
                    <button class="icon-btn xs remove" aria-label="Remove {stat.label}" onclick={() => editing?.stats.splice(k, 1)}
                      ><X size={11} /></button
                    >
                  </div>
                {/each}
                <button class="link add-stat" onclick={() => editing?.stats.push({ label: "STR", value: 0 })}
                  ><Plus size={11} />Add a stat</button
                >
                <div class="edit-pair">
                  <label class="edit-field">
                    <span>Scrolled (+N)</span>
                    <input type="number" min="0" max="30" bind:value={editing.upgrades} />
                  </label>
                  <label class="edit-field">
                    <span>Slots left</span>
                    <input type="number" min="0" max="30" bind:value={editing.slotsLeft} />
                  </label>
                </div>
                <div class="edit-actions">
                  <button class="btn primary sm" onclick={saveEdit}>Save</button>
                  <button class="link" onclick={() => (editing = null)}>Cancel</button>
                </div>
              </div>
            {:else if piece}
              <div class="under"><CopyStats {piece} /></div>
            {/if}
{/snippet}

{#snippet putOn()}
    {#if goalError}<p class="goal-error">{goalError}</p>{/if}

    <label class="find">
      <Search size={13} />
      <input type="search" placeholder="Put on gear by name" aria-label="Find equipment you wear" bind:value={gearText} />
    </label>
    {#if gearFound.length}
      <ul class="found">
        {#each gearFound as item (item.id)}
          {@const on = worn.has(item.id)}
          <li>
            <button disabled={on} onclick={() => wear(item.id)}>
              <span class="found-name">{item.name}</span>
              <small>{slotName(item.slot)}{item.reqLevel ? ` · Lv ${item.reqLevel}` : ""}</small>
              {#if on}<Check size={12} />{:else}<Plus size={12} />{/if}
            </button>
          </li>
        {/each}
      </ul>
    {:else if gearText.trim().length >= 2 && searched === gearText}
      <p class="quiet-line">No equipment by that name for this job.</p>
    {/if}
{/snippet}

{#snippet skillsView()}
  <!-- Skills kept from before reads were noted have no date: no mark then, rather than "never". -->
  {#if (!skillsRead || lastRead("skills") != null)}<div class="skills-mark"><ReadMark part="skills" hint={!skillsRead} /></div>{/if}
  {#if !skillsRead}
    <p class="quiet-line">Not read yet. Open your Skill window in the game and Leafline reads it, or press Read stats.</p>
  {/if}
  {#each skillGroups as group (group.title)}
    <h4 class="sub skill-group">{group.title}<span class="count tabular">{skillsRead ? group.spent : "—"} / {group.total} points spent</span></h4>
    <ul class="skills" class:unread={!skillsRead}>
      {#each group.rows as skill (skill.id)}
        {@const max = skill.max ?? Math.max(skill.goal, skill.level, 1)}
        {@const done = isMaxed(skill)}
        <li class:done use:tip={skill.description ?? undefined}>
          <span class="skill-name"><Ref kind="skill" id={skill.id} name={skill.name} /></span>
          <span class="skill-level tabular">
            {#if done}<span class="max">MAX</span>{" "}{/if}<b>{skillsRead ? skill.level : "—"}</b><span class="faint"> / {max}</span>
          </span>
          <span class="bar" aria-hidden="true">
            <span class="planned" style="width: {(Math.min(skill.goal, max) / max) * 100}%"></span>
            <span class="have" style="width: {(Math.min(skill.level, max) / max) * 100}%"></span>
          </span>
          {#if skill.nextLevel != null && skill.nextGain != null}
            <span class="skill-next tabular">
              <b>Lv {skill.nextLevel}</b> +{skill.nextGain}{#if skill.goal > skill.level}<span class="faint"> · plan to {skill.goal}</span>{/if}
            </span>
          {:else if skill.goal > skill.level}
            <span class="skill-next tabular faint">plan to {skill.goal}</span>
          {/if}
        </li>
      {/each}
    </ul>
  {/each}
  {#if !skillRows.length}
    <p class="quiet-line">No skills read yet.</p>
  {/if}
{/snippet}

{#snippet todo(step: LevelStep)}
  <div class="now">
    <span class="at tabular">Lv {level ?? step.level}</span>
    <div class="todo">
      {#if past}
        <p class="quiet">Past the end of this plan (Lv {step.level}).</p>
      {:else if !hasWork(step)}
        <p class="quiet">Nothing to spend at this level.</p>
      {/if}
      {#if !past}
        {#if step.advance}<p class="advance">{step.advance}</p>{/if}
        {#each step.sp as gain (gain.skillId)}
          <p>
            <span class="tag">{gain.to - gain.from} SP</span><Ref kind="skill" id={gain.skillId} name={gain.name} />
            <span class="tabular dim">{gain.from} → {gain.to}</span>
          </p>
        {/each}
        {#each step.ap as gain (gain.stat)}
          <p><span class="tag">{gain.amount} AP</span>{statLabel(gain.stat)} <span class="tabular dim">to {gain.total}</span></p>
        {/each}
      {/if}
    </div>
  </div>
{/snippet}

<!-- What one level of the plan adds, then the total it makes: "Double Stab +3 (4)". -->
{#snippet gains(s: LevelStep)}
  {#if s.advance}<span class="advance">{s.advance}</span>{/if}
  {#each s.sp as gain (gain.skillId)}<span><Ref kind="skill" id={gain.skillId} name={gain.name} /> <span class="tabular">+{gain.to - gain.from}</span> <span class="total tabular">({gain.to})</span></span>{/each}
  {#each s.ap as gain (gain.stat)}<span>{statLabel(gain.stat)} <span class="tabular">+{gain.amount}</span> <span class="total tabular">({gain.total})</span></span>{/each}
{/snippet}

{#snippet warningList()}
  {#if warnings.length}
    <h4 class="warn-title">{warnings.length === 1 ? "1 thing to fix" : `${warnings.length} things to fix`}</h4>
    <ul class="warnings">
      {#each warnings.slice(0, 3) as problem (problem.message)}<li>{problem.message}</li>{/each}
    </ul>
    {#if warnings.length > 3}<button class="link" onclick={() => openPlanner()}>See all in the editor</button>{/if}
  {/if}
{/snippet}

<!-- One slot's gear: what you wear (which can be put right here), the plan's next goal, and the
     best you can wear now when it beats what you wear. -->
{#snippet slotRows(row: Outfit["slots"][number], withNext = true, shownAbove: number[] | null = null)}
  <!-- A piece read in game and shown above these rows isn't said again. The build's own piece, when
       it is another one, stays so it can be put right or taken off. -->
  {#if !shownAbove}{@render wearing(row)}{:else if row.wearing}{@render wearing(row, "In build")}{/if}

            {#if row.suggested && !shownAbove?.includes(row.suggested.id)}
              {@const pick = row.suggested}
              <div class="line">
                <span class="label">Suggested</span>
                <Ref kind="item" id={pick.id} name={pick.name} />
                <span class="end">
                  <span class="lv tabular" class:good={row.suggestedFit?.ok} class:bad={row.suggestedFit && !row.suggestedFit.ok} use:tip={fitTitle(row.suggestedFit)}
                    >{pick.reqLevel ? `Lv ${pick.reqLevel}` : "Any level"}</span
                  >
                  {#if row.suggestedPlanned}
                    <button
                      class="icon-btn xs remove"
                      use:tip={"Remove goal"}
                      aria-label="Stop aiming for {pick.name}"
                      onclick={() => setGoal(pick.id, false)}><X size={12} /></button
                    >
                  {:else}
                    <button class="icon-btn xs remove" use:tip={"Aim for this"} aria-label="Aim for {pick.name}" onclick={() => setGoal(pick.id, true)}
                      ><Plus size={12} /></button
                    >
                  {/if}
                </span>
              </div>
              <p class="piece-line">{gives(pick, 3)}</p>
            {/if}

            {#if withNext && row.next}
            {@const next = row.next}
            <div class="line">
              <span class="label">Next</span>
                <Ref kind="item" id={next.item.id} name={next.item.name} />
                <span class="end">
                  <span
                    class="lv tabular"
                    class:warn={next.level == null}
                    class:good={next.level != null && row.nextFit?.ok}
                    class:bad={next.level != null && row.nextFit && !row.nextFit.ok}
                    use:tip={fitTitle(row.nextFit)}
                  >
                    {#if next.level == null}Out of reach{:else}Lv {next.level}{/if}
                  </span>
                  {#if row.planned}
                    <button
                      class="icon-btn xs remove"
                      use:tip={"Remove goal"}
                      aria-label="Stop aiming for {next.item.name}"
                      onclick={() => setGoal(next.item.id, false)}><X size={12} /></button
                    >
                  {:else}
                    <button class="icon-btn xs remove" use:tip={"Aim for this"} aria-label="Aim for {next.item.name}" onclick={() => setGoal(next.item.id, true)}
                      ><Plus size={12} /></button
                    >
                  {/if}
                </span>
            </div>
            {/if}
            {#if withNext && row.next}
              <p class="piece-line">
                {gives(row.next.item as ItemRecord, 3)}{#if row.later}<span class="sep">{" · "}</span><button class="link later" onclick={() => openPlanner()}
                    >{row.later} more {row.later === 1 ? "step" : "steps"} after it</button
                  >{/if}
              </p>
            {/if}
{/snippet}

{#snippet totals()}
  {#if gearTotals.length}
    <h5 class="totals-title">Your gear adds</h5>
    <dl class="totals">
      {#each gearTotals as total (total.label)}
        <div><dt>{total.label}</dt><dd><StatValue value={total.value} base={total.base} signed /></dd></div>
      {/each}
    </dl>
  {/if}
{/snippet}

<!-- Beside the equipment window: this slot now, and its way up to the end of the plan, from the
     next piece on. -->
{#snippet slotDetail(row: Outfit["slots"][number], shownAbove: number[] | null = null, above: Snippet | null = null)}
  {@const next = row.next}
  <!-- The path opens with the next piece, which heads the list on its own, so it is left out here. -->
  {@const steps = (outfit?.paths.find((p) => p.slot === row.slot)?.steps ?? []).filter((s) => s.item.id !== row.next?.item.id)}
  <div class="slot-detail">
    <div class="slot-cols">
      <div class="slot-now">{@render above?.()}{@render slotRows(row, false, shownAbove)}</div>
      {#if next || steps.length}
        <div class="way">
          <h4 class="way-title">Upgrades</h4>
          <ol>
            {#if next}
              <li class="first">
                <span class="way-lv tabular" class:good={next.level != null && row.nextFit?.ok} class:warn={next.level == null} use:tip={fitTitle(row.nextFit)}
                  >{next.level == null ? "Out of reach" : `Lv ${next.level}`}</span
                >
                <span class="way-what">
                  <span class="way-name"><Ref kind="item" id={next.item.id} name={next.item.name} /><span class="next-tag">Next</span></span>
                  <span class="piece-line">{gives(next.item as ItemRecord, 3)}</span>
                </span>
                {#if row.planned}
                  <button class="icon-btn xs remove" use:tip={"Remove goal"} aria-label="Stop aiming for {next.item.name}" onclick={() => setGoal(next.item.id, false)}
                    ><X size={12} /></button
                  >
                {:else}
                  <button class="icon-btn xs remove" use:tip={"Aim for this"} aria-label="Aim for {next.item.name}" onclick={() => setGoal(next.item.id, true)}
                    ><Plus size={12} /></button
                  >
                {/if}
              </li>
            {/if}
            {#each steps.slice(0, WAY_SHOWN) as s (s.item.id)}
              <li>
                <span class="way-lv tabular">Lv {s.level}</span>
                <span class="way-what">
                  <Ref kind="item" id={s.item.id} name={s.item.name} />
                  <span class="piece-line">{gives(s.item, 3)}</span>
                </span>
                {#if s.planned}
                  <button class="icon-btn xs remove" use:tip={"Remove goal"} aria-label="Stop aiming for {s.item.name}" onclick={() => setGoal(s.item.id, false)}
                    ><X size={12} /></button
                  >
                {:else}
                  <button class="icon-btn xs remove" use:tip={"Aim for this"} aria-label="Aim for {s.item.name}" onclick={() => setGoal(s.item.id, true)}
                    ><Plus size={12} /></button
                  >
                {/if}
              </li>
            {/each}
          </ol>
          {#if steps.length > WAY_SHOWN}<button class="link later" onclick={() => openPlanner()}>{steps.length - WAY_SHOWN} more in the editor</button>{/if}
        </div>
      {/if}
    </div>
  </div>
{/snippet}

<!-- The desk view's Now card: this level's points, the job advancement and the levels after. -->
{#snippet nowCard()}
  {#if !ready}
    <h4 class="part-title">Build</h4>
    <p class="lead">Plan your AP and SP level by level. Builds use the skills and equipment in the map data.</p>
    <MapDataPanel compact />
  {:else if error}
    <h4 class="part-title">Build</h4>
    <p class="lead">{error}</p>
  {:else if loaded && !plan}
    <h4 class="part-title">Build</h4>
    <p class="lead">No build yet. Pick a job and your goals, and Leafline lays them out level by level.</p>
    <button class="btn primary start" onclick={() => openPlanner()}><Pencil size={13} />Plan a build</button>
    <!-- What the button leads to, in outline: no numbers, since the plan makes those. -->
    <h5 class="preview-title">What a plan shows</h5>
    <ul class="preview">
      <li><b>This level</b><span>Which stats and skills get your points</span></li>
      <li><b>Coming up</b><span>The next levels on a timeline</span></li>
      <li><b>Job advance</b><span>What you need, and at which level</span></li>
      <li><b>Gear</b><span>What to aim for next, slot by slot</span></li>
    </ul>
  {:else if plan && step}
    <header class="now-head">
      <h4 class="part-title">Level up</h4>
      <span class="plan" use:clipped>{plan.build.name}</span>
      <span class="tools">
        {#if can.liveReading}<button class="link" use:tip={`Read your Character Stat and Skill windows${keyHint("ReadCharacter")}`}
          onclick={() => backend.readCharacter()}><RefreshCw size={12} />Read stats</button>{/if}
        <button class="link" onclick={() => openPlanner()}><Pencil size={12} />Edit</button>
      </span>
    </header>
    {#if !statsKnown}
      <p class="quiet-line">Your stats aren't read yet, so the plan counts from zero. Open your Character Stat and Skill windows in game.</p>
    {/if}
    <div class="now-grid">
      <div class="now-col">
        {@render todo(step)}
        {@render warningList()}
      </div>
      {#if canAdvance && nextAdvance?.advance && plan.build.plan.job}
        {#snippet checklist()}
          <AdvancementChecklist job={plan!.build.plan.job!} tier={nextAdvance!.advance!.startsWith("1st") ? 1 : 2} at={nextAdvance!.level} {level} {character} />
        {/snippet}
        {#if advanceSoon}
          <div class="now-col">
            <h5 class="advance-title">{nextAdvance.advance} at Lv {nextAdvance.level}</h5>
            {@render checklist()}
          </div>
        {:else}
          <details class="now-col later-advance">
            <summary>Next job advancement: {nextAdvance.advance} at Lv {nextAdvance.level}</summary>
            {@render checklist()}
          </details>
        {/if}
      {/if}
    </div>
    {#if railSteps.length > 1}
      <!-- The plan's milestones: pick one to see what it spends. -->
      <ol class="rail" aria-label="Build timeline">
        {#each railSteps as s (s.level)}
          <li class="node" class:done={s.level < step.level} class:here={s === step} class:picked={s === shownStep}>
            <button aria-pressed={s === shownStep} onclick={() => (pickedLevel = s.level)}>
              <span class="dot" aria-hidden="true"></span>
              <span class="node-lv tabular">Lv {s.level}</span>
              <span class="node-what">
                {#if s.advance}<b>{s.advance}</b>{/if}
                {#if s.sp.length}<span class="tabular">+{spTotal(s)} SP</span>{/if}
                {#if s.ap.length}<span class="tabular">+{apTotal(s)} AP</span>{/if}
                {#if !hasWork(s)}<span class="faint">Nothing</span>{/if}
              </span>
            </button>
          </li>
        {/each}
      </ol>
      {#if shownStep}
        <div class="picked-step" aria-live="polite">
          <span class="when tabular">Lv {shownStep.level}</span>
          <span class="what">
            {@render gains(shownStep)}
            {#if shownStep.gear.length}<span class="faint">New gear:</span>{#each shownStep.gear as name (name)}<Ref kind="item" {name} />{/each}{/if}
            {#if !hasWork(shownStep) && !shownStep.gear.length}<span class="faint">Nothing to spend</span>{/if}
          </span>
        </div>
      {/if}
    {/if}
    {#if plan.build.guide}
      <button class="credit" onclick={() => backend.openGuide(plan!.build.guide)}><ExternalLink size={11} />Open guide</button>
    {/if}
  {/if}
{/snippet}

{#if glance}
  <!-- Nothing to set up or browse in a pinned window: without a plan, it stays out of the way. -->
  {#if ready && plan && step}
    <section class="build" aria-label="Build plan">
      <header class="head">
        <span class="title">Build</span>
        <span class="plan" use:clipped>{plan.build.name}</span>
      </header>
      {@render todo(step)}
      {#if advance}
        <p class="next">
          Next job advancement: <strong>{advance.advance}</strong> at Lv {advance.level}
        </p>
      {/if}
      {#if warnings.length}
        <button class="link warn-line" onclick={() => openPlanner()}>
          {warnings.length === 1 ? "1 thing to fix" : `${warnings.length} things to fix`} in this plan
        </button>
      {/if}
    </section>
  {/if}
{:else if whole}
<section class="build full me-frame" aria-label="Build plan">
  <div class="me">
    <div class="me-main">
      <div class="part me-now">{@render nowCard()}</div>
      <div class="part me-gear">
        <h4 class="part-title">Gear</h4>
        <EquipmentPanel bare outfit={plan ? (outfit?.slots ?? null) : null} plan={slotDetail} />
        {#if plan && outfit}
          {@render totals()}
          {@render putOn()}
        {/if}
      </div>
      <div class="part me-progress"><ProgressCard /></div>
    </div>
    <div class="me-side">
      <div class="part me-stats">
        <h4 class="part-title">Stats</h4>
        <CharacterStats character={character ?? plan?.build.character ?? null} showRead={false} part="stats" sheetView {extra} />
      </div>
      <div class="part me-buffs"><CharacterStats character={character ?? plan?.build.character ?? null} showRead={false} part="buffs" sheetView /></div>
      {#if plan && step}<div class="part me-skills"><h4 class="part-title">Skills</h4>{@render skillsView()}</div>{/if}
    </div>
  </div>
</section>
{:else}
<section class="build full" aria-label="Build plan">
  <header class="head strip">
    <span class="title strip-title">Build</span>
    {#if plan && step}<span class="plan" use:clipped>{plan.build.name}</span>{/if}
    {#if plan && step}
      <span class="tools">
{#if can.liveReading}<button
          class="link"
          use:tip={`Read your Character Stat and Skill windows${keyHint('ReadCharacter')}`}
          onclick={() => backend.readCharacter()}><RefreshCw size={12} />Read stats</button
        >{/if}
        <button class="link" onclick={() => openPlanner()}><Pencil size={12} />Edit</button>
      </span>
    {/if}
  </header>

  {#if !ready}
    <p class="lead">Plan your AP and SP level by level. Builds use the skills and equipment in the map data.</p>
    <MapDataPanel compact />
    <h4 class="sub">Stats</h4>
    <CharacterStats {character} />
  {:else if error}
    <p class="lead">{error}</p>
  {:else if loaded && !plan}
    <p class="lead">
      No build yet. Pick a job and your goals, and Leafline lays them out level by level.
    </p>
    <button class="btn primary" onclick={() => openPlanner()}><Pencil size={13} />Plan a build</button>
    <h4 class="sub">Stats</h4>
    <CharacterStats {character} />
  {:else if plan && step}
    {#snippet planPart()}
    {@render todo(step)}

    <h4 class="sub">Your stats by the plan</h4>
    {#if !statsKnown}
      <p class="quiet-line">
        Not read yet, so the plan counts from zero. Open your Character Stat and Skill windows in game, or press Read stats.
      </p>
    {/if}
    <dl class="stats">
      {#each STATS as stat (stat.id)}
        <div>
          <dt>{stat.label}</dt>
          <dd class="tabular">
            {#if !statsKnown}
              —
            {:else if gearBonus?.[stat.id]}
              <!-- The total the game shows, then what you put in and what your gear adds. -->
              <span use:tip={`${step.stats[stat.id]} you put in, +${gearBonus[stat.id]} from gear as the Character Stat window last showed it`}
                ><StatValue value={step.stats[stat.id] + gearBonus[stat.id]} base={step.stats[stat.id]} /></span
              >
            {:else}
              {step.stats[stat.id]}
            {/if}
          </dd>
        </div>
      {/each}
    </dl>

    {#if coming.length}
      <h4 class="sub">Coming up</h4>
        <ul class="coming">
          {#each coming as s (s.level)}
            <li>
              <span class="when tabular">Lv {s.level}</span>
              <span class="what">
                {@render gains(s)}
                {#each s.gear as name (name)}<Ref kind="item" name={name} />{/each}
              </span>
            </li>
          {/each}
        </ul>
    {/if}

    {#if nextGear || advance}
      <h4 class="sub">Next</h4>
      <ul class="coming">
        {#if nextGear}
          <li>
            <span class="when tabular">Lv {nextGear.level}</span>
            <span class="what"
              ><span>New gear:</span>{#each nextGear.gear as name (name)}<Ref kind="item" {name} />{/each}</span
            >
          </li>
        {/if}
        {#if advance}
          <li>
            <span class="when tabular">Lv {advance.level}</span>
            <span class="what"><span class="advance">{advance.advance}</span></span>
          </li>
        {/if}
      </ul>
    {/if}

    {@render warningList()}
    {/snippet}
    {#snippet advancePart()}
      {#if plan && nextAdvance?.advance && plan.build.plan.job}
      <p class="next">
        <strong>{nextAdvance.advance}</strong> at Lv {nextAdvance.level}
      </p>
      <AdvancementChecklist
        job={plan.build.plan.job}
        tier={nextAdvance.advance.startsWith("1st") ? 1 : 2}
        at={nextAdvance.level}
        {level}
        {character}
      />
      {/if}
    {/snippet}
    {#snippet statsPart()}
    <CharacterStats character={character ?? plan?.build.character ?? null} showRead={false} />
    {/snippet}
    {#snippet recordGear()}
      <p class="quiet-line">
        Check what you wear in game{keyHint("ReadItem")} and press <strong>I'm wearing this</strong>, or put it on by name below.
      </p>
    {/snippet}
    {#snippet gearList()}
    <!--
      Gear slot by slot, as the equip window has it: what you wear (its own stats, scrolls and all,
      which can be put right here), the plan's next goal for the slot, and the best you can wear
      now when it beats what you wear.
    -->
    {#if outfit}
      {#if !plan?.build.start.pieces?.length}{@render recordGear()}{/if}
      <ul class="outfit">
        {#each outfit.slots as row (row.slot)}
          <li>
            <h5 class="slot-name">{slotName(row.slot)}</h5>
            {@render slotRows(row)}
          </li>
        {/each}
      </ul>
      {@render totals()}
    {/if}
    {/snippet}
    {#snippet gearPart()}
      {@render gearList()}
      {@render putOn()}
    {/snippet}
    <div class="views"><Segmented label="Build view" options={views} value={shown} stretch size="sm" onchange={pickView} /></div>
    {#if shown === "plan"}
      {@render planPart()}
    {:else if shown === "advance" && nextAdvance?.advance && plan.build.plan.job}
      {@render advancePart()}
    {:else if shown === "skills"}
    {@render skillsView()}
    {:else if shown === "stats"}
      {@render statsPart()}
    {:else}
      {@render gearPart()}
    {/if}

    <footer>
      {#if plan.build.guide}
        <button class="credit" onclick={() => backend.openGuide(plan!.build.guide)}><ExternalLink size={11} />Open guide</button>
      {/if}
    </footer>
  {/if}
</section>
{/if}

<style>
  .skills.unread {
    opacity: 0.6;
  }

  .skills-mark {
    display: flex;
    margin-bottom: var(--space-1-5);
  }

  /* The desk view's Me page: two columns that stack on their own, so a tall card leaves no hole. */
  .me-frame {
    container-type: inline-size;
  }

  .me {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: var(--space-3);
  }

  /* Narrow: one column, in the order they matter. */
  .me-main,
  .me-side {
    display: contents;
  }

  .me-now { order: 1; }
  .me-stats { order: 2; }
  .me-buffs { order: 3; }
  .me-gear { order: 4; }
  .me-skills { order: 5; }
  .me-progress { order: 6; }

  @container (min-width: 720px) {
    .me {
      grid-template-columns: minmax(0, 1.75fr) minmax(270px, 1fr);
    }

    .me-main,
    .me-side {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      min-width: 0;
    }
  }

  .part {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-1-5);
    min-width: 0;
    align-content: start;
    padding: var(--space-4);
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--card-shadow);
  }

  /* No buffs known for this character: no empty card. */
  .me-buffs:not(:has(:global(h4))),
  .me-now:empty {
    display: none;
  }

  .part .start {
    justify-self: start;
  }

  .part-title {
    margin: 0 0 var(--space-1);
    color: var(--text);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
  }

  .now-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-3);
  }

  .now-head .plan {
    flex: 1 1 120px;
    min-width: 0;
  }

  .now-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(250px, 100%), 1fr));
    align-items: start;
    gap: var(--space-3) var(--space-5);
  }

  .now-col {
    min-width: 0;
  }

  .advance-title {
    margin: 0;
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .later-advance summary {
    color: var(--muted);
    font-size: var(--text-md);
    cursor: pointer;
  }

  .preview-title {
    margin: var(--space-3) 0 0;
    color: var(--faint);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .preview {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .preview li {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr);
    gap: var(--space-2);
    padding: var(--space-1-5) 0;
    border-top: 1px solid var(--border);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .preview b {
    color: var(--text);
    font-weight: var(--weight-strong);
  }

  .rail {
    display: flex;
    gap: var(--space-1-5);
    margin: var(--space-2) 0 0;
    padding: 0 0 var(--space-1);
    overflow-x: auto;
    list-style: none;
  }

  .node {
    display: flex;
    flex: 1 0 76px;
  }

  .node button {
    display: grid;
    align-content: start;
    justify-items: start;
    gap: 2px;
    width: 100%;
    padding: var(--space-2);
    border: var(--line-w) solid transparent;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }

  .node button:hover {
    background: var(--surface-3);
  }

  .node button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .node.picked button {
    border-color: var(--accent);
  }

  .dot {
    width: 9px;
    height: 9px;
    border: 2px solid var(--muted);
    border-radius: 50%;
  }

  .node.done {
    opacity: 0.6;
  }

  .node.done .dot {
    border-color: var(--good);
    background: var(--good);
  }

  .node.here button {
    background: var(--accent-soft);
  }

  .node.here .dot {
    border-color: var(--accent);
    background: var(--accent);
  }

  .node-lv {
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .node-what {
    display: grid;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .node-what b {
    color: var(--text);
  }

  .picked-step {
    display: flex;
    gap: var(--space-3);
    padding: var(--space-1-5) 0 0;
    font-size: var(--text-md);
  }

  /* One slot's gear beside the equipment window. */
  .slot-detail {
    container-type: inline-size;
    margin-top: var(--space-2);
  }

  .slot-cols {
    display: grid;
    align-items: start;
    gap: var(--space-4);
  }

  .slot-now {
    display: grid;
    align-content: start;
    gap: 2px;
    max-width: 480px;
  }

  /* Stats under an item line up with its name; what is next stands apart from what is worn. */
  .under {
    margin: 0 0 var(--space-1) 70px;
  }

  .slot-now .piece-line,
  .slot-now .edit {
    margin-left: 70px;
  }

  .slot-now .line:not(:first-child) {
    margin-top: var(--space-1);
    padding-top: var(--space-2);
    border-top: 1px solid var(--border);
  }

  .totals-title {
    margin: var(--space-3) 0 var(--space-1);
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
    color: var(--text);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .totals {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(210px, 100%), 1fr));
    gap: 0 var(--space-5);
    margin: 0;
    font-size: var(--text-sm);
  }

  .totals div {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--space-2);
    padding: var(--space-0-5) 0;
  }

  .totals dt {
    color: var(--muted);
    font-size: inherit;
  }

  @container (min-width: 520px) {
    .slot-cols:has(.way) {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
  }

  .way {
    max-width: 480px;
  }

  .way-title {
    margin: 0 0 var(--space-1);
    color: var(--faint);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .way ol {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .way li {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) auto;
    align-items: baseline;
    gap: var(--space-1-5);
    padding: var(--space-1) 0;
    border-top: 1px solid var(--border);
  }

  .way-lv {
    color: var(--muted);
    font-size: var(--text-sm);
  }

  .way-lv.good {
    color: var(--good);
  }

  .way-lv.warn {
    color: var(--warn);
  }

  /* The next piece heads the way up, lightly set apart. */
  .way li.first {
    margin-bottom: var(--space-1);
    padding: var(--space-1-5) var(--space-1);
    border-top: 0;
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
  }

  .way li:not(.first) {
    padding-inline: var(--space-1);
  }

  .way-name {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  .next-tag {
    color: var(--accent-text-strong);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .way-what {
    display: grid;
    justify-items: start;
    min-width: 0;
  }

  .way-what :global(.ref) {
    padding: 0;
    border: 0;
    background: transparent;
    font-size: var(--text-md);
    text-align: left;
    cursor: pointer;
  }

  .slot-detail .remove {
    opacity: 1;
  }

  .link.warn-line {
    margin-top: var(--space-2);
    color: var(--warn);
  }

  .views {
    display: flex;
    margin: var(--space-2) 0 var(--space-2);
  }

  .sub {
    margin: var(--space-3) 0 var(--space-1-5);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-body);
    color: var(--muted);
  }

  .build {
    margin-top: var(--space-3);
    padding-top: var(--space-2);
    border-top: 1px solid var(--border);
  }

  /* In the tab, the build opens with a band like a section of its own, out to the card's edges. */
  .build.full {
    margin-top: var(--space-4);
    padding-top: 0;
    border-top: 0;
  }

  .head.strip {
    align-items: center;
    margin: 0 0 var(--space-2);
  }

  .head.strip .title {
    color: var(--text);
    font-weight: var(--weight-strong);
  }

  .head {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }

  .title {
    flex: none;
    font-family: var(--font-display);
    font-size: var(--text-md);
    color: var(--muted);
  }

  .plan {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tools {
    display: inline-flex;
    flex: none;
    gap: var(--space-2);
    margin-left: auto;
  }

  .lead {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--muted);
    font-size: var(--text-md);
    cursor: pointer;
  }

  .link:hover,
  .link:focus-visible {
    color: var(--text);
    outline: none;
  }

  /* The level's to-do list, set against the level like a row of the plan. */
  .now {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
  }

  .at {
    flex: none;
    width: 42px;
    color: var(--muted);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .todo {
    flex: 1;
    min-width: 0;
  }

  .todo p {
    display: flex;
    align-items: baseline;
    gap: var(--space-1-5);
    margin: 0 0 var(--space-0-5);
    font-size: var(--text-md);
  }

  .todo .quiet {
    color: var(--faint);
  }

  .tag {
    flex: none;
    width: 38px;
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .dim {
    color: var(--muted);
    white-space: nowrap;
  }

  .advance {
    color: var(--text);
    font-weight: var(--weight-strong);
  }

  .stats {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: var(--space-1-5);
    margin: var(--space-2) 0 0;
  }

  /* Numbers on the card, split by rules, as in Stats: no box per number. */
  .stats div {
    min-width: 0;
    padding: 0 var(--space-2);
    border-left: 1px solid var(--border);
  }

  .stats div:first-child {
    padding-left: 0;
    border-left: 0;
  }

  .stats :global(.stat-value .from) {
    display: block;
  }

  .stats dd {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-variant-numeric: tabular-nums;
  }

  dt {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  dd {
    margin: 0;
    font-weight: var(--weight-strong);
  }

  .next {
    margin: var(--space-2) 0 0;
    color: var(--muted);
    font-size: var(--text-md);
  }

  .next strong {
    color: var(--text);
    font-weight: var(--weight-strong);
  }

  h4 {
    margin: var(--space-3) 0 var(--space-1);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-body);
  }

  .warn-title {
    color: var(--warn);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-md);
  }

  .coming li {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-0-5) 0;
  }

  .coming li + li {
    border-top: 1px solid var(--border);
  }

  .when {
    flex: none;
    width: 42px;
    color: var(--faint);
  }

  .what {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-0-5) var(--space-3);
    min-width: 0;
  }

  .what .total {
    color: var(--muted);
  }

  .outfit li {
    padding: var(--space-1-5) 0 var(--space-2);
  }

  .outfit li + li {
    border-top: 1px solid var(--border);
  }

  .slot-name {
    margin: 0 0 var(--space-0-5);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-body);
    color: var(--muted);
  }

  /* Wearing, Suggested and Next: a label, the item, then its level and buttons. */
  .line {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-1-5);
    padding: 1px 0;
  }

  .line .label {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .line :global(.ref) {
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    text-align: left;
    cursor: pointer;
  }

  /* Scrolled, in the game's amber, as the item check shows it. */
  .line :global(.ref.upgraded:not(.worn)) {
    color: var(--accent-text-strong);
  }

  .line .none {
    color: var(--faint);
    font-size: var(--text-md);
  }

  .line .end {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
  }

  .line .lv {
    color: var(--muted);
    font-size: var(--text-md);
  }

  .line .lv.good {
    color: var(--good);
  }

  .line .lv.warn {
    color: var(--warn);
  }

  .line .lv.bad {
    color: var(--bad);
  }

  /* Lines under an item line up with its name. */
  .outfit .piece-line,
  .outfit .edit {
    margin-left: 70px;
  }

  .link.later {
    font-size: var(--text-xs);
  }

  .edit {
    display: grid;
    gap: var(--space-1-5);
    margin-top: var(--space-1-5);
    padding: var(--space-2);
    background: var(--surface-2);
  }

  .edit-field {
    display: grid;
    gap: var(--space-0-5);
    font-size: var(--text-xs);
    color: var(--muted);
  }

  .edit input,
  .edit select {
    min-width: 0;
    height: 26px;
    padding: 0 var(--space-1-5);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font-size: var(--text-md);
  }

  .stat-edit {
    display: grid;
    grid-template-columns: 1fr 72px 20px;
    align-items: center;
    gap: var(--space-1-5);
  }

  .add-stat {
    justify-self: start;
  }

  .edit-pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-1-5);
  }

  .edit-actions {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  .piece-line {
    margin: 1px 0 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .piece-line .sep {
    color: var(--faint);
  }

  .quiet-line {
    margin: 0 0 var(--space-1);
    color: var(--faint);
    font-size: var(--text-md);
  }

  .quiet-line strong {
    color: var(--muted);
    font-weight: var(--weight-strong);
  }

  .goal-error {
    margin: var(--space-1) 0 0;
    color: var(--bad);
    font-size: var(--text-md);
  }

  .find {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    height: 28px;
    margin-top: var(--space-2);
    padding: 0 var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--faint);
  }

  .find:focus-within {
    border-color: color-mix(in srgb, var(--accent) 60%, transparent);
  }

  .find input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font-size: var(--text-md);
  }

  .found {
    margin-top: var(--space-1);
    border: 1px solid var(--border);
  }

  .found li + li {
    border-top: 1px solid var(--border);
  }

  .found button {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    padding: var(--space-1) var(--space-2);
    border: 0;
    background: transparent;
    color: var(--text);
    font-size: var(--text-md);
    text-align: left;
    cursor: pointer;
  }

  .found button:hover:not(:disabled) {
    background: var(--surface-2);
  }

  .found button:disabled {
    color: var(--muted);
    cursor: default;
  }

  .found .found-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .found small {
    flex: none;
    color: var(--faint);
  }

  .found :global(svg) {
    flex: none;
    color: var(--accent-text);
  }

  .skill-group {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin: var(--space-3) 0 var(--space-1);
    padding-bottom: var(--space-0-5);
    border-bottom: 1px solid var(--border-strong);
    color: var(--text);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .skill-group .count {
    color: var(--faint);
    font-weight: var(--weight-body);
  }

  .skills li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-0-5) var(--space-2);
    padding: var(--space-1-5) 0;
  }

  .skills li + li {
    border-top: 1px solid var(--border);
  }

  .skill-name {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .skill-level {
    font-size: var(--text-md);
  }

  .skill-level b {
    font-weight: var(--weight-strong);
  }

  /* Level reached over the level the plan ends at, to the skill's maximum. */
  .bar {
    position: relative;
    grid-column: 1 / -1;
    height: 5px;
    background: var(--hover);
  }

  .bar span {
    position: absolute;
    inset: 0 auto 0 0;
  }

  .bar .planned {
    background: color-mix(in srgb, var(--accent) 35%, transparent);
  }

  .bar .have {
    background: var(--accent-strong);
  }

  .skill-next {
    grid-column: 1 / -1;
    color: var(--muted);
    font-size: var(--text-md);
  }

  .skill-next b {
    color: var(--accent-text-strong);
    font-weight: var(--weight-strong);
  }

  .skills .faint,
  .skill-next .faint {
    color: var(--faint);
  }

  .skills li.done .skill-name {
    color: var(--muted);
    font-weight: var(--weight-body);
  }

  .skills li.done .bar .have {
    background: var(--good);
  }

  .skills li.done {
    padding: var(--space-1) 0;
  }

  .max {
    margin-right: var(--space-1);
    color: var(--good);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    letter-spacing: 0.06em;
  }

  .warnings li {
    padding: var(--space-0-5) 0 var(--space-0-5) var(--space-2);
    border-left: 2px solid var(--warn);
    color: var(--muted);
  }

  .warnings li + li {
    margin-top: var(--space-1);
  }

  footer {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
    margin-top: var(--space-3);
  }

  .credit {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--faint);
    font-size: var(--text-xs);
    text-align: left;
    cursor: pointer;
  }

  .credit:hover,
  .credit:focus-visible {
    color: var(--muted);
    outline: none;
  }

  /* The picture of a skill, in line with its name. */
  :global(.skill-pic) {
    margin-right: var(--space-1);
  }
</style>
