// The website's live reading, behind the same backend members the program's Now uses (startLive,
// stopLive, onSession…): the player shares the game window, its frames are read in a worker
// (live.worker.ts) by the program's own readers and session tracker, and the readings go out as
// the program's "live", "analysis" and "session" events. The session saves itself to the site's
// records as it goes, as the program's does (src-tauri/src/app/live.rs: after 5 active minutes,
// then every half minute; a 30-minute break or another character starts a new one), and the
// tracker's state is kept in this browser so a reload carries on with it. Nothing read leaves
// this PC.

import { base } from "$lib/base";
import { noteReads, openWindows, type WindowPart } from "$lib/readNotes.svelte";
import { page } from "$app/state";
import type { Analysis, LiveStatus, QuickSlotUse, SessionSummary, SessionTurn, Sight } from "../types";
import { emit, listen } from "./bus";
import { canRead, cantRead, screensOnly, shareWindow, type SharedWindow } from "./capture";
import type { FromLive, GameWindow, KnownName, ReadingChoice, ToLive, WindowReads } from "./live.worker";
import { invoke } from "./storage.svelte";

/** Active seconds before a session is worth keeping (a quick login to sell isn't training). */
const SAVE_AFTER_ACTIVE = 300;
const SAVE_EVERY_MS = 30_000;
/** A break this long with no EXP ends the session; the next gain starts a new one. */
const BREAK_ENDS_SESSION_MS = 30 * 60_000;
/** Where the reference data the readers settle against comes from (the known maps for the minimap
 *  title; quests, items and monsters for the Quest Helper's titles and the Pickup Log's items):
 *  Leafline's mirror of OSMS first, OSMS second, as the site's own data download goes
 *  (crates/leafline-core/src/mapdata/fetch.rs). */
const DATA_SOURCES = [
  "https://raw.githubusercontent.com/Crazy3001/Leafline-data/main/osms/v1/",
  "https://osmsdataexplorer.com/data/api/v1/",
];
/** Where the tracker's state is kept between visits, in this site's own browser storage. */
const RECOVERY_FILE = "live-session.json";
const RECOVERY_VERSION = 1;

let status: LiveStatus = { state: "off" };
let analysis: Analysis | null = null;
let session: SessionSummary | null = null;
/** What Leafline sees, as the worker last said. */
let sight: Sight | null = null;
/** Readers whose download failed since reading started. */
let unread = new Set<"name" | "map">();
let worker: Worker | null = null;
let shared: SharedWindow | null = null;
let held = false;
/** Stops following the player's settings once reading stops. */
let unlistenSettings: (() => void) | null = null;
/** The session's log id once saved, and when it was last saved. */
let keeper: { id: number | null; savedAt: number } = { id: null, savedAt: 0 };
/** The session's active time when it last grew, and when that was. */
let lastActive = { seconds: 0, at: Date.now() };
/** The session last put aside by New, a break or a late return, kept so Undo or Continue can
 *  bring it back while the new one has gained nothing. */
let aside: {
  turn: SessionTurn | null;
  tracker: string | null;
  id: number | null;
  /** When its recovery file was written, to write it back as it was (reading stopped). */
  savedAt: number;
  session: SessionSummary | null;
} | null = null;
/** The name to save sessions under while the HUD's name hasn't been read yet. */
let character: () => string | null = () => null;

export const liveCanRead = canRead;
export const liveCantRead = cantRead;

/** Where the player picked a character (Now's character picker), to save sessions under it. */
export function setLiveCharacter(get: () => string | null) {
  character = get;
}

function setStatus(next: LiveStatus) {
  status = next;
  if (next.state !== "reading") openWindows.views = {};
  void emit("live", next);
}

export const liveStatus = () => status;
export const liveSight = () => sight;

let pictureWanted: ((png: Blob | null) => void) | null = null;

/**
 * "This misread": the last picture read, as a PNG, and what Leafline read from it (the same report
 * the program saves: crates/leafline-core/src/sight.rs `misread_report`), for the page to save as
 * downloads. Nothing is sent anywhere.
 */
export async function liveMisread(): Promise<{ png: Blob; report: string }> {
  if (!worker) throw new Error("Leafline isn't reading the game. Share it on Now first.");
  const png = await new Promise<Blob | null>((resolve) => {
    pictureWanted = resolve;
    send({ op: "picture" });
    setTimeout(() => resolve(null), 5000);
  });
  if (!png) throw new Error("There is no picture read yet. Keep the game in front for a moment.");
  const report = await invoke<unknown>("misread_report", { analysis, session, sight });
  return { png, report: JSON.stringify(report, null, 2) };
}
export const liveReadings = () => ({ analysis, session });

function publishSession(next: SessionSummary) {
  session = withNames(next);
  void emit("session", session);
}

/** What each quick slot was last named as, by its picture against the potions shops sell. */
let slotNames = new Map<number, Pick<QuickSlotUse, "ids" | "name" | "price">>();
let namingAt = 0;
let naming = false;
const NAME_EVERY_MS = 5_000;

/** The summary as shown and saved: the quick slots' pictures dropped, their names added. Names
 *  the slots again now and then (a slot can change potions); a picture never leaves the worker's
 *  summary for anything but naming, on this PC. */
function withNames(summary: SessionSummary): SessionSummary {
  const uses = summary.quickSlots;
  if (!uses?.length) return summary;
  if (!naming && Date.now() - namingAt >= NAME_EVERY_MS && uses.some((u) => u.picture)) {
    void nameQuickSlots(uses, summary.name ?? character());
  }
  return {
    ...summary,
    quickSlots: uses.map(({ picture, ...use }) => ({ ...use, ...(slotNames.get(use.slot) ?? {}) })),
  };
}

async function nameQuickSlots(uses: QuickSlotUse[], name: string | null) {
  naming = true;
  namingAt = Date.now();
  try {
    await fetchPictures("quick_slot_wants", {});
    const named = await invoke<QuickSlotUse[]>("name_quick_slots", { character: name, uses });
    for (const use of named) {
      if (use.name) slotNames.set(use.slot, { ids: use.ids, name: use.name, price: use.price });
      else if (uses.find((u) => u.slot === use.slot)?.picture) slotNames.delete(use.slot);
    }
  } catch (err) {
    console.error("Couldn't name the quick slots:", err);
  } finally {
    naming = false;
  }
}

type LiveSettings = {
  live?: {
    interval?: number;
    pauseAfter?: number;
    pickupLog?: boolean;
    itemTooltips?: boolean;
    characterWindows?: boolean;
    bagCheck?: boolean;
    questWindow?: boolean;
    characterLook?: boolean;
    wornGear?: boolean;
  };
};

function choiceOf(s: LiveSettings): ReadingChoice {
  return {
    interval: s.live?.interval ?? 2,
    idleAfter: s.live?.pauseAfter ?? 15,
    pickupLog: s.live?.pickupLog ?? true,
    itemTooltips: s.live?.itemTooltips ?? true,
    characterWindows: s.live?.characterWindows ?? true,
    bagCheck: s.live?.bagCheck ?? true,
    questWindow: s.live?.questWindow ?? true,
    characterLook: s.live?.characterLook ?? true,
    wornGear: s.live?.wornGear ?? true,
  };
}

async function settings(): Promise<ReadingChoice> {
  try {
    return choiceOf(await invoke<LiveSettings>("get_settings"));
  } catch {
    return choiceOf({});
  }
}

async function recoveryFile(create: boolean): Promise<FileSystemFileHandle | null> {
  try {
    return await (await navigator.storage.getDirectory()).getFileHandle(RECOVERY_FILE, { create });
  } catch {
    return null;
  }
}

async function writeRecovery(tracker: string, savedAt = Date.now(), about: SessionSummary | null = session) {
  const file = await recoveryFile(true);
  if (!file) return;
  try {
    // What the session covered rides along, to say what a late return put aside.
    const covered = `"activeSeconds":${about?.activeSeconds ?? 0},"startedAt":${about?.startedAt ?? "null"}`;
    const text = `{"version":${RECOVERY_VERSION},"savedAt":${savedAt},"id":${keeper.id ?? "null"},${covered},"tracker":${tracker}}`;
    const writable = await file.createWritable();
    await writable.write(text);
    await writable.close();
  } catch {
    // Not worth stopping for: the log has the session's totals.
  }
}

async function clearRecovery() {
  try {
    await (await navigator.storage.getDirectory()).removeEntry(RECOVERY_FILE);
  } catch {
    // None kept.
  }
}

type Recovered = { tracker: string; id: number | null; savedAt: number; activeSeconds: number; startedAt: number | null };

/** The tracker and log id kept in this browser, however old: `fresh` when less than a break ago,
 *  so reading carries on with it. */
async function readRecovery(): Promise<(Recovered & { fresh: boolean }) | null> {
  const file = await recoveryFile(false);
  if (!file) return null;
  try {
    const saved = JSON.parse(await (await file.getFile()).text()) as Partial<Recovered> & { version: number; tracker: unknown };
    if (saved.version !== RECOVERY_VERSION || !saved.tracker) return null;
    const savedAt = saved.savedAt ?? 0;
    return {
      tracker: JSON.stringify(saved.tracker),
      id: saved.id ?? null,
      savedAt,
      activeSeconds: saved.activeSeconds ?? 0,
      startedAt: saved.startedAt ?? null,
      fresh: Date.now() - savedAt <= BREAK_ENDS_SESSION_MS,
    };
  } catch {
    return null;
  }
}

/** Saves the session to the records once it is long enough, as the program's keeper does. */
async function save(summary: SessionSummary | null, force = false) {
  if (!summary || summary.activeSeconds < SAVE_AFTER_ACTIVE) return;
  if (!force && Date.now() - keeper.savedAt < SAVE_EVERY_MS) return;
  keeper.savedAt = Date.now();
  const named = summary.name ? summary : { ...summary, name: character() };
  try {
    keeper.id = await invoke<number>("save_live_session", { id: keeper.id, session: named });
  } catch (err) {
    console.error("Couldn't save the session:", err);
  }
}

/** Puts the session aside and starts a fresh one: saved first, its recovery forgotten. Returns
 *  its log id, null when it was too short to keep. */
async function freshKeeper(before: SessionSummary | null): Promise<number | null> {
  await save(before, true);
  const id = keeper.id;
  keeper = { id: null, savedAt: 0 };
  lastActive = { seconds: 0, at: Date.now() };
  await clearRecovery();
  return id;
}

/**
 * Ends the session for `reason` and says so (the "session-turn" event): how long it was and
 * whether the Training log kept it. Kept aside, with its tracker (`tracker`, or the worker's
 * "aside" message that follows a reset), for Undo or Continue; another character's can't come back.
 */
async function putAside(reason: SessionTurn["reason"], before: SessionSummary | null, tracker: string | null = null, savedAt = 0) {
  const entry: NonNullable<typeof aside> = { turn: null, tracker, id: null, savedAt, session: before };
  aside = before && before.activeSeconds > 0 ? entry : null;
  const id = await freshKeeper(before);
  if (aside !== entry || !before) return;
  entry.id = id;
  entry.turn = {
    reason,
    at: Date.now(),
    before: { startedAt: before.startedAt, activeSeconds: before.activeSeconds },
    saved: id != null,
    canResume: reason !== "other",
  };
  void emit("session-turn", entry.turn);
}

/** Brings back the session put aside, unless the new one has gained EXP since (they aren't
 *  merged: the new one would be lost). Asked for by the "session-resume" event, from any tab. */
async function resumeAside() {
  const back = aside;
  if (!back?.turn?.canResume || !back.tracker) return;
  if (session && session.expGained > 0 && session !== back.session) return;
  aside = null;
  keeper = { id: back.id, savedAt: 0 };
  lastActive = { seconds: back.session?.activeSeconds ?? back.turn.before.activeSeconds, at: Date.now() };
  void emit("session-turn", null);
  if (worker) {
    send({ op: "resume", tracker: back.tracker });
  } else {
    // Not reading: put its recovery back as it was, and show it again.
    await writeRecovery(back.tracker, back.savedAt || Date.now(), back.session);
    if (back.session) publishSession(back.session);
  }
}

if (typeof window !== "undefined") void listen("session-resume", () => void resumeAside());

/** Undo after New, or Continue after a break: back to the session put aside. */
export async function resumeLiveSession() {
  await emit("session-resume");
}

const send = (message: ToLive, transfer: Transferable[] = []) => worker?.postMessage(message, transfer);

/** Whether the browser says the screen this page is on is in HDR. Only that screen: the game may
 *  be on another. */
const screenHdr = () => typeof matchMedia === "function" && matchMedia("(dynamic-range: high)").matches;

const HDR_FIX =
  "Windows HDR looks on, and it washes the picture out. Turn HDR off in Windows display settings (Display → Use HDR), then restart the game: the game keeps the washed-out look until it restarts.";

const WINDOW_STANDS_STILL =
  "This browser can't film the MapleStory window: it keeps sending one still picture. Share again and pick the screen the game is on, or use Chrome or Edge to share the window.";

/**
 * What to say while the shared picture has no status bar in it: what is wrong with the picture
 * and its size, then what to check, most likely first. The website can't ask Windows whether HDR
 * is on for the game's display, as the program does; the browser only knows about its own.
 */
function notFound(width: number, height: number, dark: boolean, still: boolean, hdr: boolean): string {
  const size = width && height ? ` (${width}×${height})` : "";
  const screen = shared?.surface === "monitor";
  if (still && !screen)
    return `The browser keeps sending the same picture of the window${size}: some browsers, Firefox among them, can't film a game's window as it plays. Stop reading, then share the screen the game is on instead, or use Chrome or Edge.`;
  if (dark)
    return `The shared ${screen ? "screen" : "window"}${size} is coming through black. Some browsers can't capture the game in Full Screen: try Windowed in the game's Graphics options, then share it again.`;
  if (shared?.surface === "browser")
    return `You shared a browser tab${size}. Stop reading, then share the MapleStory window, or the screen the game is on.`;
  const missing = `Can't find the game's status bar in the shared ${screen ? "screen" : "window"}${size}. `;
  if (hdr) return missing + HDR_FIX;
  return (
    missing +
    (screen ? "Put the game in front on that screen. " : "") +
    "Turn Windows HDR off and restart the game, set UI Size to Ideal Ratio, and check that you shared MapleStory."
  );
}

function onWorker({ data }: MessageEvent<FromLive>) {
  switch (data.type) {
    case "read": {
      const { read } = data;
      analysis = read.analysis;
      void emit("analysis", read.analysis);
      publishSession(read.session);
      const current = session ?? read.session;
      if (current.activeSeconds > lastActive.seconds) {
        lastActive = { seconds: current.activeSeconds, at: Date.now() };
      }
      // A long break, game open or not, ends the session so tonight's play isn't added to
      // this afternoon's.
      if (!held && lastActive.seconds > 0 && Date.now() - lastActive.at >= BREAK_ENDS_SESSION_MS) {
        void putAside("break", current);
        send({ op: "reset" });
      } else {
        void save(current);
      }
      // What the picture was like: the worker knows black and frozen pictures and HDR frames, the
      // page whether its own screen is HDR (it can't ask about the game's).
      const hdr = data.hdr || screenHdr();
      sight = read.sight.picture
        ? { ...read.sight, picture: { ...read.sight.picture, hdr, dark: read.sight.picture.dark || data.dark, still: data.still && !read.hud } }
        : read.sight;
      if (unread.size) sight = { ...sight, unread: [...unread] };
      void emit("sight", sight);
      // A window this browser can't film stands still, status bar and all.
      const frozen = data.still && screensOnly && shared?.surface !== "monitor";
      // Remembered for showing, dated, after the page is opened again (the worker keeps to once a
      // minute unless the level, job or map changed).
      if (read.seen) void invoke("note_character", { seen: read.seen }).catch(() => {});
      setStatus(
        frozen
          ? { state: "waiting", reason: WINDOW_STANDS_STILL }
          : read.hud
          ? {
              state: "reading",
              window: shared?.label ?? "",
              width: data.width,
              height: data.height,
              frames: data.frames,
              readMs: read.ms,
              hdr,
              wholeScreen: !screensOnly && shared?.surface === "monitor",
              held,
            }
          : { state: "waiting", reason: notFound(data.width, data.height, data.dark, data.still, hdr) },
      );
      break;
    }
    case "other":
      void putAside("other", data.before && withNames(data.before));
      slotNames = new Map();
      break;
    case "aside":
      if (aside && !aside.tracker) aside.tracker = data.tracker;
      break;
    case "summary":
      publishSession(data.session);
      break;
    case "items":
      // In place on the card, between full reads; a new item brings the item check up, as the
      // program's Read item hotkey does.
      if (analysis) {
        analysis = { ...analysis, tooltips: data.tooltips };
        void emit("analysis", analysis);
      }
      if (data.tooltips.length) void emit("item-read", { found: data.tooltips.length, problem: null, automatic: true });
      break;
    case "views":
      openWindows.views = data.views;
      break;
    case "windows":
      void keepWindows(data.reads);
      break;
    case "snapshot":
      void writeRecovery(data.tracker);
      break;
    case "ended":
      void stopLive();
      break;
    case "picture":
      pictureWanted?.(data.png);
      pictureWanted = null;
      break;
    case "unread":
      for (const reader of data.readers) unread.add(reader);
      console.error("Live reading:", data.message);
      break;
    case "error":
      console.error("Live reading:", data.message);
      break;
    case "beat":
      lastBeat = Date.now();
      beatDoing = data.doing;
      if (data.frames !== beatFrames) {
        beatFrames = data.frames;
        framesChangedAt = Date.now();
      }
      break;
  }
}

/** The worker's last beat, the pictures it had then, and when that count last grew. */
let lastBeat = 0;
/** What the worker said it was doing at its last beat. */
let beatDoing = "";
let beatFrames = 0;
let framesChangedAt = 0;
let watchdog: ReturnType<typeof setInterval> | null = null;
const STALLED_AFTER_MS = 20_000;
const STUCK = "Reading has stopped: one picture is taking far too long. Stop and share the game window again.";
const NO_PICTURES = "Reading has stopped: the browser isn't sending pictures of the game. Stop and share the game window again.";

/** Says so when reading goes quiet, instead of leaving the last reading up as if it were live. */
function watch() {
  lastBeat = framesChangedAt = Date.now();
  beatFrames = 0;
  if (watchdog) clearInterval(watchdog);
  watchdog = setInterval(() => {
    if (!worker || status.state !== "reading") return;
    const at = Date.now();
    const reason = at - lastBeat > STALLED_AFTER_MS ? `${STUCK}${beatDoing ? ` (It was doing ${beatDoing}.)` : " (It wasn't in a read: the worker may have crashed.)"}` : at - framesChangedAt > STALLED_AFTER_MS ? NO_PICTURES : null;
    if (!reason) return;
    console.error("Live reading:", reason);
    setStatus({ state: "waiting", reason });
  }, 5000);
}

/** Which windows these reads came from, for the page's reading marks and the checklist. */
function noteWindows(reads: WindowReads) {
  const character = reads.character as { name?: string | null; windows?: { stats?: unknown; skills?: unknown; detail?: unknown } } | undefined;
  if (character) {
    const parts: WindowPart[] = [];
    if (character.windows?.stats || character.windows?.detail) parts.push("stat");
    if (character.windows?.skills) parts.push("skills");
    noteReads(parts, character.name);
  }
  const bag = reads.bag as { tab?: string | null; character?: string | null } | undefined;
  if (bag?.tab) noteReads([`bag:${bag.tab}` as WindowPart], bag.character);
  if (reads.worn) noteReads(["equip"], reads.worn.character);
  if (reads.questLog) noteReads(["quests"], reads.questLog.name);
  if (reads.look) noteReads(["look"], reads.look.name);
}

// Carry out each Desk bag check in capture order, even when its pictures take longer to load.
let bagChecks = Promise.resolve();

/**
 * Hands what the game's windows showed to the records, as the program's live loop does: the build
 * moved along from the stat and skill windows, the open inventory tab checked (sell or keep), the
 * Quest window kept as the character's quest log. Each command tells the page what changed by its
 * events ("character-read", "bag", "quest-log"). Nothing leaves this PC.
 */
async function keepWindows(reads: WindowReads) {
  const run = async (what: string, command: string, args: Record<string, unknown>) => {
    try {
      await invoke(command, args);
    } catch (err) {
      console.error(`Couldn't keep the ${what}:`, err);
    }
  };
  noteWindows(reads);
  const desk = page.route.id === "/desk";
  const readBag = async (bag: NonNullable<WindowReads["bag"]>) =>
    run("bag check", "check_bag", { bag, ...(await fetchBagPictures({ bag })) });
  if (desk && reads.slot) void emit("inventory-slot", reads.slot);
  if (desk && reads.bag) {
    const bag = reads.bag;
    bagChecks = bagChecks.then(() => readBag(bag));
  }
  if (reads.character) await run("character's windows", "catch_up_character", { scan: reads.character });
  if (reads.questLog) await run("quest log", "follow_quest_log", reads.questLog);
  if (reads.look) await run("character's look", "keep_look", { look: reads.look });
  if (reads.worn) {
    const { readId, ...worn } = reads.worn;
    await fetchPictures("worn_wants", { worn });
    await run("worn gear", "check_worn", { worn });
  }
  if (reads.wornItem) await run("worn item", "wear_read", reads.wornItem);
  if (!desk && reads.bag) {
    const { readId, scroll, ...bag } = reads.bag;
    await readBag(bag);
  }
}

/** Fetches the pictures a check will try, several at a time, for the storage worker to find in
 *  the browser's cache. */
async function fetchPictures(command: string, args: Record<string, unknown>) {
  let urls: string[] = [];
  try {
    urls = await invoke<string[]>(command, args);
  } catch {
    return;
  }
  let next = 0;
  const one = async () => {
    while (next < urls.length) {
      const url = urls[next++];
      try {
        await (await fetch(url)).arrayBuffer();
      } catch {
        // The check goes on without it.
      }
    }
  };
  await Promise.all(Array.from({ length: PICTURES_AT_ONCE }, one));
}

/** Pictures fetched for a bag check at once. */
const PICTURES_AT_ONCE = 8;

/**
 * Fetches the item pictures a bag check will try, several at a time, so the storage worker finds
 * them in the browser's cache (OSMS lets it keep them for hours) instead of downloading each in
 * turn. Shows the check as under way meanwhile, as the program does. Returns nothing: the args
 * spread into the check's are empty.
 */
export async function fetchBagPictures(args: { bag?: unknown; wide?: boolean }): Promise<Record<string, never>> {
  let urls: string[] = [];
  try {
    urls = await invoke<string[]>("bag_wants", args);
  } catch {
    return {};
  }
  if (!urls.length) return {};
  const last = await invoke<Record<string, unknown> | null>("last_bag").catch(() => null);
  void emit("bag", { at: Date.now() / 1000, tab: null, character: null, items: [], unknown: [], wide: false, more: 0, problem: null, ...last, busy: true });
  let next = 0;
  const one = async () => {
    while (next < urls.length) {
      const url = urls[next++];
      try {
        await (await fetch(url)).arrayBuffer();
      } catch {
        // The check goes on without it.
      }
    }
  };
  await Promise.all(Array.from({ length: PICTURES_AT_ONCE }, one));
  return {};
}

/** Asks the player for the game window and starts reading it. Null back means they cancelled. */
export async function startLive(): Promise<void> {
  if (!canRead) throw new Error(cantRead ?? "This browser can't read a shared window.");
  if (worker) return;
  const w = new Worker(new URL("./live.worker.ts", import.meta.url), { type: "module" });
  w.onmessage = onWorker;
  w.onerror = (e) => console.error("Live reading: the reading worker failed:", e.message || e);
  worker = w;
  watch();
  setStatus({ state: "waiting", reason: "Pick the MapleStory window in your browser's list." });
  let got: SharedWindow | null = null;
  try {
    got = await shareWindow((message, transfer) => w.postMessage(message, transfer), () => void stopLive());
  } catch (err) {
    w.terminate();
    worker = null;
    setStatus({ state: "failed", message: `The browser wouldn't share a window: ${err instanceof Error ? err.message : err}` });
    return;
  }
  if (!got) {
    w.terminate();
    worker = null;
    setStatus({ state: "off" });
    return;
  }
  // Said at once: the first picture of the window may read well and then never change.
  if (screensOnly && got.surface !== "monitor" && /maple ?story/i.test(got.label)) {
    got.stop();
    w.terminate();
    worker = null;
    setStatus({ state: "failed", message: WINDOW_STANDS_STILL });
    return;
  }
  shared = got;
  held = false;
  const kept = await readRecovery();
  const recovered = kept?.fresh ? kept : null;
  keeper = { id: recovered?.id ?? null, savedAt: 0 };
  if (kept && !kept.fresh && kept.activeSeconds > 0) {
    // Back after more than a break: a new session, and the old one kept aside for Continue.
    const before = { startedAt: kept.startedAt, activeSeconds: kept.activeSeconds };
    aside = { turn: null, tracker: kept.tracker, id: kept.id, savedAt: kept.savedAt, session: null };
    aside.turn = { reason: "away", at: Date.now(), before, saved: kept.id != null, canResume: true };
    await clearRecovery();
    void emit("session-turn", aside.turn);
  }
  lastActive = { seconds: 0, at: Date.now() };
  const choice = await settings();
  unread = new Set();
  const known = await knownNames();
  send({
    op: "start",
    ...choice,
    known,
    saved: recovered?.tracker ?? null,
    textModel: `${base}/ocr/text-recognition.onnx`,
    dataSources: DATA_SOURCES,
  });
  setStatus({ state: "waiting", reason: "Waiting for the first picture of the game." });
  unlistenSettings?.();
  unlistenSettings = await listen<LiveSettings>("settings", (e) => send({ op: "settings", ...choiceOf(e.payload) }));
}

/** The characters the records know, the one seen last first; none if they can't be read. */
async function knownNames(): Promise<KnownName[]> {
  try {
    const names = await invoke<string[]>("known_characters");
    return await Promise.all(
      names.map(async (name) => {
        const known = await invoke<{ level: number | null; expPoints: number | null } | null>("known_character", { name });
        return { name, level: known?.level ?? null, expPoints: known?.expPoints ?? null };
      }),
    );
  } catch {
    return [];
  }
}

/** Stops reading. The session stays on Now, saved, and carries on if reading starts again soon. */
export async function stopLive(): Promise<void> {
  if (!worker) return;
  const w = worker;
  worker = null;
  if (watchdog) clearInterval(watchdog);
  watchdog = null;
  unlistenSettings?.();
  unlistenSettings = null;
  shared?.stop();
  shared = null;
  // The worker's last snapshot, then let it go.
  const last = new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 1000);
    w.onmessage = (message: MessageEvent<FromLive>) => {
      if (message.data.type === "snapshot") {
        clearTimeout(timer);
        void writeRecovery(message.data.tracker).then(resolve);
      }
    };
  });
  w.postMessage({ op: "stop" } satisfies ToLive);
  await last;
  w.terminate();
  await save(session, true);
  setStatus({ state: "off" });
}

export function setLiveHeld(next: boolean) {
  held = next;
  send({ op: "held", held: next });
  if (status.state === "reading") setStatus({ ...status, held: next });
}

/** Reads one of the game's windows afresh: what shows next counts even if read before. */
export function readAgain(window: GameWindow) {
  send({ op: "again", window });
}

/** Starts a new session: the one so far saved, then put aside. */
export async function resetLiveSession() {
  if (worker) {
    void putAside("new", session);
    send({ op: "reset" });
  } else {
    const kept = await readRecovery();
    await putAside("new", session, kept?.tracker ?? null, kept?.savedAt ?? 0);
    session = null;
    analysis = null;
    void emit("session", null);
    void emit("analysis", null);
  }
}

/**
 * Lets go of a session of a character who is being removed, so it isn't saved back under their
 * name: the one still shown after reading stopped, one put aside, and the recovery file. Not
 * while reading: the character on screen can't be removed.
 */
export async function forgetLiveCharacter(name: string) {
  const theirs = (other: string | null | undefined) => other?.toLowerCase() === name.toLowerCase();
  if (worker) return;
  const kept = await readRecovery();
  let recovered: string | null = null;
  try {
    recovered = kept ? ((JSON.parse(kept.tracker) as { name?: { value?: string } }).name?.value ?? null) : null;
  } catch {
    // Unreadable: nothing to carry on with anyway.
  }
  if (theirs(recovered)) await clearRecovery();
  if (theirs(aside?.session?.name)) {
    aside = null;
    void emit("session-turn", null);
  }
  if (theirs(session?.name)) {
    session = null;
    analysis = null;
    keeper = { id: null, savedAt: 0 };
    void emit("session", null);
    void emit("analysis", null);
  }
}

if (typeof window !== "undefined") {
  // A closed tab saves what it can; the tracker's state was kept within the last half minute.
  window.addEventListener("pagehide", () => {
    if (worker) void save(session, true);
  });
}
