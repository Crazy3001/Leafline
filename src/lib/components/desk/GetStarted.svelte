<script module lang="ts">
  /** When this page was opened, unix seconds. */
  const VISIT_START = Date.now() / 1000 - 1;
</script>

<script lang="ts">
  // The first-time checklist, on the website and in the program. It ticks itself off as Leafline
  // really reads things; every step can be skipped, the whole of it put away, and nothing waits for
  // it. It only watches: the player opens their own windows. The website asks the browser for the
  // game window; the program finds it by itself once reading is on.
  import { Check, ChevronDown, MonitorPlay, Sparkles, TriangleAlert, UserPlus, X } from "@lucide/svelte";
  import { onMount, untrack } from "svelte";

  import { backend } from "$lib/api";
  import { bag, watchBag } from "$lib/bag.svelte";
  import { characters } from "$lib/characters.svelte";
  import {
    CHARACTER_STEPS,
    dismiss,
    endRun,
    goThrough,
    runFor,
    skip,
    skipFor,
    started,
    STEPS,
    tick,
    tickFor,
    type StepId,
  } from "$lib/getStarted.svelte";
  import { lookOf, watchLooks } from "$lib/looks.svelte";
  import { can, isWeb } from "$lib/platform";
  import { cantRead } from "$lib/platform/capture";
  import { questLog, watchQuestLog } from "$lib/questlog.svelte";
  import { notedAt, type WindowPart } from "$lib/readNotes.svelte";
  import { live, watchLive } from "$lib/readings.svelte";
  import { display, watchSettings } from "$lib/settings.svelte";
  import { HDR_AHEAD, pickHint, screenHdr, screensOnly, shareState, startSharing } from "$lib/sharing.svelte";
  import { sight, watchSight } from "$lib/sight.svelte";
  import type { BagTab, LiveChoice } from "$lib/types";
  import ReadMark from "$lib/ui/ReadMark.svelte";

  let {
    onplanner,
    settings = false,
  }: {
    onplanner: () => void;
    /** Opened from Settings: it can't be put away from there, only brought back to Now. */
    settings?: boolean;
  } = $props();

  watchLive();
  watchSettings();
  watchSight();
  watchBag(true);
  watchQuestLog();
  watchLooks();

  /** A new character going through the windows and build again; Settings always shows the first list. */
  const run = $derived(settings ? null : runFor(characters.active));
  const steps = $derived(run ? CHARACTER_STEPS : STEPS);

  /* What the records hold of the windows, so someone who read them before this list sees ticks. */
  let wornAt = $state<number | null>(null);
  let statAt = $state<number | null>(null);
  let hasBuild = $state(false);
  // The list comes and goes with Now, so it lets go of what it listens for.
  onMount(() => {
    const stops = [
      backend.onWorn((worn) => {
        if (!worn.character || worn.character.toLowerCase() === characters.active?.toLowerCase()) wornAt = worn.at;
      }),
      backend.onBuilds(loadBuild),
    ];
    return () => stops.forEach((stop) => void stop.then((unlisten) => unlisten()));
  });
  $effect(() => {
    const who = characters.active;
    untrack(() => {
      wornAt = statAt = null;
      hasBuild = false;
      backend.lastWorn(who).then((w) => who === characters.active && (wornAt = w?.at ?? null)).catch(() => {});
      if (who) backend.characterStats(who).then((s) => who === characters.active && (statAt = s?.readAt ?? null)).catch(() => {});
      loadBuild();
    });
  });
  function loadBuild() {
    const who = characters.active;
    backend
      .activeBuild(who)
      .then((plan) => who === characters.active && (hasBuild = plan != null))
      .catch(() => {});
  }

  const latest = (times: (number | null | undefined)[]) => {
    const known = times.filter((t): t is number => t != null);
    return known.length ? Math.max(...known) : null;
  };

  function recorded(part: WindowPart): number | null {
    if (part.startsWith("bag:"))
      return latest(
        [...bag.recent, ...bag.known]
          .filter((v) => `bag:${v.tab}` === part && (!run || v.character?.trim().toLowerCase() === run.name.trim().toLowerCase()))
          .map((v) => v.at),
      );
    if (part === "quests") return latest((questLog.log?.looks ?? []).map((l) => l.seenAt));
    if (part === "look") return lookOf(characters.active)?.readAt ?? null;
    if (part === "equip") return wornAt;
    if (part === "stat") return statAt;
    return null;
  }

  /** Reads from before this visit don't tick a row: each window is opened again, so the list shows it works now.
   *  A new character's run counts its reads from when its name was first seen. */
  const fresh = (at: number | null) => (at != null && at >= (run?.since ?? VISIT_START) ? at : null);

  /** On the first list anyone's read in this browser ticks a row: it is about getting going, not one
   *  character. A new character's run counts only that character's reads. */
  const readAt = (part: WindowPart) => fresh(latest([notedAt(part, run ? run.name : null), recorded(part)]));
  const wasRead = (part: WindowPart) => readAt(part) != null;

  interface Row {
    id: string;
    name: string;
    /** The game's default key, which a player may have changed. */
    key: string | null;
    /** Shown in place of a key when the window has none. */
    opens?: string;
    parts: { part: WindowPart; label: string; needed: boolean }[];
    unlocks: string;
    how: string;
    setting: keyof LiveChoice;
    optional?: boolean;
  }

  const bagPart = (tab: BagTab, label: string, needed = true) => ({ part: `bag:${tab}` as WindowPart, label, needed });

  const ROWS: Row[] = [
    {
      id: "look",
      name: "Character Info",
      key: null,
      opens: "double-click your character, or Shortcut",
      parts: [{ part: "look", label: "Character Info", needed: true }],
      unlocks: "Your character's picture shows at the top of the page.",
      how: "Use Shortcut, then Character Info, if double-clicking doesn't work. Open your own, not another player's, and leave it open a moment.",
      setting: "characterLook",
      optional: true,
    },
    {
      id: "stat",
      name: "Character Stat",
      key: "S",
      parts: [{ part: "stat", label: "Character Stat", needed: true }],
      unlocks: "Your real stats show on Me, and the fight and training estimates use them.",
      how: "Press Detail in the window so attack and the rest are read too.",
      setting: "characterWindows",
    },
    {
      id: "skills",
      name: "Skills",
      key: "K",
      parts: [{ part: "skills", label: "Skills", needed: true }],
      unlocks: "Your skill levels fill in your build and your buffs.",
      how: "Open each job's tab you have points in.",
      setting: "characterWindows",
    },
    {
      id: "equip",
      name: "Equip",
      key: "E",
      parts: [{ part: "equip", label: "Equip", needed: true }],
      unlocks: "Item cards now show what changes against what you're wearing.",
      how: "Stay on the Equip tab and hold the window still for a moment. Rest the mouse on a worn item to read its own stats.",
      setting: "wornGear",
    },
    {
      id: "bag",
      name: "Item Inventory",
      key: "I",
      parts: [
        bagPart("equip", "Equip"),
        bagPart("use", "Use"),
        bagPart("etc", "Etc"),
        bagPart("setup", "Set-up", false),
        bagPart("cash", "Cash", false),
        bagPart("deco", "Deco", false),
      ],
      unlocks: "Inventory now says what to sell, what to check first and what to keep.",
      how: "Click through the Equip, Use and Etc tabs, holding each still. The other tabs are up to you.",
      setting: "bagCheck",
    },
    {
      id: "quests",
      name: "Quest window",
      key: "Q",
      parts: [{ part: "quests", label: "Quest window", needed: true }],
      unlocks: "Quests now shows what you're on, what you've done and what you can take.",
      how: "Look at the In Progress and Completed tabs, and scroll through long lists.",
      setting: "questWindow",
    },
  ];

  const rows = $derived(
    ROWS.map((row) => ({
      ...row,
      parts: row.parts.map((p) => ({ ...p, read: wasRead(p.part), at: fresh(recorded(p.part)) })),
    })).map((row) => ({ ...row, done: row.parts.every((p) => !p.needed || p.read), off: display.live[row.setting] === false })),
  );
  const windowsDone = $derived(rows.every((r) => r.done || r.optional || r.off));

  const status = $derived(live.liveStatus);
  const share = $derived(shareState());
  const reading = $derived(status.state === "reading");
  const picture = $derived(reading ? sight.value?.picture : null);
  /** The program's own word on HDR, from the picture of the game window it reads. */
  const programHdr = $derived(!isWeb && status.state === "reading" && status.hdr);

  /** What the live detection says about the game's settings. */
  const game = $derived.by((): { tone: "good" | "warn" | "quiet"; title: string; text: string } => {
    if (!isWeb) {
      if (programHdr) return { tone: "warn", title: "HDR looks on", text: "It washes the picture out. Turn HDR off in Windows display settings, then restart the game." };
      if (reading) return { tone: "good", title: "No HDR", text: "The picture Leafline reads has no HDR. Check UI Size yourself: Ideal Ratio keeps the game's text sharp." };
      return { tone: "quiet", title: "Not checked yet", text: "Leafline checks the game's picture once it finds the game." };
    }
    if (picture?.statusBar) {
      if (picture.hdr) return { tone: "warn", title: "HDR looks on", text: "It washes the picture out. Turn HDR off in Windows display settings, then restart the game." };
      if (picture.smoothedUi)
        return { tone: "warn", title: "UI Size is Default Ratio", text: "It smooths the game's text. Set UI Size to Ideal Ratio in the game's Graphics options." };
      return { tone: "good", title: "Looks fine", text: "The picture Leafline sees has no HDR and sharp game text." };
    }
    if (screenHdr.on) return { tone: "warn", title: "HDR looks on", text: HDR_AHEAD };
    return { tone: "quiet", title: "No HDR on this screen", text: "Leafline checks the game's own picture once you share it." };
  });

  $effect(() => {
    if (picture?.statusBar && !picture.hdr && !picture.smoothedUi) untrack(() => tick("game"));
  });
  $effect(() => {
    if (share.tone === "reading") untrack(() => tick("share"));
  });
  $effect(() => {
    if (windowsDone) untrack(() => (run ? tickFor("windows") : tick("windows")));
  });
  $effect(() => {
    if (hasBuild) untrack(() => (run ? tickFor("build") : tick("build")));
  });

  const TITLES: Record<StepId, string> = {
    game: "Check your game settings",
    share: isWeb ? "Share the game" : "Find the game",
    windows: "Open your game windows",
    build: "Pick a build",
    data: "Know where your data lives",
  };

  const isDone = (id: StepId) => (run ? run.done : started.done).includes(id);
  const isSkipped = (id: StepId) => !isDone(id) && (run ? run.skipped : started.skipped).includes(id);
  const settled = $derived(steps.filter((id) => isDone(id) || isSkipped(id)).length);
  const finished = $derived(settled === steps.length);
  /** The step to open by itself: the first neither done nor skipped. */
  const next = $derived(steps.find((id) => !isDone(id) && !isSkipped(id)) ?? null);

  /** What the player opened or closed by hand; undefined follows `next`. */
  let chosen = $state<StepId | null | undefined>(undefined);
  const open = $derived(chosen === undefined ? next : chosen);
  const toggle = (id: StepId) => (chosen = open === id ? null : id);
  function pass(id: StepId) {
    if (run) skipFor(id);
    else skip(id);
    chosen = undefined;
  }
  const bringBack = (id: StepId) => (run ? skipFor(id, false) : skip(id, false));
  const markDone = (id: StepId) => (run ? tickFor(id) : tick(id));
  // A run for another character starts on its own first step.
  $effect(() => {
    void run?.name;
    untrack(() => (chosen = undefined));
  });

  const windowsRead = $derived(rows.filter((r) => r.done).length);
  let stuckRow = $state<string | null>(null);

  const note = (id: StepId) => {
    if (isDone(id)) return "Done";
    if (isSkipped(id)) return "Skipped";
    if (id === "game") return game.tone === "warn" ? game.title : game.tone === "quiet" && !isWeb ? "Not checked yet" : "Checked live";
    if (id === "share") return share.tone === "off" ? (isWeb ? "Not sharing yet" : "Not reading yet") : share.label;
    if (id === "windows") return `${windowsRead} of ${rows.length} read`;
    return id === "build" ? "Optional" : "A quick read";
  };
</script>

{#if run?.phase === "offer"}
<section class="start card offer" aria-labelledby="get-started-title">
  <header>
    <span class="spark" aria-hidden="true"><UserPlus size={17} /></span>
    <div class="heading">
      <h2 id="get-started-title">New character: {run.name}</h2>
      <p>Open their game windows and pick a build for them? Two steps that tick themselves off, like the first time.</p>
    </div>
  </header>
  <div class="answers">
    <button class="primary" onclick={() => goThrough(run.name)}>Go through</button>
    <button class="link" onclick={() => endRun()}>No thanks</button>
  </div>
</section>
{:else}
<section class="start card" aria-labelledby="get-started-title">
  <header>
    <span class="spark" aria-hidden="true">{#if run}<UserPlus size={17} />{:else}<Sparkles size={17} />{/if}</span>
    <div class="heading">
      {#if run}
        <h2 id="get-started-title">{finished ? `${run.name} is set` : `Get ${run.name} going`}</h2>
        <p>{finished ? "Leafline keeps reading as you play." : "Your game settings carry over. These two are this character's own."}</p>
      {:else}
        <h2 id="get-started-title">{finished ? "You're set" : "Get started"}</h2>
        <p>{finished ? "Leafline keeps reading as you play." : "Ticks itself off as Leafline reads your game. Skip anything."}</p>
      {/if}
    </div>
    <span class="count num">{settled} of {steps.length}</span>
    {#if run}
      <button class="close" aria-label="Put away {run.name}'s list" onclick={() => endRun()}><X size={14} />{finished ? "Close" : "Dismiss"}</button>
    {:else if !settings}
      <button class="close" aria-label="Dismiss Get started. It stays in Settings." onclick={() => dismiss()}><X size={14} />{finished ? "Close" : "Dismiss"}</button>
    {:else if started.dismissed}
      <button class="close" onclick={() => dismiss(false)}>Show on Now</button>
    {/if}
  </header>
  <div class="progress" aria-hidden="true"><span style:width="{(settled / steps.length) * 100}%"></span></div>

  <ol class="steps">
    {#each steps as id, i (id)}
      <li class:done={isDone(id)} class:skipped={isSkipped(id)} class:open={open === id}>
        <button class="step" aria-expanded={open === id} onclick={() => toggle(id)}>
          <span class="n" aria-hidden="true">{#if isDone(id)}<Check size={13} strokeWidth={3.5} />{:else}{i + 1}{/if}</span>
          <span class="name">{TITLES[id]}</span>
          <span class="note" class:warn={!isDone(id) && !isSkipped(id) && ((id === "game" && game.tone === "warn") || (id === "share" && (share.tone === "stuck" || share.tone === "failed")))}>{note(id)}</span>
          <span class="chevron" aria-hidden="true"><ChevronDown size={15} /></span>
        </button>

        {#if open === id}
          <div class="body">
            {#if id === "game"}
              <p class="verdict {game.tone}" role="status">
                {#if game.tone === "good"}<Check size={14} />{:else if game.tone === "warn"}<TriangleAlert size={14} />{/if}
                <span><b>{game.title}.</b> {game.text}</span>
              </p>
              <ul class="tips">
                <li><b>UI Size: Ideal Ratio</b>, in the game's Graphics options.</li>
                <li><b>Windows HDR off</b>, then restart the game: it keeps the washed-out look until it does.</li>
                <li><b>Windowed or borderless</b> reads most reliably.</li>
                <li><b>English client.</b> Other languages aren't read yet.</li>
              </ul>
            {:else if id === "share" && !isWeb}
              <p>Start MapleStory, windowed or borderless, and turn reading on. Leafline finds the game window by itself and reads only that. The pictures stay on this PC.</p>
              <p class="faint">Nexon hasn't approved tools like this: use Leafline at your own risk.</p>
              {#if share.tone === "stuck" || share.tone === "failed"}
                <p class="verdict warn" role="status"><TriangleAlert size={14} /><span>{share.detail}</span></p>
              {:else if share.tone === "reading"}
                <p class="verdict good" role="status"><Check size={14} /><span>Reading your game now.</span></p>
              {/if}
              {#if share.tone === "off" || share.tone === "failed"}
                <button class="primary" onclick={() => void startSharing()}><MonitorPlay size={14} />Start reading</button>
              {/if}
            {:else if id === "share"}
              {#if !can.readWindow}
                <p>{cantRead}</p>
              {:else}
                <p>
                  Press Share, and in your browser's list pick
                  {#if screensOnly}<b>the screen the game is on</b>.{:else}the <b>MapleStory window</b>, not the entire screen.{/if}
                  The picture stays on this computer.
                </p>
                <p class="faint">{pickHint} Nexon hasn't approved tools like this: use Leafline at your own risk.</p>
                {#if share.tone === "stuck" || share.tone === "failed"}
                  <p class="verdict warn" role="status"><TriangleAlert size={14} /><span>{share.detail}</span></p>
                {:else if share.tone === "reading"}
                  <p class="verdict good" role="status"><Check size={14} /><span>Reading your game now.</span></p>
                {/if}
                {#if share.tone === "off" || share.tone === "failed"}
                  <button class="primary" onclick={() => void startSharing()}><MonitorPlay size={14} />Share game window</button>
                {/if}
              {/if}
            {:else if id === "windows"}
              <p>Open each one in game and leave it a moment. Leafline only watches. Keys are the game's defaults; yours may differ.</p>
              {#if !reading}<p class="faint">These tick once {isWeb ? "you're sharing the game" : "Leafline is reading the game"}.</p>{/if}
              <ul class="windows">
                {#each rows as row (row.id)}
                  <li class:done={row.done}>
                    <div class="row">
                      <span class="tick" aria-hidden="true">{#if row.done}<Check size={12} strokeWidth={3.5} />{/if}</span>
                      <span class="what">
                        <b>{row.name}</b>{#if row.key}<span class="key">, <kbd>{row.key}</kbd> by default</span>{:else if row.opens}<span class="key">, {row.opens}</span>{/if}{#if row.optional}<span class="key">{" · "}optional</span>{/if}
                        <span class="sr">{row.done ? "(read)" : "(not read yet)"}</span>
                      </span>
                      {#if row.parts.length === 1}
                        <ReadMark part={row.parts[0].part} at={row.parts[0].at} />
                      {/if}
                      {#if !row.done}
                        <button class="link" aria-expanded={stuckRow === row.id} onclick={() => (stuckRow = stuckRow === row.id ? null : row.id)}>Not reading?</button>
                      {/if}
                    </div>
                    {#if row.parts.length > 1}
                      <div class="tabs">
                        {#each row.parts as p (p.part)}
                          <span class="tab" class:read={p.read}>
                            {p.label}{#if !p.needed}<span class="sr"> (optional)</span>{/if}
                            <ReadMark part={p.part} at={p.at} compact />
                          </span>
                        {/each}
                      </div>
                    {/if}
                    {#if row.off}
                      <p class="hint">Switched off in Settings → Reading.</p>
                    {:else if row.done}
                      <p class="unlocked">{row.unlocks}</p>
                    {:else if stuckRow === row.id}
                      <p class="hint">{row.how} Check UI Size is Ideal Ratio and HDR is off, and keep the status bar in view.</p>
                    {/if}
                  </li>
                {/each}
              </ul>
            {:else if id === "build"}
              <p>Plan your AP and SP level by level, and Leafline shows what's next as you level. Starter plans are untested.</p>
              <button class="primary" onclick={() => { markDone("build"); onplanner(); }}>Open the build planner</button>
            {:else}
              {#if isWeb}
                <p>Everything is saved in this browser, one record for each character. Nothing is sent anywhere.</p>
              {:else}
                <p>Everything is saved on this PC, one record for each character, with backups in Settings → Records. Nothing is sent anywhere.</p>
              {/if}
              <p>Leafline follows the name on your status bar when you switch characters. You can also pick one from the character name at the top.</p>
              <button class="primary" onclick={() => { tick("data"); chosen = undefined; }}><Check size={14} />Got it</button>
            {/if}
            {#if isSkipped(id)}
              <button class="link skip" onclick={() => bringBack(id)}>Bring this step back</button>
            {:else if !isDone(id)}
              <button class="link skip" onclick={() => pass(id)}>Skip this step</button>
            {/if}
          </div>
        {/if}
      </li>
    {/each}
  </ol>
  {#if settings && characters.active}
    {@const going = runFor(characters.active)?.phase === "running"}
    <p class="again">
      {#if going}
        {characters.active}'s windows and build are on Now.
      {:else}
        A new character? Go through the windows and a build for {characters.active} on Now.
        <button class="link" onclick={() => characters.active && goThrough(characters.active)}>Go through for {characters.active}</button>
      {/if}
    </p>
  {/if}
</section>
{/if}

<style>
  .start {
    container: start / inline-size;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    margin: 0;
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    text-align: left;
  }

  header {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  .spark {
    display: grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: var(--radius);
    background: var(--accent-soft);
    color: var(--accent-text);
  }

  .heading {
    flex: 1;
    min-width: 0;
  }

  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
  }

  p {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
    line-height: 1.45;
  }

  .count {
    flex: none;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .progress {
    height: 5px;
    border-radius: var(--radius-pill);
    background: var(--track);
    overflow: hidden;
  }

  .progress span {
    display: block;
    height: 100%;
    border-radius: var(--radius-pill);
    background: var(--good);
    transition: width 0.4s var(--ease);
  }

  .steps,
  .windows,
  .tips {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .steps > li + li {
    border-top: 1px solid var(--border);
  }

  button {
    font: inherit;
    cursor: pointer;
  }

  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .step {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    padding: var(--space-2) var(--space-1);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    text-align: left;
  }

  .step:hover {
    background: var(--hover);
  }

  .n,
  .tick {
    display: grid;
    flex: none;
    place-items: center;
    box-sizing: border-box;
    border-radius: 50%;
  }

  .n {
    width: 24px;
    height: 24px;
    background: var(--accent-soft);
    color: var(--accent-text);
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .done > .step .n,
  .windows .done .tick {
    background: var(--good);
    color: var(--surface);
  }

  .skipped > .step .n {
    background: var(--surface-3);
    color: var(--faint);
  }

  .name {
    flex: 1;
    min-width: 0;
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .done > .step .name,
  .skipped > .step .name {
    color: var(--muted);
    font-weight: var(--weight-body);
  }

  .note {
    flex: none;
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .done > .step .note {
    color: var(--good);
  }

  .note.warn {
    color: var(--warn);
    font-weight: var(--weight-strong);
  }

  .chevron {
    display: inline-flex;
    flex: none;
    color: var(--faint);
  }

  .open .chevron {
    transform: rotate(180deg);
  }

  .body {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    padding: var(--space-1) 0 var(--space-3) calc(24px + var(--space-3) + var(--space-1));
  }

  .body b {
    color: var(--text);
    font-weight: var(--weight-strong);
  }

  .faint,
  .hint {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .verdict {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    box-sizing: border-box;
    padding: var(--space-2) var(--space-3);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius);
  }

  .verdict :global(svg) {
    flex: none;
    transform: translateY(2px);
  }

  .verdict.good {
    border-color: color-mix(in srgb, var(--good) 45%, transparent);
    background: color-mix(in srgb, var(--good) 10%, transparent);
  }

  .verdict.good :global(svg) {
    color: var(--good);
  }

  .verdict.warn {
    border-color: color-mix(in srgb, var(--warn) 55%, transparent);
    background: color-mix(in srgb, var(--warn) 11%, transparent);
  }

  .verdict.warn :global(svg) {
    color: var(--warn);
  }

  .tips {
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .windows {
    display: grid;
    align-self: stretch;
    gap: var(--space-1-5);
  }

  .windows li {
    display: grid;
    gap: var(--space-1-5);
    padding: var(--space-2) var(--space-3);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius);
  }

  .windows li.done {
    border-color: color-mix(in srgb, var(--good) 40%, transparent);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .tick {
    width: 18px;
    height: 18px;
    border: 1.5px dashed var(--faint);
  }

  .windows .done .tick {
    border: 0;
  }

  .what {
    flex: 1 1 12em;
    min-width: 0;
    font-size: var(--text-md);
  }

  .key {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  kbd {
    padding: 0 var(--space-1);
    border: 1px solid var(--border-strong);
    border-bottom-width: 2px;
    border-radius: var(--radius-sm);
    color: var(--muted);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
  }

  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1-5);
    padding-left: calc(18px + var(--space-2));
  }

  .tab {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    padding: 2px var(--space-2);
    border: var(--line-w) dashed var(--control-line);
    border-radius: var(--radius-pill);
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .tab.read {
    border-style: solid;
    border-color: color-mix(in srgb, var(--good) 45%, transparent);
    color: var(--text);
  }

  .unlocked,
  .windows .hint {
    padding-left: calc(18px + var(--space-2));
  }

  .unlocked {
    color: var(--good);
    font-size: var(--text-xs);
  }

  .primary {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    min-height: var(--control-h);
    padding: 0 var(--space-3);
    border: 0;
    border-radius: var(--radius-pill);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .primary:hover {
    background: var(--accent-strong);
  }

  .close {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    min-height: 26px;
    padding: 0 var(--space-2);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    font-size: var(--text-xs);
  }

  .close:hover {
    background: var(--hover);
    color: var(--text);
  }

  .link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .link:hover {
    text-decoration: underline;
  }

  .answers {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding-left: calc(32px + var(--space-3));
  }

  .answers .link {
    color: var(--muted);
    font-size: var(--text-md);
    font-weight: var(--weight-body);
  }

  .again {
    padding-top: var(--space-2);
    border-top: 1px solid var(--border);
    font-size: var(--text-xs);
  }

  .again .link {
    margin-left: var(--space-1);
    font-size: var(--text-xs);
  }

  .skip {
    color: var(--muted);
    font-weight: var(--weight-body);
  }

  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* Narrow: the notes and the heading's line give the names their room. */
  @container start (max-width: 460px) {
    .heading p,
    .count {
      display: none;
    }

    /* The note goes under the step's name, the arrow stays at the end. */
    .step {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      row-gap: 0;
    }

    .n,
    .chevron {
      grid-row: 1 / span 2;
    }

    .name {
      grid-column: 2;
    }

    .note {
      grid-area: 2 / 2;
    }

    .chevron {
      grid-column: 3;
    }

    .body,
    .tabs,
    .unlocked,
    .windows .hint {
      padding-left: 0;
    }
  }
</style>
