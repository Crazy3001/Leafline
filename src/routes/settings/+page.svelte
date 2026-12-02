<script lang="ts">
  // Settings: how the overlay looks, travel in routes, the hotkeys, downloaded data, and what
  // Leafline is.
  import { tip } from "$lib/tip.svelte";
  import {
    CarTaxiFront,
    Check,
    ClipboardCopy,
    Download,
    ExternalLink,
    FilePenLine,
    FolderOpen,
    History,
    LoaderCircle,
    RefreshCw,
    ScrollText,
    Play,
    RotateCcw,
    ShieldCheck,
    Square,
    Upload,
    X,
  } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { backend } from "$lib/api";
  import { can, isWeb } from "$lib/platform";
  import { base } from "$lib/base";
  import HotkeyButton from "$lib/components/HotkeyButton.svelte";
  import Logo from "$lib/components/Logo.svelte";
  import ReaderStatus from "$lib/components/ReaderStatus.svelte";
  import BackupRestore from "$lib/components/BackupRestore.svelte";
  import RecordsCompare from "$lib/components/RecordsCompare.svelte";
  import { RECORDS_NOTE, recordsSavedAt } from "$lib/recordsfile";
  import DataSources from "$lib/components/DataSources.svelte";
  import { IDEA_URL, reportUrl } from "$lib/feedback";
  import { DROPS_URL, OSMS_URL, WIKI_URL } from "$lib/mapdata.svelte";
  import { live, watchLive } from "$lib/readings.svelte";
  import { anyLook, forgetLooks, watchLooks } from "$lib/looks.svelte";
  import { changeSettings, display, hotkey, keyHint, keyName, usesNumpad, watchSettings } from "$lib/settings.svelte";
  import { watchTyping } from "$lib/typing";
  import Segmented from "$lib/ui/Segmented.svelte";
  import { websiteDesk } from "$lib/website/desk.svelte";
  import ThemePicker from "$lib/ui/ThemePicker.svelte";
  import { hudLook, setHudLook } from "$lib/hudlook.svelte";
  import type {
    RecordsSummary,
    GameWindow,
    HotkeyChoice,
    LiveChoice,
    ShortcutInfo,
    TravelChoice,
    TravelFile,
    TravelInfo,
    UpdateStatus,
  } from "$lib/types";

  const SECTIONS = [
    { id: "live", title: "Live reading" },
    { id: "reading", title: "Reading" },
    { id: "look", title: "Look" },
    { id: "overlay", title: "Overlay" },
    { id: "routes", title: "Routes" },
    { id: "hotkeys", title: "Hotkeys" },
    { id: "data", title: "Data" },
    { id: "feedback", title: "Feedback" },
    { id: "about", title: "About" },
  ].filter((section) => {
    // The website doesn't read the game, float over it or take hotkeys.
    if (section.id === "live") return can.liveReading;
    // The website's reading of a shared window, which has its own switches.
    if (section.id === "reading") return can.readWindow;
    if (section.id === "overlay") return can.pins;
    if (section.id === "hotkeys") return can.hotkeys;
    return true;
  });
  const PAUSE_AFTER = [10, 15, 30, 60, 120];

  let shortcuts = $state<ShortcutInfo[]>([]);
  let version = $state("");
  let update = $state<UpdateStatus>({ state: "off" });
  let updateError = $state<string | null>(null);
  let opacity = $state(100);
  let size = $state(100);
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let sizeTimer: ReturnType<typeof setTimeout> | undefined;
  let hotkeyError = $state<string | null>(null);
  let framesFolder = $state("");
  let copiedReport = $state<string | null>(null);
  let exported = $state<string | null>(null);
  let travel = $state<TravelInfo | null>(null);
  let downloading = $state(false);
  let travelError = $state<string | null>(null);

  const KINDS: { key: keyof Omit<TravelChoice, "enabled">; kind: TravelFile["services"][number]["kind"]; label: string; help: string }[] = [
    { key: "cabs", kind: "cab", label: "Taxis", help: "Regular Cab between towns, and Phil out of Lith Harbor" },
    { key: "vipCabs", kind: "vipCab", label: "VIP Cab", help: "Straight to Ant Tunnel Park, for a much higher fare" },
    { key: "scrolls", kind: "scroll", label: "Return scrolls", help: "To a town from any map, if you carry one" },
  ];

  const INTERVALS = [1, 2, 3, 5];
  let windows = $state<GameWindow[]>([]);
  let liveError = $state<string | null>(null);

  watchLooks();
  let forgetting = $state(false);
  async function forgetLook() {
    forgetting = true;
    try {
      await forgetLooks();
    } finally {
      forgetting = false;
    }
  }

  function setLive(change: Partial<LiveChoice>) {
    changeSettings({ live: { ...display.live, ...change } });
  }

  async function loadWindows() {
    windows = await backend.liveWindows();
  }

  /** "" is automatic, "saved" a picked window that isn't open, otherwise an index into `windows`. */
  const pickedWindow = $derived.by(() => {
    const w = display.live.window;
    if (!w) return "";
    const i = windows.findIndex((c) => c.title === w.title && c.class === w.class);
    return i >= 0 ? String(i) : "saved";
  });
  const autoWindow = $derived(windows.filter((w) => w.likelyGame));

  function pickWindow(value: string) {
    if (value === "saved") return;
    const w = value === "" ? null : windows[Number(value)];
    setLive({ window: w ? { title: w.title, class: w.class } : null });
  }

  const liveRunning = $derived(live.liveStatus.state === "reading" || live.liveStatus.state === "waiting");

  async function toggleLive() {
    liveError = null;
    try {
      if (liveRunning) await backend.stopLive();
      else await backend.startLive();
    } catch (e) {
      liveError = String(e);
    }
  }

  function setTravel(change: Partial<TravelChoice>) {
    changeSettings({ travel: { ...display.travel, ...change } });
  }

  function loadTravel() {
    backend.travelInfo().then((t) => (travel = t));
  }

  async function editTravel() {
    await backend.editTravelFile();
    loadTravel();
  }

  async function downloadTravel() {
    downloading = true;
    travelError = null;
    try {
      travel = await backend.downloadTravel();
    } catch (e) {
      travelError = `Couldn't download: ${e}`;
    } finally {
      downloading = false;
    }
  }

  function fetchedOn(seconds: number | undefined) {
    return seconds ? new Date(seconds * 1000).toLocaleDateString(undefined, { dateStyle: "medium" }) : "";
  }

  /** A service's routes, grouped by where they leave from: `Henesys → Perion, Ellinia`. */
  function routeLines(service: TravelFile["services"][number]) {
    const groups = new Map<string, string[]>();
    for (const route of service.routes) {
      const from = route.from ?? "Any map";
      const fare = route.fare ? ` (${route.fare.toLocaleString()})` : "";
      groups.set(from, [...(groups.get(from) ?? []), route.to + fare]);
    }
    return [...groups].map(([from, to]) => ({ from, to: to.join(", ") }));
  }

  // Your records as one file: a backup, or a way between the program, the website and another
  // computer. Opening one shows what it holds before anything changes; the records it replaces
  // are kept aside. Every window reloads once they're replaced (see the root layout).
  let recordsNote = $state<string | null>(null);
  let recordsWarn = $state(false);
  let pickedRecords = $state<RecordsSummary | null>(null);
  /** The records as they are now, beside a file or backup picked. */
  let currentRecords = $state<RecordsSummary | null>(null);
  let recordsBusy = $state(false);
  let showBackups = $state(false);
  /** When this browser last saved a records file (the website keeps its records in the browser). */
  const savedAt = isWeb ? recordsSavedAt() : null;
  /** Whether the browser has promised not to clear the site's storage on its own. */
  let persisted = $state<boolean | null>(null);
  onMount(() => {
    // A restore reloads every window; what it did is said once the page is back.
    const note = sessionStorage.getItem(RECORDS_NOTE);
    if (note) {
      sessionStorage.removeItem(RECORDS_NOTE);
      recordsNote = note;
    }
    if (isWeb) void navigator.storage?.persisted?.().then((p) => (persisted = p)).catch(() => {});
  });

  function describeRecords(s: RecordsSummary): string {
    const parts = [
      [s.sessions, "session"],
      [s.drops, "drop"],
      [s.builds, "build"],
      [s.notes, "note"],
      [s.spots, "saved spot"],
      [s.prices, "price"],
    ] as const;
    const said = parts.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}${n === 1 ? "" : "s"}`);
    return said.length ? said.join(", ") : "no records yet";
  }

  async function recordsWork(work: () => Promise<void>) {
    recordsBusy = true;
    recordsNote = null;
    recordsWarn = false;
    try {
      await work();
    } catch (err) {
      recordsNote = err instanceof Error ? err.message : String(err);
      recordsWarn = true;
    } finally {
      recordsBusy = false;
    }
  }

  const saveRecords = () =>
    recordsWork(async () => {
      const saved = await backend.saveRecords();
      if (saved) recordsNote = `Saved your records (${describeRecords(saved)})${isWeb ? " to your downloads" : ""}.`;
    });
  const pickRecords = () =>
    recordsWork(async () => {
      pickedRecords = await backend.pickRecords();
      currentRecords = pickedRecords ? await backend.recordsSummary().catch(() => null) : null;
    });
  const useRecords = () =>
    recordsWork(async () => {
      sessionStorage.setItem(RECORDS_NOTE, "Now using the records from that file. The ones you had are kept aside" + (isWeb ? "." : ": Backups lists them as Before your last restore or import."));
      await backend.useRecords();
      pickedRecords = null;
    });

  async function exportCsv(what: "sessions") {
    try {
      const rows = await backend.exportCsv(what);
      if (rows != null) exported = `Saved ${rows} row${rows === 1 ? "" : "s"}.`;
    } catch (e) {
      exported = `Couldn't export: ${e}`;
    }
  }

  /** When each hotkey last arrived, so the list can show it was received. */
  let received = $state<Record<string, number>>({});
  let now = $state(Date.now());

  // Clicks leave the game focused; typing in a box takes focus while it lasts.
  onMount(() => watchTyping());

  onMount(() => {
    const stopHotkeys = backend.onHotkey((action) => {
      received[action] = Date.now();
      now = Date.now();
      setTimeout(() => (now = Date.now()), 3100);
    });
    return () => {
      stopHotkeys.then((unlisten) => unlisten());
    };
  });

  onMount(() => {
    watchSettings();
    watchLive();
    loadWindows();
    backend.shortcuts().then((s) => (shortcuts = s));
    backend.version().then((v) => (version = v));
    backend.updateStatus().then((s) => (update = s));
    const stopUpdate = backend.onUpdateStatus((s) => (update = s));
    loadTravel();
    return () => {
      stopUpdate.then((stop) => stop());
    };
  });

  async function installNow() {
    updateError = null;
    try {
      await backend.installUpdate();
    } catch (e) {
      updateError = String(e);
    }
  }

  const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1);

  async function checkNow() {
    updateError = null;
    try {
      update = await backend.checkForUpdate();
    } catch (e) {
      updateError = String(e);
    }
  }

  /** One quiet line on where the update check stands, or null when there's nothing to say. */
  const updateLine = $derived.by(() => {
    switch (update.state) {
      case "checking":
        return "Checking GitHub…";
      case "upToDate":
        return `Up to date: ${update.latest} is the latest release.`;
      case "unavailable":
        return update.reason;
      case "failed":
        return `Couldn't check: ${update.message} It tries again at the next start.`;
      default:
        return null;
    }
  });

  // The folder follows the setting, including a change made in setup.
  $effect(() => {
    void display.framesFolder;
    backend.framesFolder().then((f) => (framesFolder = f));
  });

  async function pickFramesFolder() {
    const picked = await backend.pickFolder();
    if (picked) changeSettings({ framesFolder: picked });
  }

  /** OneDrive, Dropbox and Google Drive folders sync what is put in them off this PC. */
  const framesSync = $derived(/[\\/](OneDrive|Dropbox|Google Drive)[^\\/]*([\\/]|$)/i.test(framesFolder));

  $effect(() => {
    opacity = Math.round(display.opacity * 100);
    size = Math.round(display.scale * 100);
  });

  /** The text sizes on offer, as a share of the normal size. */
  const SIZES = [
    { id: 90, label: "Small" },
    { id: 100, label: "Normal" },
    { id: 115, label: "Large" },
    { id: 130, label: "Larger" },
  ];

  /** The offered size closest to the one set, for sizes picked before there were four. */
  function nearestSize(value: number) {
    return SIZES.reduce((best, s) => (Math.abs(s.id - value) < Math.abs(best - value) ? s.id : best), 100);
  }

  function slideSize(value: number) {
    size = value;
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => changeSettings({ scale: value / 100 }), 200);
  }

  async function setHotkeys(change: Partial<HotkeyChoice>) {
    hotkeyError = null;
    try {
      await changeSettings({ hotkeys: { ...display.hotkeys, ...change } });
    } catch (e) {
      hotkeyError = String(e);
      Object.assign(display, await backend.settings());
    }
    shortcuts = await backend.shortcuts();
  }

  function setKey(action: string, keys: string) {
    setHotkeys({ keys: { ...display.hotkeys.keys, [action]: keys } });
  }

  function useSuggested() {
    setHotkeys({ keys: Object.fromEntries(shortcuts.filter((s) => s.suggestedKeys).map((s) => [s.action, s.suggestedKeys])) });
  }

  /** Hotkeys holding Ctrl or Alt, which the game also sees while they are held. */
  const gameModifiers = $derived(shortcuts.filter((s) => /(^|\+)(Ctrl|Alt)\+/.test(s.keys)));

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(await backend.diagnostics());
      copiedReport = "Copied. It holds no names, chat or file paths; paste it into your bug report.";
    } catch (e) {
      copiedReport = `Couldn't copy: ${e}`;
    }
  }

  /** Saves the slider a moment after it stops moving; every window follows. */
  function slide(value: number) {
    opacity = value;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => changeSettings({ opacity: value / 100 }), 120);
  }

  const does = [
    "Reads what the game window shows, with the OCR built into Windows on this PC. Live reading can be turned off at the top of Settings.",
    "Shows map, monster, quest, skill and equipment facts from community data, downloaded only when you ask.",
    "Downloads the player-logged drop table from mapleclassic.wiki when you first need it, and who takes each quest in along with the map data. Both renew weekly and are looked up on this PC.",
    "Keeps your settings, sessions, notes, drop log and builds on this PC.",
    "Asks GitHub for the latest version number at startup, only if you turn the update check on below. That request carries nothing about the game or you.",
  ];
  const doesNot = [
    "Read or change the game's memory or files.",
    "Read, block or change the game's network traffic.",
    "Inject into the game or draw inside it. The overlay is a separate window.",
    "Press keys or click for you. Nothing is automated: no botting, macros or auto-potions.",
    "Save pictures of your game unless you press Save frame, or upload screenshots, readings or records anywhere.",
  ];
  // The website's own lists: it reads only a window the player shares, in the browser.
  const webDoes = [
    "Reads your name, level, EXP, mesos, map, Quest Helper and Pickup Log from the game window, only after you share it on Now (Read the game) and only until you stop. The picture is read in this browser and never leaves this computer.",
    "Downloads a text-reading model (about 10 MB, from this site, kept by your browser) the first time you share the game, to read the map's name and the Quest Helper's titles.",
    "Shows map, monster, quest, skill and equipment facts from community data, downloaded to this browser on your first visit.",
    "Keeps your settings, sessions, notes, drop log and builds in this browser on this computer.",
  ];
  const webDoesNot = [
    "Read or change the game's memory, files or network traffic.",
    "Press keys or click for you. Nothing is automated: no botting, macros or auto-potions.",
    "Keep pictures of your game, or send anything it reads, or your records, anywhere. No accounts, no analytics.",
  ];
  const credits = [
    {
      what: "Map, monster, NPC, quest, skill and equipment data",
      who: "OSMS Data Explorer",
      licence: "CC BY 4.0",
      url: OSMS_URL,
    },
    {
      what: "Monster drops",
      who: "StrategyWiki contributors",
      licence: "CC BY-SA 4.0",
      url: DROPS_URL,
    },
    {
      what: "Taxi routes and return scrolls",
      who: "mapleclassic.wiki contributors",
      licence: "CC BY-NC-SA 4.0",
      url: WIKI_URL,
    },
    { what: "Icons", who: "Lucide", licence: "ISC", url: "https://lucide.dev" },
    { what: "App framework", who: "Tauri", licence: "MIT / Apache-2.0", url: "https://tauri.app" },
    { what: "Interface", who: "Svelte", licence: "MIT", url: "https://svelte.dev" },
    // The website reads the minimap title with ocrs; the program uses Windows' own OCR.
    ...(isWeb
      ? [
          {
            what: "Reading the map's name (website)",
            who: "ocrs by Robert Knight, model trained on HierText",
            licence: "MIT / Apache-2.0; model data CC BY-SA 4.0",
            url: "https://github.com/robertknight/ocrs",
          },
        ]
      : []),
  ];

  /** The section at the top of the page, lit in the menu. */
  let reading = $state<string>(SECTIONS[0].id);
  function follow(main: HTMLElement) {
    const top = main.getBoundingClientRect().top + 60;
    let id = SECTIONS[0].id;
    for (const section of SECTIONS) {
      const el = document.getElementById(section.id);
      if (el && el.getBoundingClientRect().top <= top) id = section.id;
    }
    // At the bottom, the last section is the one being read even when it is short.
    if (main.scrollTop + main.clientHeight >= main.scrollHeight - 4) id = SECTIONS[SECTIONS.length - 1].id;
    reading = id;
  }
</script>

<svelte:head><title>Leafline — Settings</title></svelte:head>

<div class="page">
  <nav class="nav" aria-label="Settings sections">
    <div class="brand"><Logo size={18} /><span>Settings</span></div>
    {#if isWeb}<a href={import.meta.env.DEV && !__LEAFLINE_WEB__ ? `${base}/desk${location.search}` : `${base}/`}>← Back to Leafline</a>{/if}
    {#each SECTIONS as section (section.id)}
      <a href="#{section.id}" class:on={reading === section.id} aria-current={reading === section.id ? "true" : undefined}
        >{section.title}</a
      >
    {/each}
  </nav>

  <main onscroll={(e) => follow(e.currentTarget)}>
    {#if can.liveReading}
    <section id="live">
      <h2>Live reading</h2>
      <p class="lead">
        Leafline reads the game window the way OBS or Discord capture it. It only looks: no keys, clicks, memory, files or
        network traffic.
      </p>

      <div class="row">
        <label for="live">
          <span class="name">Live reading</span>
          <span class="help">Leafline is unofficial and Nexon hasn't approved overlays, so use it at your own risk.</span>
        </label>
        <div class="control">
          <input
            id="live"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.live.enabled}
            onchange={(e) => setLive({ enabled: e.currentTarget.checked })}
          />
        </div>
      </div>

      <fieldset class="live-options" disabled={!display.live.enabled}>
        <legend class="sr-only">Live reading options</legend>
        <div class="row">
          <label for="window">
            <span class="name">Game window</span>
            <span class="help">
              {#if display.live.window}
                Your pick is remembered, even after the game restarts.
              {:else if autoWindow.length === 1}
                Found: {autoWindow[0].title}, {autoWindow[0].width}×{autoWindow[0].height}.
              {:else if autoWindow.length > 1}
                More than one window looks like the game. Pick one.
              {:else}
                The game isn't running, or its window has an unusual name. Pick it once it's open.
              {/if}
            </span>
          </label>
          <div class="control picker">
            <select id="window" value={pickedWindow} onchange={(e) => pickWindow(e.currentTarget.value)}>
              <option value="">Find it automatically</option>
              {#if pickedWindow === "saved" && display.live.window}
                <option value="saved">{display.live.window.title} (not open)</option>
              {/if}
              {#each windows as w, i (w.id)}
                <option value={String(i)}>{w.title} · {w.width}×{w.height}</option>
              {/each}
            </select>
            <button
              class="btn icon-only"
              use:tip={"Look for windows again"}
              aria-label="Look for windows again"
              onclick={loadWindows}
            >
              <RefreshCw size={13} />
            </button>
          </div>
        </div>

        <div class="row">
          <div class="label">
            <span class="name">
              {#if live.liveStatus.state === "reading"}
                <span class="status on">Reading</span>{live.liveStatus.window}, {live.liveStatus.width}×{live.liveStatus
                  .height}
              {:else if live.liveStatus.state === "waiting"}
                <span class="status waiting">Waiting</span>
              {:else}
                <span class="status">Stopped</span>
              {/if}
            </span>
            <span class="help">
              {#if live.liveStatus.state === "reading"}
                {live.liveStatus.frames} reading{live.liveStatus.frames === 1 ? "" : "s"}, the last in {Math.round(
                  live.liveStatus.readMs,
                )} ms.
              {:else if live.liveStatus.state === "waiting"}
                {live.liveStatus.reason}
              {:else if live.liveStatus.state === "failed"}
                Stopped by an error: {live.liveStatus.message}
              {:else}
                Starting begins a new session.{#if hotkey("ToggleLive")}
                  {hotkey("ToggleLive")} starts and stops it from the game.{/if} It starts by itself with Leafline.
              {/if}
            </span>
          </div>
          <div class="control">
            <button class="btn" onclick={toggleLive}>
              {#if liveRunning}<Square size={13} />Stop{:else}<Play size={13} />Start{/if}
            </button>
          </div>
        </div>
        <details class="advanced">
          <summary>Advanced</summary>
        <div class="row">
          <label for="pickup-log">
            <span class="name">Count loot</span>
            <span class="help"
              >Reads the lines at the bottom right that say what you picked up, four times a second, for the Train tab's
              loot and profit. Off uses less CPU.</span
            >
          </label>
          <div class="control">
            <input
              id="pickup-log"
              class="switch"
              type="checkbox"
              role="switch"
              checked={display.live.pickupLog}
              onchange={(e) => setLive({ pickupLog: e.currentTarget.checked })}
            />
          </div>
        </div>

        <div class="row">
          <label for="item-tooltips">
            <span class="name">Item cards</span>
            <span class="help"
              >Rest the mouse on an item in game and its card comes up in Look up, read from the tooltip. Off, only
              the Read item hotkey{keyHint("ReadItem")} reads one.</span
            >
          </label>
          <div class="control">
            <input
              id="item-tooltips"
              class="switch"
              type="checkbox"
              role="switch"
              checked={display.live.itemTooltips}
              onchange={(e) => setLive({ itemTooltips: e.currentTarget.checked })}
            />
          </div>
        </div>

        <div class="row">
          <label for="character-windows">
            <span class="name">Stats and skills</span>
            <span class="help"
              >Open your Character Stat or Skill window and hold it still, and your build in the Character tab moves to
              what it shows. Off, only the hotkey{keyHint("ReadCharacter")} reads them.</span
            >
          </label>
          <div class="control">
            <input
              id="character-windows"
              class="switch"
              type="checkbox"
              role="switch"
              checked={display.live.characterWindows}
              onchange={(e) => setLive({ characterWindows: e.currentTarget.checked })}
            />
          </div>
        </div>
        <div class="row">
          <label for="character-look">
            <span class="name">Your character's look</span>
            <span class="help"
              >Open Character Info on your own character and hold it still, and Leafline uses the picture of them in it beside
              their name. Only your own: another player's window is never kept. The picture stays on this PC and isn't put
              on share cards.</span
            >
          </label>
          <div class="control">
            {#if anyLook()}<button class="btn" disabled={forgetting} onclick={forgetLook}>Forget saved look</button>{/if}
            <input
              id="character-look"
              class="switch"
              type="checkbox"
              role="switch"
              checked={display.live.characterLook !== false}
              onchange={(e) => setLive({ characterLook: e.currentTarget.checked })}
            />
          </div>
        </div>

        <div class="row">
          <label for="bag-check">
            <span class="name">Sell or keep</span>
            <span class="help"
              >Open your inventory on a tab and hold it still, and Look up says what to keep and what to sell to an NPC.
              Items are named by their pictures, downloaded from OSMS the first time; one it can't name for sure is
              listed as not recognised. Off, only the hotkey{keyHint("CheckBag")} checks it.</span
            >
          </label>
          <div class="control">
            <input
              id="bag-check"
              class="switch"
              type="checkbox"
              role="switch"
              checked={display.live.bagCheck}
              onchange={(e) => setLive({ bagCheck: e.currentTarget.checked })}
            />
          </div>
        </div>

        <div class="row">
          <label for="quest-window">
            <span class="name">Quest log</span>
            <span class="help"
              >Open your Quest window and scroll through it, and the Quests tab keeps what it lists. Only quests whose
              titles match the quest data are kept.</span
            >
          </label>
          <div class="control">
            <input
              id="quest-window"
              class="switch"
              type="checkbox"
              role="switch"
              checked={display.live.questWindow}
              onchange={(e) => setLive({ questWindow: e.currentTarget.checked })}
            />
          </div>
        </div>

        <div class="row">
          <div class="label" id="interval-label">
            <span class="name">Read every</span>
            <span class="help">Shorter catches quick changes; longer uses less CPU.</span>
          </div>
          <div class="control segmented" role="radiogroup" aria-labelledby="interval-label">
            {#each INTERVALS as seconds (seconds)}
              <button
                role="radio"
                aria-checked={display.live.interval === seconds}
                onclick={() => setLive({ interval: seconds })}>{seconds} s</button
              >
            {/each}
          </div>
        </div>

        <div class="row">
          <div class="label" id="pause-label">
            <span class="name">Pause tracking after</span>
            <span class="help">How long without EXP before the clock stops, so breaks don't lower your rates.</span>
          </div>
          <div class="control segmented" role="radiogroup" aria-labelledby="pause-label">
            {#each PAUSE_AFTER as seconds (seconds)}
              <button
                role="radio"
                aria-checked={display.live.pauseAfter === seconds}
                onclick={() => setLive({ pauseAfter: seconds })}>{seconds} s</button
              >
            {/each}
          </div>
        </div>

        </details>
      </fieldset>
      {#if liveError}<p class="note warn">{liveError}</p>{/if}
      {#if live.liveStatus.state === "reading" && live.liveStatus.smoothedUi}
        <p class="note">
          The game's UI Size is Default Ratio, which smooths its text: some readings, such as loot names, may be missed.
          UI Size: Ideal Ratio, in the game's Graphics options, reads best.
        </p>
      {/if}
      {#if live.liveStatus.state === "reading" && live.liveStatus.hdr}
        <p class="note warn">
          Windows HDR is on for the game's display, which washes the picture out and spoils readings. Turn HDR off in
          Windows display settings, then restart the game.
        </p>
      {/if}
      <p class="note">
        Works windowed and in Full Screen. Pictures stay in memory unless you save one{keyHint("SaveFrame")}.
      </p>
      <h3 id="sees">What Leafline sees</h3>
      <ReaderStatus />
    </section>
    {/if}

    {#if can.readWindow}
    <section id="reading">
      <h2>Reading</h2>
      <p class="lead">What Leafline reads from the game window you share with this page. It only looks at the picture, which stays on this computer.</p>
      <div class="row">
        <label for="web-pickup-log">
          <span class="name">Count loot</span>
          <span class="help"
            >Reads the lines at the bottom right that say what you picked up, four times a second, for the Train tab's loot
            and profit. Off uses less CPU.</span
          >
        </label>
        <div class="control">
          <input
            id="web-pickup-log"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.live.pickupLog}
            onchange={(e) => setLive({ pickupLog: e.currentTarget.checked })}
          />
        </div>
      </div>
      <div class="row">
        <label for="web-item-tooltips">
          <span class="name">Item cards</span>
          <span class="help"
            >Rest the mouse on an item in game and its card comes up in Look up. Its name and stats are read from the
            tooltip; a stat that can't be read for sure shows the item's usual value instead, and an item it can't name
            for sure shows no card.</span
          >
        </label>
        <div class="control">
          <input
            id="web-item-tooltips"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.live.itemTooltips}
            onchange={(e) => setLive({ itemTooltips: e.currentTarget.checked })}
          />
        </div>
      </div>
      <div class="row">
        <label for="web-character-windows">
          <span class="name">Stats and skills</span>
          <span class="help"
            >Open your Character Stat or Skill window and hold it still, and your build in the Character tab moves to what it
            shows. A skill whose name can't be read for sure is left as your build had it.</span
          >
        </label>
        <div class="control">
          <input
            id="web-character-windows"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.live.characterWindows}
            onchange={(e) => setLive({ characterWindows: e.currentTarget.checked })}
          />
        </div>
      </div>
      <div class="row">
        <label for="web-character-look">
          <span class="name">Your character's look</span>
          <span class="help"
            >Open Character Info on your own character and hold it still, and Leafline uses the picture of them in it beside
            their name. Only your own: another player's window is never kept. The picture stays on this PC and isn't put
            on share cards.</span
          >
        </label>
        <div class="control">
          {#if anyLook()}<button class="btn" disabled={forgetting} onclick={forgetLook}>Forget saved look</button>{/if}
          <input
            id="web-character-look"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.live.characterLook !== false}
            onchange={(e) => setLive({ characterLook: e.currentTarget.checked })}
          />
        </div>
      </div>
      <div class="row">
        <label for="web-worn-gear">
          <span class="name">What you wear</span>
          <span class="help"
            >Open your Equipment window on the Equip tab and hold it still, and Leafline names what each slot holds and
            keeps your build's worn gear in step. Hover a worn item in game to read that copy's own stats.</span
          >
        </label>
        <div class="control">
          <input
            id="web-worn-gear"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.live.wornGear !== false}
            onchange={(e) => setLive({ wornGear: e.currentTarget.checked })}
          />
        </div>
      </div>
      <div class="row">
        <label for="web-bag-check">
          <span class="name">Sell or keep</span>
          <span class="help"
            >Open your inventory on a tab and hold it still, and Look up says what to keep and what to sell to an NPC. Items
            are named by their pictures, downloaded from OSMS the first time; one it can't name for sure is listed as not
            recognised.</span
          >
        </label>
        <div class="control">
          <input
            id="web-bag-check"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.live.bagCheck}
            onchange={(e) => setLive({ bagCheck: e.currentTarget.checked })}
          />
        </div>
      </div>
      <div class="row">
        <label for="web-quest-window">
          <span class="name">Quest log</span>
          <span class="help"
            >Open your Quest window and scroll through it, and the Quests tab keeps what it lists. Only quests whose titles
            match the quest data are kept, and the detail pane on the right isn't read.</span
          >
        </label>
        <div class="control">
          <input
            id="web-quest-window"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.live.questWindow}
            onchange={(e) => setLive({ questWindow: e.currentTarget.checked })}
          />
        </div>
      </div>
      <h3 id="sees">What Leafline sees</h3>
      <ReaderStatus />
    </section>
    {/if}

    <section id="look">
      <h2>Look</h2>
      <p class="lead">{websiteDesk() ? "Choose a theme for the website." : "Four looks over the same layout. Pick one; every Leafline window changes at once."}</p>
      <ThemePicker />
    </section>

    {#if can.pins}
    <section id="overlay">
      <h2>Overlay</h2>
      <p class="lead">How the overlay and pinned panels look over the game.</p>

      <div class="row">
        <label for="opacity">
          <span class="name">Opacity</span>
          <span class="help">Lower it to see more of the game behind the panels.</span>
        </label>
        <div class="control slider">
          <input
            id="opacity"
            type="range"
            min="40"
            max="100"
            step="5"
            value={opacity}
            oninput={(e) => slide(Number(e.currentTarget.value))}
          />
          <span class="value tabular">{opacity}%</span>
        </div>
      </div>

      <div class="row">
        <div class="label">
          <span class="name">Text size</span>
          <span class="help">Text and controls in the overlay and pinned panels.</span>
        </div>
        <div class="control">
          <Segmented
            label="Text size"
            value={nearestSize(size)}
            options={SIZES}
            onchange={(value) => slideSize(value)}
          />
        </div>
      </div>

      <div class="row">
        <div class="label">
          <span class="name">Compact overlay</span>
          <span class="help">Focus is a card with EXP, both rates, the next step and your quest. Classic is the one-line strip.</span>
        </div>
        <div class="control">
          <Segmented
            label="Compact overlay look"
            value={hudLook.value}
            options={[
              { id: "focus", label: "Focus" },
              { id: "classic", label: "Classic" },
            ]}
            onchange={(value) => setHudLook(value)}
          />
        </div>
      </div>

      <div class="row">
        <label for="on-top">
          <span class="name">Always on top</span>
          <span class="help">Keep the overlay and pinned panels above the game.</span>
        </label>
        <div class="control">
          <input
            id="on-top"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.alwaysOnTop}
            onchange={(e) => changeSettings({ alwaysOnTop: e.currentTarget.checked })}
          />
        </div>
      </div>

      <div class="row">
        <label for="keep-focus">
          <span class="name">Keep the game focused</span>
          <span class="help">Clicking Leafline's windows doesn't take your keys away from the game. Typing in a box still works.</span>
        </label>
        <div class="control">
          <input
            id="keep-focus"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.keepGameFocus}
            onchange={(e) => changeSettings({ keepGameFocus: e.currentTarget.checked })}
          />
        </div>
      </div>

      <div class="preview" style:opacity={display.opacity}>
        <span class="eyebrow">Preview</span>
        <span class="sample">Lv 30 · 22.6k EXP / hr</span>
      </div>
    </section>
    {/if}

    <section id="routes">
      <h2>Routes</h2>
      <p class="lead">
        Routes count portals. Turn on travel to count a taxi ride or a return scroll as one step too. Leafline only shows
        the way; it never moves your character.
      </p>

      <div class="row">
        <label for="travel">
          <span class="name">Taxis and return scrolls</span>
          <span class="help">Used in routes, training spots and quest hints.</span>
        </label>
        <div class="control">
          <input
            id="travel"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.travel.enabled}
            onchange={(e) => setTravel({ enabled: e.currentTarget.checked })}
          />
        </div>
      </div>

      <fieldset class="kinds" disabled={!display.travel.enabled}>
        <legend class="sr-only">Kinds of travel</legend>
        {#each KINDS as kind (kind.key)}
          <label class="kind">
            <input
              type="checkbox"
              checked={display.travel[kind.key]}
              onchange={(e) => setTravel({ [kind.key]: e.currentTarget.checked })}
            />
            <span class="kind-icon">{#if kind.kind === "scroll"}<ScrollText size={13} />{:else}<CarTaxiFront size={13} />{/if}</span>
            <span>
              <span class="name">{kind.label}</span>
              <span class="help">{kind.help}</span>
            </span>
          </label>
        {/each}
      </fieldset>

      {#if travel && display.travel.enabled}
        <p class="note">
          {#if travel.origin === "none"}Download the taxis and scrolls under <a href="#data">Data</a> to use them.{:else}Taxis and
            scrolls are kept up to date under <a href="#data">Data</a>.{/if}
        </p>
      {/if}

      {#if travel?.file}
        <details class="connections">
          <summary>
            The connections ({travel.file.services.length}){#if travel.origin === "custom"}<span class="badge travel tag">your copy</span>{/if}
          </summary>
          <ul>
            {#each travel.file.services as service (service.name)}
              <li>
                <div class="service-head">
                  <span class="kind-icon"
                    >{#if service.kind === "scroll"}<ScrollText size={12} />{:else}<CarTaxiFront size={12} />{/if}</span
                  >
                  <span class="name">{service.name}</span>
                  <button class="link source" onclick={() => backend.openLink(service.source)}>
                    Source<ExternalLink size={11} />
                  </button>
                </div>
                {#if service.note}<p class="help">{service.note}</p>{/if}
                {#each routeLines(service) as line (line.from)}
                  <p class="route-line"><span class="from">{line.from}</span> → {line.to}</p>
                {/each}
              </li>
            {/each}
          </ul>
          {#if travel.missing?.length}
            <p class="note warn">
              Not found in the map data, so left out of routes: {travel.missing.join(", ")}.
            </p>
          {/if}
        </details>
      {/if}
      {#if travel}
        {#if travel.error}
          <p class="note warn">Your travel file couldn't be read, so it isn't used: {travel.error}</p>
        {/if}
        {#if can.dataFolder}
        <div class="row">
          <div class="label">
            <span class="name">Edit the connections</span>
            <span class="help">
              Opens your own copy{travel.origin === "wiki" ? ", made from the download" : ""}, which then replaces it.
              Fares are in mesos at level 20 and up. Delete your copy to go back to the download.
            </span>
          </div>
          <div class="control">
            <button class="btn" onclick={editTravel}><FilePenLine size={13} />Edit file</button>
          </div>
        </div>
        {/if}
        <p class="note">
          Taxi routes, fares and scrolls are what players recorded on mapleclassic.wiki (CC BY-NC-SA 4.0), not the game's
          data, and may change. Check them in game.
        </p>
      {/if}
    </section>

    {#if can.hotkeys}
    <section id="hotkeys">
      <h2>Hotkeys</h2>
      <p class="lead">
        They work while you play. Use Win with a numpad key or an F-key, such as Win+Num 0: the game can't bind Win, and a key on its own
        may never reach Leafline while the game is in front.
      </p>
      <div class="row">
        <label for="hotkeys">
          <span class="name">Hotkeys</span>
          <span class="help">Click one to change it, then press the keys. Esc cancels; Backspace clears it.</span>
        </label>
        <div class="control">
          <input
            id="hotkeys"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.hotkeys.enabled}
            onchange={(e) => setHotkeys({ enabled: e.currentTarget.checked })}
          />
        </div>
      </div>
      {#snippet keyRow(shortcut: (typeof shortcuts)[number])}
          <div>
            <dt>
              {shortcut.label}
              {#if received[shortcut.action] && now - received[shortcut.action] < 3000}
                <span class="received"><Check size={11} />Received</span>
              {/if}
            </dt>
            <dd>
              <HotkeyButton
                keys={shortcut.keys}
                taken={shortcut.taken}
                label={shortcut.label}
                disabled={!display.hotkeys.enabled}
                onchange={(keys) => setKey(shortcut.action, keys)}
              />
            </dd>
          </div>
      {/snippet}
      <dl class="keys">
        {#each shortcuts.filter((s) => s.inSetup) as shortcut (shortcut.action)}{@render keyRow(shortcut)}{/each}
      </dl>
      <details class="advanced">
        <summary>More hotkeys ({shortcuts.filter((s) => !s.inSetup).length})</summary>
        <dl class="keys">
          {#each shortcuts.filter((s) => !s.inSetup) as shortcut (shortcut.action)}{@render keyRow(shortcut)}{/each}
        </dl>
      </details>
      {#if hotkeyError}<p class="note warn">{hotkeyError}</p>{/if}
      {#if shortcuts.some((s) => s.taken)}
        <p class="note warn">
          Another program on this PC already uses {shortcuts
            .filter((s) => s.taken)
            .map((s) => keyName(s.keys))
            .join(", ")}, so those hotkeys do nothing. Pick other keys.
        </p>
      {/if}
      {#if usesNumpad(display.hotkeys.keys)}
        <p class="note">Numpad keys only work while Num Lock is on.</p>
      {/if}
      <p class="note">
        To check a hotkey, click into the game and press it there: "Received" shows beside it here. One that only works
        with this window in front won't work while you play.
      </p>
      {#if gameModifiers.length}
        <p class="note warn">
          The game also sees Ctrl and Alt while you hold them, so {gameModifiers.map((s) => s.label.toLowerCase()).join(", ")}
          can make your character attack or jump if those are your keys. Win with an F-key avoids that.
        </p>
      {/if}
      <div class="reset-keys">
        <button class="btn" onclick={useSuggested}>Use the suggested keys</button>
        {#if Object.values(display.hotkeys.keys).some(Boolean)}
          <button class="btn" onclick={() => setHotkeys({ keys: {} })}>Clear all</button>
        {/if}
      </div>
    </section>
    {/if}

    <section id="data">
      <h2>Data</h2>
      <DataSources bind:travel />

      <div class="row">
        <div class="label">
          <span class="name">Your records</span>
          <span class="help">Your saved sessions, as CSV for a spreadsheet.</span>
        </div>
        <div class="control exports">
          <button class="btn" onclick={() => exportCsv("sessions")}><Download size={13} />Sessions</button>
        </div>
      </div>
      {#if exported}<p class="note">{exported}</p>{/if}

      <div class="row">
        <div class="label">
          <span class="name">Records file</span>
          <span class="help">
            Everything you recorded in one file: sessions, drops, builds, notes, spots and prices. Keep it as a backup,
            or open it in the {isWeb ? "Windows program" : "website"} or on another computer. Map data isn't in it.
            {#if isWeb}
              <strong class="keep">
                This site keeps your records in this browser, which can clear them (clearing browsing data or site data does).
                Save a records file now and then and keep it somewhere safe.
              </strong>
              {savedAt ? `Last saved from this browser on ${new Date(savedAt).toLocaleDateString()}.` : "Not saved from this browser yet."}
              {#if persisted === false}This browser hasn't promised to keep them.{/if}
            {/if}
          </span>
        </div>
        <div class="control exports">
          <button class="btn" onclick={saveRecords} disabled={recordsBusy}><Download size={13} />Save</button>
          <button class="btn" onclick={pickRecords} disabled={recordsBusy}><Upload size={13} />Open…</button>
        </div>
      </div>
      {#if pickedRecords}
        <RecordsCompare
          title="That file"
          incoming={pickedRecords}
          current={currentRecords}
          busy={recordsBusy}
          onuse={useRecords}
          oncancel={() => (pickedRecords = null)}
        />
      {/if}
      {#if recordsNote}<p class="note" class:warn={recordsWarn}>{recordsNote}</p>{/if}

      {#if can.dataFolder}
        <div class="row">
          <div class="label">
            <span class="name">Backups</span>
            <span class="help">
              A copy of your records each day Leafline opens, the last 7. Look at one beside your records now, and restore
              it if something went wrong: the records you have are kept aside first.
            </span>
          </div>
          <div class="control">
            <button class="button" aria-expanded={showBackups} onclick={() => (showBackups = !showBackups)}>
              <History size={13} />{showBackups ? "Hide" : "Show"}
            </button>
          </div>
        </div>
        {#if showBackups}<BackupRestore onrestored={(m) => (recordsNote = m)} />{/if}
      {/if}

      {#if can.dataFolder}
      <div class="row">
        <div class="label">
          <span class="name">Data folder</span>
          <span class="help">Your records, settings and the last 7 daily backups of your records.</span>
        </div>
        <div class="control">
          <button class="btn" onclick={() => backend.openDataFolder()}><FolderOpen size={13} />Open</button>
        </div>
      </div>

      <div class="row">
        <div class="label">
          <span class="name">Saved pictures</span>
          <span class="help">
            Where Save frame puts pictures of the game{display.framesFolder ? "" : ", a folder on this PC that doesn't sync"}:
            <span class="path">{framesFolder}</span>
          </span>
        </div>
        <div class="control exports">
          <button class="btn" onclick={() => backend.openFramesFolder()}><FolderOpen size={13} />Open</button>
          <button class="btn" onclick={pickFramesFolder}>Change…</button>
          {#if display.framesFolder}
            <button
              class="btn icon-only"
              use:tip={"Back to the local folder"}
              aria-label="Back to the local folder"
              onclick={() => changeSettings({ framesFolder: null })}><RotateCcw size={13} /></button
            >
          {/if}
        </div>
      </div>
      {#if framesSync}
        <p class="note warn">
          This folder looks like it syncs to the cloud, so saved pictures of your game would leave this PC.
        </p>
      {/if}
      {/if}
    </section>

    <section id="feedback">
      <h2>Feedback</h2>
      <p class="lead">
        Leafline is a work in progress, and reports of what it reads wrong are what make it better. Both forms are on
        GitHub and need a free account. Leafline never sends anything itself.
      </p>

      <div class="row">
        <div class="label">
          <span class="name">Report a problem</span>
          <span class="help">A misread, a crash, or something that doesn't do what it says.</span>
        </div>
        <div class="control">
          <button class="btn" onclick={() => backend.openLink(reportUrl(version))}>
            Open the form<ExternalLink size={11} />
          </button>
        </div>
      </div>

      <div class="row">
        <div class="label">
          <span class="name">Bug report details</span>
          <span class="help">
            Copies how Leafline is doing, to paste into the form. No names, chat or file paths.
          </span>
        </div>
        <div class="control">
          <button class="btn" onclick={copyReport}><ClipboardCopy size={13} />Copy</button>
        </div>
      </div>
      {#if copiedReport}<p class="note">{copiedReport}</p>{/if}

{#if can.dataFolder}
      <div class="row">
        <div class="label">
          <span class="name">A picture of the misread</span>
          <span class="help">
            The camera button on the overlay saves the picture Leafline last read. It shows your game, so crop out
            names and chat before attaching it.
          </span>
        </div>
        <div class="control">
          <button class="btn" onclick={() => backend.openFramesFolder()}><FolderOpen size={13} />Open</button>
        </div>
      </div>
      {/if}

      {#if can.liveReading && import.meta.env.DEV}
      <div class="row">
        <div class="label">
          <span class="name">Capture test</span>
          <span class="help">
            For developers, in dev builds only: the website's screen-reading check. A test pattern window, saving the
            game's frames beside the website's, and comparing them.
          </span>
        </div>
        <div class="control">
          <button class="btn" onclick={() => import("$lib/capture/program").then((p) => p.openCaptureTest())}>
            Open
          </button>
        </div>
      </div>
      {/if}

      <div class="row">
        <div class="label">
          <span class="name">Suggest an idea</span>
          <span class="help">Something you'd like Leafline to do.</span>
        </div>
        <div class="control">
          <button class="btn" onclick={() => backend.openLink(IDEA_URL)}>Open the form<ExternalLink size={11} /></button>
        </div>
      </div>
    </section>

    <section id="about">
      <h2>About Leafline</h2>
      <p class="lead">
        A free, unofficial overlay for MapleStory Classic{version ? `, version ${version}` : ""}. It is not made,
        endorsed or supported by Nexon.
      </p>

      {#if update.state === "available"}
        {@const notes = update.url}
        <div class="update" role="status">
          <span>Leafline {update.latest} is out. You have {update.current}.</span>
          {#if update.installable}
            <button class="btn" onclick={installNow}><Download size={12} />Download and install</button>
          {/if}
          <button class="link" onclick={() => backend.openLink(notes)}>Release notes<ExternalLink size={11} /></button>
          <span class="update-note">
            {#if update.installable}
              Downloads the installer from GitHub, checks it against the release's SHA-256 and runs it only if they match.
              Leafline closes while it installs; your records and settings stay.
            {:else}
              This release has no installer Leafline can check, so download it from the release page.
            {/if}
          </span>
          {#if update.problem}<span class="update-note warn">{update.problem}</span>{/if}
        </div>
      {:else if update.state === "downloading"}
        <div class="update" role="status">
          <span>
            Downloading Leafline {update.latest}…
            <span class="tabular"
              >{megabytes(update.received)}{#if update.total}&nbsp;of {megabytes(update.total)}{/if} MB</span
            >
          </span>
        </div>
      {:else if update.state === "installing"}
        <div class="update" role="status">
          <span>The installer for Leafline {update.latest} checked out and is starting. Leafline is closing.</span>
        </div>
      {/if}

      <div class="policy">
        <ShieldCheck size={16} />
        <p>
          {#if isWeb}
            <strong>Reads only a window you share.</strong> Share the game window on Now and the page reads your level
            and EXP from it, in this browser; otherwise you type what it needs. Nothing read and none of your records
            are ever sent anywhere; save your records to a file now and then, since a browser can clear a site's
            storage. Leafline is unofficial and Nexon hasn't approved it; use it at your own risk.
          {:else}
            <strong>Read-only.</strong> Leafline reads the game window while live reading is on, and nothing else of the
            game. Nexon hasn't said whether read-only overlays are allowed; use Leafline at your own risk.
          {/if}
        </p>
      </div>

      <div class="lists">
        <div>
          <h3>What it does</h3>
          <ul>
            {#each isWeb ? webDoes : does as item}<li><span class="mark good"><Check size={12} /></span>{item}</li>{/each}
          </ul>
        </div>
        <div>
          <h3>What it never does</h3>
          <ul>
            {#each isWeb ? webDoesNot : doesNot as item}<li><span class="mark bad"><X size={12} /></span>{item}</li>{/each}
          </ul>
        </div>
      </div>

{#if !isWeb}
      <div class="row">
        <label for="update-check">
          <span class="name">Check for updates</span>
          <span class="help">
            At startup, asks GitHub for the number of the latest release and says here if it's newer. Nothing about the
            game or you is sent. An update is downloaded and installed only when you press Download and install.
          </span>
          {#if display.updateCheck && updateLine}<span class="help status">{updateLine}</span>{/if}
          {#if updateError}<span class="help warn">{updateError}</span>{/if}
        </label>
        <div class="control">
          {#if display.updateCheck}
            <button class="btn" onclick={checkNow} disabled={update.state === "checking"}>Check now</button>
          {/if}
          <input
            id="update-check"
            class="switch"
            type="checkbox"
            role="switch"
            checked={display.updateCheck}
            onchange={(e) => changeSettings({ updateCheck: e.currentTarget.checked })}
          />
        </div>
      </div>

      <div class="row">
        <div class="label">
          <span class="name">First-launch setup</span>
          <span class="help">Hotkeys, game settings that help Leafline read, how to show it, and the map data.</span>
        </div>
        <div class="control">
          <button class="btn" onclick={() => backend.showSetup()}>Run setup again</button>
        </div>
      </div>
      {/if}

      <h3>Credits and licences</h3>
      <table class="credits">
        <tbody>
          {#each credits as credit (credit.who)}
            <tr>
              <td>{credit.what}</td>
              <td>
                <button class="link" onclick={() => backend.openLink(credit.url)}>
                  {credit.who}<ExternalLink size={11} />
                </button>
              </td>
              <td class="licence">{credit.licence}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="note">
        Monster drop rates are what players logged, not the game's own tables. Game numbers can differ in Classic; trust
        the game's own tooltips when they disagree. MapleStory is a trademark of Nexon.
      </p>
    </section>
  </main>
</div>

<style>
  :global(body) {
    background: var(--bg);
  }

  .received {
    display: inline-flex;
    align-items: center;
    gap: var(--space-0-5);
    margin-left: var(--space-2);
    color: var(--good);
    font-size: var(--text-md);
  }

  .reset-keys {
    display: flex;
    gap: var(--space-1-5);
    margin-top: var(--space-2);
  }

  .path {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    word-break: break-all;
  }

  .page {
    display: grid;
    grid-template-columns: 150px 1fr;
    height: calc(100vh / var(--page-zoom, 1));
  }

  /* The menu in the windows' header colours, as setup's steps are. */
  .nav {
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
    padding: var(--space-4) var(--space-3);
    border-right: 1px solid var(--border);
    background: var(--header-bg);
    color: var(--header-text);
  }

  .brand {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0 var(--space-2) var(--space-3);
    font-family: var(--font-display);
    font-weight: var(--weight-strong);
  }

  .nav a {
    padding: var(--space-1-5) var(--space-3);
    border-radius: var(--radius-pill);
    color: var(--header-muted);
    text-decoration: none;
  }

  .nav a:hover,
  .nav a:focus-visible {
    background: var(--header-hover);
    color: var(--header-text);
    outline: none;
  }

  .nav a.on {
    background: var(--accent);
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
  }

  main {
    overflow-y: auto;
    padding: var(--space-1-5) var(--space-8) var(--space-10);
    scroll-behavior: smooth;
  }

  section {
    padding: var(--space-5) 0 var(--space-2);
    border-bottom: 1px solid var(--border);
  }

  section:last-child {
    border-bottom: 0;
  }

  h2 {
    margin: 0 0 var(--space-1);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
  }

  h3 {
    margin: var(--space-4) 0 var(--space-2);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  .lead {
    margin: 0 0 var(--space-3);
    color: var(--muted);
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    padding: var(--space-3) 0;
  }

  .row + .row {
    border-top: 1px solid var(--border);
  }

  .row label,
  .label {
    display: grid;
    gap: var(--space-0-5);
  }

  .name {
    font-weight: var(--weight-body);
  }

  .help {
    color: var(--faint);
    font-size: var(--text-md);
  }

  .control {
    flex: none;
  }

  .slider {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .slider input {
    width: 180px;
    accent-color: var(--accent);
  }

  .value {
    width: 38px;
    color: var(--muted);
    text-align: right;
  }

  .segmented {
    display: flex;
    padding: var(--space-0-5);
    border-radius: var(--radius-sm);
    background: var(--hover);
  }

  .segmented button {
    padding: var(--space-1) var(--space-3);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .segmented button[aria-checked="true"] {
    background: var(--surface-3);
    color: var(--text);
  }

  .segmented button:focus-visible,
  .link:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  /* The same switch as src/lib/ui/Switch.svelte, on a checkbox so labels still work. */
  .switch {
    appearance: none;
    position: relative;
    flex: none;
    width: 36px;
    height: 20px;
    margin: 0;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-pill);
    background: var(--surface-3);
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.35);
    cursor: pointer;
    transition: background 0.12s ease;
  }

  .switch::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--muted);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
    transition: transform 0.12s ease;
  }

  .switch:checked {
    border-color: var(--accent);
    background: var(--accent);
  }

  .switch:checked::after {
    transform: translateX(16px);
    background: #fff;
  }

  @media (prefers-reduced-motion: reduce) {
    .switch,
    .switch::after {
      transition: none;
    }
  }

  .switch:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  /* Settings most players never need, folded away. */
  .advanced {
    margin: var(--space-1) 0 0;
    border-top: 1px solid var(--border);
  }

  .advanced > summary {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    padding: var(--space-2) 0;
    color: var(--muted);
    font-size: var(--text-md);
    cursor: pointer;
    list-style: none;
  }

  .advanced > summary::-webkit-details-marker {
    display: none;
  }

  .advanced > summary::before {
    content: "";
    width: 6px;
    height: 6px;
    border-right: 1.5px solid currentColor;
    border-bottom: 1.5px solid currentColor;
    transform: rotate(-45deg);
    transition: transform 0.12s ease;
  }

  .advanced[open] > summary::before {
    transform: rotate(45deg);
  }

  .advanced > summary:hover {
    color: var(--text);
  }

  .kinds {
    display: grid;
    gap: var(--space-0-5);
    margin: 0 0 var(--space-1-5);
    padding: 0;
    border: 0;
  }

  .kinds:disabled {
    opacity: 0.45;
  }

  .kind {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    padding: var(--space-1-5) 0;
    cursor: pointer;
  }

  .kind input {
    margin: var(--space-0-5) 0 0;
    accent-color: var(--accent);
  }

  .kind > span:last-child {
    display: grid;
    gap: 1px;
  }

  .kind-icon {
    display: inline-grid;
    flex: none;
    margin-top: 1px;
    color: var(--travel);
  }

  .connections {
    margin: var(--space-1) 0 var(--space-0-5);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }

  .connections summary {
    color: var(--muted);
    cursor: pointer;
  }

  .connections ul {
    display: grid;
    gap: var(--space-2);
    margin: var(--space-2) 0 0;
    padding: 0;
    list-style: none;
  }

  .connections li {
    display: block;
    color: var(--text);
  }

  .service-head {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
  }

  .source {
    margin-left: auto;
    font-size: var(--text-md);
  }

  .connections .help,
  .route-line {
    margin: var(--space-0-5) 0 0 18px;
  }

  .route-line {
    color: var(--muted);
    font-size: var(--text-md);
  }

  .route-line .from {
    color: var(--text);
  }

  .tag {
    margin-left: var(--space-2);
  }

  .note.warn {
    color: var(--warn);
  }


  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }

  .exports {
    display: flex;
    gap: var(--space-1-5);
  }

  .keep {
    display: block;
    margin: var(--space-1) 0 var(--space-0-5);
    color: var(--text);
    font-weight: 500;
  }

  .button {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    padding: 5px var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    cursor: pointer;
  }

  .button:hover {
    border-color: var(--accent);
  }

  .button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .preview {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: var(--space-1-5) 0 var(--space-3);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    background: var(--glass);
  }

  .sample {
    font-weight: var(--weight-strong);
  }

  .keys {
    display: grid;
    gap: var(--space-0-5);
    margin: 0;
  }

  .keys div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-1-5) 0;
  }

  .keys div + div {
    border-top: 1px solid var(--border);
  }

  dt {
    color: var(--text);
  }

  dd {
    display: flex;
    align-items: center;
    gap: var(--space-0-5);
    margin: 0;
  }

  .note {
    margin: var(--space-2) 0 var(--space-3);
    color: var(--faint);
    font-size: var(--text-md);
  }


  .policy {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid color-mix(in srgb, var(--good) 30%, transparent);
    border-radius: var(--radius);
    background: var(--good-soft);
    color: var(--muted);
  }

  .policy :global(svg) {
    flex: none;
    margin-top: var(--space-0-5);
    color: var(--good);
  }

  .policy p {
    margin: 0;
  }

  .policy strong {
    color: var(--good);
  }

  .live-options {
    margin: 0;
    padding: 0;
    border: 0;
    border-top: 1px solid var(--border);
    transition: opacity 0.15s ease;
  }

  .live-options:disabled {
    opacity: 0.45;
  }

  .picker {
    display: flex;
    gap: var(--space-1-5);
  }

  .picker select {
    width: 260px;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
  }

  .picker select:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .icon-only {
    padding: var(--space-1) var(--space-2);
  }

  .status {
    display: inline-block;
    margin-right: var(--space-1-5);
    padding: 0 var(--space-2);
    border-radius: var(--radius-sm);
    background: var(--hover);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .status.on {
    background: var(--good-soft);
    color: var(--good);
  }

  .status.waiting {
    background: var(--warn-soft);
    color: var(--warn);
  }

  .lists {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-5);
  }

  ul {
    display: grid;
    gap: var(--space-1-5);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    gap: var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .mark {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: var(--radius-sm);
  }

  .mark.good {
    color: var(--good);
    background: var(--good-soft);
  }

  .mark.bad {
    color: var(--bad);
    background: color-mix(in srgb, var(--bad) 13%, transparent);
  }

  .credits {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-md);
  }

  .credits td {
    padding: var(--space-1-5) 0;
    border-top: 1px solid var(--border);
    color: var(--muted);
  }

  .credits tr:first-child td {
    border-top: 0;
  }

  .credits td + td {
    padding-left: var(--space-3);
    white-space: nowrap;
  }

  .licence {
    text-align: right;
    color: var(--faint);
  }

  .link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text);
    cursor: pointer;
  }

  .link:hover {
    color: var(--accent-text-strong);
  }

  @media (max-width: 600px) {
    .page {
      grid-template-columns: 1fr;
      height: auto;
    }

    .nav {
      flex-direction: row;
      flex-wrap: wrap;
      border-right: 0;
      border-bottom: 1px solid var(--border);
    }

    .lists {
      grid-template-columns: 1fr;
    }
  }

  /* The update check, in About. */
  .update {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-3);
    margin: 0 0 var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-left: 2px solid var(--accent);
    background: var(--accent-soft);
    font-size: var(--text-md);
  }

  .update-note {
    flex-basis: 100%;
    color: var(--muted);
    font-size: var(--text-md);
  }

  .update-note.warn {
    color: var(--warn);
  }

  .help.status {
    margin-top: var(--space-1);
    color: var(--faint);
  }

  .help.warn {
    margin-top: var(--space-1);
    color: var(--warn);
  }
</style>
