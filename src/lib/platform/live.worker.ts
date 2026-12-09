// The website's live reading worker: frames of the shared game window come here (see capture.ts),
// and as often as the player's reading interval asks, one is copied to RGBA and read by the
// program's own readers and session tracker, in WebAssembly (crates/leafline-capture, live.rs).
// Every other frame is closed at once. Nothing read leaves this worker but the readings, which go
// to the page; frames are never kept.

// Built by tools/build-wasm.mjs; not in the repository, so the type check sees it only once built.
// @ts-ignore
import init, * as built from "../capture/wasm/leafline_capture.js";

import type { WindowViews } from "../readNotes.svelte";
import type { Analysis, BagSlotRead, ItemTooltip, SessionSummary, Sight } from "../types";
import { followTrack, frameRgbaQuick, type FrameMessage } from "./capture";

interface Live {
  read(rgba: Uint8Array, width: number, height: number, at: number): string;
  look(rgba: Uint8Array, width: number, height: number, at: number): string;
  summary(): string;
  snapshot(): string;
  set_held(held: boolean): void;
  set_text_model(recognition: Uint8Array): void;
  set_data(file: string, json: Uint8Array): void;
  set_idle_after(seconds: number): void;
  set_known(json: string): void;
  read_again(window: GameWindow): void;
  set_pickup_log(on: boolean): void;
  set_item_tooltips(on: boolean): void;
  take_items(): string;
  set_windows(character: boolean, bag: boolean, questLog: boolean, look: boolean, worn: boolean): void;
  take_windows(): string;
  quest_took(ms: number): void;
  window_views(): string;
  reset(): void;
  resume(saved: string): boolean;
}
const wasm = built as { Live: new (idleAfter: number, saved?: string | null) => Live };

export type ToLive =
  | FrameMessage
  | ({ op: "start"; saved: string | null; known: KnownName[]; textModel: string; dataSources: string[] } & ReadingChoice)
  | ({ op: "settings" } & ReadingChoice)
  | { op: "held"; held: boolean }
  /** Reads one of the game's windows afresh ("Read again"). */
  | { op: "again"; window: GameWindow }
  | { op: "reset" }
  /** Back to a session put aside (Undo after New, Continue after a break), from its snapshot. */
  | { op: "resume"; tracker: string }
  | { op: "stop" }
  /** The last picture fully read, as a PNG, for "This misread". */
  | { op: "picture" };

/** A character the records know, for putting a misread name right (leafline-core, names.rs). */
export interface KnownName {
  name: string;
  level: number | null;
  expPoints: number | null;
}

export type GameWindow = "bag" | "worn" | "quests";

/** What the player chose in Settings about reading. */
export interface ReadingChoice {
  interval: number;
  idleAfter: number;
  /** Count the Pickup Log's lines. */
  pickupLog: boolean;
  /** Read an item tooltip the mouse rests on. */
  itemTooltips: boolean;
  /** Update the build from the stat and skill windows while they're open. */
  characterWindows: boolean;
  /** Check the inventory tab that's open (sell or keep). */
  bagCheck: boolean;
  /** Keep the quest log from the Quest window while it's open. */
  questWindow: boolean;
  /** Take the character's look from the Character Info window when it shows their own. */
  characterLook: boolean;
  /** Keep what the character wears from the Equipment window, and a hovered worn item's stats. */
  wornGear: boolean;
}

/** What the game's windows gave at a full read (crates/leafline-capture, live.rs WindowReads),
 *  for the page to hand to the records: each read once its window has held still. */
export interface WindowReads {
  character?: unknown;
  bag?: { readId?: number; scroll?: number };
  /** An item hovered in the bag, tied to its slot: gear with its stats, or a plain item by name. */
  slot?: BagSlotRead;
  questLog?: { name: string; reading: unknown; fresh: boolean };
  /** The character's look, only ever their own (the window's name matched the HUD's). */
  look?: { name: string; png: string; width: number; height: number };
  /** The Equipment window's Equip tab: each slot's picture, and whose. */
  worn?: { readId?: number; character: string | null; level: number | null; slots: unknown[] };
  /** A worn item hovered there: this copy, as its tooltip shows it. */
  wornItem?: { slot: string; piece: unknown; character: string | null };
}

export interface LiveRead {
  analysis: Analysis;
  session: SessionSummary;
  /** What the HUD shows of the character, for the records to remember between visits. */
  seen: unknown | null;
  /** What each reader has read, and what was left out. */
  sight: Sight;
  hud: boolean;
  ms: number;
}

export type FromLive =
  | {
      type: "read";
      read: LiveRead;
      width: number;
      height: number;
      frames: number;
      other: boolean;
      dark: boolean;
      still: boolean;
      /** The frames come in an HDR colour space (PQ or HLG): Windows HDR is on for the shared screen. */
      hdr: boolean;
    }
  /** The session as it was before another character's frames started a new one. */
  | { type: "other"; before: SessionSummary }
  | { type: "summary"; session: SessionSummary }
  /** The item tooltips read from a held hover, when they change: the last ones stay until then. */
  | { type: "items"; tooltips: ItemTooltip[] }
  /** A window held open was read. */
  | { type: "windows"; reads: WindowReads }
  /** Where the game's windows that show stand, when that changes. */
  | { type: "views"; views: WindowViews }
  | { type: "snapshot"; tracker: string }
  /** The session's tracker just before a reset put it aside, for Undo or Continue. */
  | { type: "aside"; tracker: string }
  | { type: "ended" }
  | { type: "error"; message: string }
  /** Every few seconds: pictures received so far, and how long the read now running has taken. */
  | { type: "beat"; frames: number; busyFor: number; doing: string }
  /** Text reading is missing a download: the model (names and maps) or the map data (maps). */
  | { type: "unread"; readers: ("name" | "map")[]; message: string }
  /** The last picture fully read, for "This misread"; null before any. */
  | { type: "picture"; png: Blob | null };

const post = (message: FromLive) => self.postMessage(message);

let lastViews = "{}";
function postViews(from: Live) {
  const views = from.window_views();
  if (views === lastViews) return;
  lastViews = views;
  post({ type: "views", views: JSON.parse(views) as WindowViews });
}

const ready = (init as () => Promise<unknown>)();
let live: Live | null = null;
let interval = 2000;
let nextRead = 0;
/** Between full reads the Pickup Log alone is looked at this often, as the program does
 *  (src-tauri/src/app/live.rs, PICKUP_EVERY): a line stays readable for only a second or two. */
const LOOK_EVERY = 250;
let nextLook = 0;
let reads = 0;
let busy = false;
let reading: ReturnType<typeof followTrack> | null = null;

/** Milliseconds since 1970, by this PC's clock. */
const now = () => performance.timeOrigin + performance.now();

/** Pictures received, when the last came, and since when a read has been running (0 when none). */
let framesIn = 0;
let lastFrameAt = 0;
let busySince = 0;
let track: MediaStreamTrack | null = null;
let followedAt = 0;
/** What the worker is in the middle of, with the picture's size, said before a read begins so a hang can be placed. */
let doing = "";
/** Says so at once, as a read that never ends can't. */
function begin(what: string, width: number, height: number) {
  doing = `${what} of a ${width}x${height} picture`;
  post({ type: "beat", frames: framesIn, busyFor: 0, doing });
}
/** A stream that goes quiet is picked up again this often at most. */
const REFOLLOW_AFTER = 10_000;
/** The reader leaves this many times as long as a read took before the next, so a big picture or a
 *  slow PC isn't read flat out: it would starve the page's own pictures and everything else running. */
const REST = 1.5;

// Tells the page the worker is alive and what it sees. A worker stuck in one read can't, which
// the page notices. A stream that has gone quiet (some browsers stop sending after a while) is
// picked up again.
setInterval(() => {
  const at = now();
  post({ type: "beat", frames: framesIn, busyFor: busy && busySince ? at - busySince : 0, doing });
  if (track && reading && lastFrameAt && at - lastFrameAt > REFOLLOW_AFTER && at - followedAt > REFOLLOW_AFTER) {
    followedAt = at;
    reading.cancel();
    reading = followTrack(track, handle);
    void reading.done.then(() => post({ type: "ended" }), (err) => post({ type: "error", message: String(err) }));
  }
}, 3000);

/** The last full read's picture signature, and how many full reads in a row have had it. */
let lastSig = -1;
/** The last picture fully read, kept until the next, for "This misread". Only in memory. */
let lastPicture: { data: Uint8Array; width: number; height: number } | null = null;
let stillFor = 0;
/** Whether the last frame came in an HDR colour space. Most browsers tone-map to SDR, so false
 *  says nothing; true is sure. */
let hdrFrames = false;

/**
 * About 4,000 pixels spread over a picture: whether it is (nearly) all black, and a signature
 * that stays the same only while the picture does. Some browsers send black for a game in Full
 * Screen, and Firefox keeps sending the first picture it took of a game's window.
 */
function glance(rgba: Uint8Array): { dark: boolean; sig: number } {
  const step = Math.max(4, Math.floor(rgba.length / 4 / 4000) * 4);
  let sum = 0;
  let n = 0;
  let sig = 0;
  for (let i = 0; i + 2 < rgba.length; i += step) {
    sum += Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
    sig = (Math.imul(sig, 31) + rgba[i] * 65536 + rgba[i + 1] * 256 + rgba[i + 2]) | 0;
    n++;
  }
  return { dark: n > 0 && sum / n < 8, sig };
}

/** Pushes the next look and read back so the work just done (from `since`) is at most a part of the time. */
function rest(since: number, full: boolean) {
  const end = now();
  const spent = end - since;
  nextLook = Math.max(nextLook, end + spent * REST);
  if (full) nextRead = Math.max(nextRead, end + spent * REST);
}

async function handle(frame: VideoFrame) {
  try {
    const at = now();
    framesIn++;
    lastFrameAt = at;
    // One frame at a time: a frame arriving while one is read is let go.
    if (!live || busy) return;
    const full = at >= nextRead;
    if (!full && at < nextLook) return;
    busy = true;
    busySince = at;
    // On fixed grids, so uneven frame times don't drift the rates down.
    nextLook = nextLook + LOOK_EVERY > at ? nextLook + LOOK_EVERY : at + LOOK_EVERY;
    if (full) nextRead = nextRead + interval > at ? nextRead + interval : at + interval;
    // TypeScript's DOM types lack the HDR values the WebCodecs spec gives.
    const transfer = frame.colorSpace?.transfer as string | null | undefined;
    hdrFrames = transfer === "pq" || transfer === "hlg";
    const { data, width, height } = await frameRgbaQuick(frame);
    frame.close();
    if (!full) {
      begin("a look", width, height);
      const started = performance.now();
      const looked = live.look(data, width, height, at / 1000);
      const took = performance.now() - started;
      doing = "";
      const items = live.take_items();
      const windows = live.take_windows();
      live.quest_took(took);
      busy = false;
      rest(at, false);
      postViews(live);
      if (looked) post({ type: "summary", session: JSON.parse(looked) as SessionSummary });
      if (windows) post({ type: "windows", reads: JSON.parse(windows) as WindowReads });
      if (items) post({ type: "items", tooltips: JSON.parse(items) as ItemTooltip[] });
      return;
    }
    const before = live.summary();
    lastPicture = { data, width, height };
    begin("a full read", width, height);
    const started = performance.now();
    const text = live.read(data, width, height, at / 1000);
    const took = performance.now() - started;
    doing = "";
    const items = live.take_items();
    const windows = live.take_windows();
    live.quest_took(took);
    busy = false;
    rest(at, true);
    postViews(live);
    if (items) post({ type: "items", tooltips: JSON.parse(items) as ItemTooltip[] });
    if (windows) post({ type: "windows", reads: JSON.parse(windows) as WindowReads });
    if (text === "null") return;
    const { read, other } = JSON.parse(text) as { read: LiveRead; other: boolean };
    reads++;
    if (other) post({ type: "other", before: JSON.parse(before) as SessionSummary });
    const look = glance(data);
    stillFor = look.sig === lastSig ? stillFor + 1 : 0;
    lastSig = look.sig;
    post({ type: "read", read, width, height, frames: reads, other, dark: !read.hud && look.dark, still: stillFor >= 3, hdr: hdrFrames });
  } catch (err) {
    busy = false;
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
  } finally {
    // Closing twice is harmless; leaving a frame open stalls the stream.
    frame.close();
  }
}

self.onmessage = async ({ data }: MessageEvent<ToLive>) => {
  switch (data.op) {
    case "start":
      await ready;
      interval = data.interval * 1000;
      live = new wasm.Live(data.idleAfter, data.saved);
      live.set_known(JSON.stringify(data.known));
      live.set_pickup_log(data.pickupLog);
      live.set_item_tooltips(data.itemTooltips);
      live.set_windows(data.characterWindows, data.bagCheck, data.questWindow, data.characterLook, data.wornGear);
      post({ type: "summary", session: JSON.parse(live.summary()) as SessionSummary });
      void loadTextReading(live, data.textModel, data.dataSources);
      break;
    case "settings":
      interval = data.interval * 1000;
      live?.set_idle_after(data.idleAfter);
      live?.set_pickup_log(data.pickupLog);
      live?.set_item_tooltips(data.itemTooltips);
      live?.set_windows(data.characterWindows, data.bagCheck, data.questWindow, data.characterLook, data.wornGear);
      if (live) {
        const items = live.take_items();
        if (items) post({ type: "items", tooltips: JSON.parse(items) as ItemTooltip[] });
      }
      break;
    case "track":
      track = data.track;
      followedAt = now();
      reading = followTrack(data.track, handle);
      void reading.done.then(() => post({ type: "ended" }), (err) => post({ type: "error", message: String(err) }));
      break;
    case "frame":
      void handle(data.frame);
      break;
    case "again":
      live?.read_again(data.window);
      break;
    case "held":
      live?.set_held(data.held);
      if (live) post({ type: "summary", session: JSON.parse(live.summary()) as SessionSummary });
      break;
    case "reset":
      if (live) post({ type: "aside", tracker: live.snapshot() });
      live?.reset();
      if (live) post({ type: "summary", session: JSON.parse(live.summary()) as SessionSummary });
      break;
    case "resume":
      if (live?.resume(data.tracker)) {
        post({ type: "summary", session: JSON.parse(live.summary()) as SessionSummary });
        post({ type: "snapshot", tracker: live.snapshot() });
      }
      break;
    case "picture": {
      let png: Blob | null = null;
      if (lastPicture) {
        const { data: rgba, width, height } = lastPicture;
        const canvas = new OffscreenCanvas(width, height);
        canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, rgba.byteLength), width, height), 0, 0);
        png = await canvas.convertToBlob({ type: "image/png" });
      }
      post({ type: "picture", png });
      break;
    }
    case "stop":
      reading?.cancel();
      reading = null;
      if (live) post({ type: "snapshot", tracker: live.snapshot() });
      break;
  }
};

/** The bytes at the first of `urls` that answers. */
async function download(urls: string[]): Promise<Uint8Array> {
  let last: unknown = null;
  for (const url of urls) {
    try {
      const response = await fetch(url);
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
      last = new Error(`${url}: ${response.status}`);
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

/** The reference data files the readers settle against, the maps first: without them no map is
 *  read, while the others only steady the Quest Helper's titles and name the Pickup Log's items. */
const DATA_FILES = ["maps.json", "quests.json", "items.json", "monsters.json"];

/** Leafline's map layouts, with what each map's minimap covers: without them the dot places no heat. */
const LAYOUTS_URL = "https://raw.githubusercontent.com/Crazy3001/Leafline-data/main/client/maps.json";

/**
 * What reading text needs: ocrs's recognition model (this site's own copy, about 10 MB, kept by the
 * browser's cache after the first time) for the map, the character's name and job and the Quest
 * Helper, and the reference data (the same community data the rest of the site uses). Until they
 * are in, and if one fails, reading goes on without what it serves.
 */
async function loadTextReading(target: Live, modelUrl: string, sources: string[]) {
  const files = DATA_FILES.map((file) => download(sources.map((source) => source + file)));
  const layouts = download([LAYOUTS_URL]);
  try {
    target.set_text_model(await download([modelUrl]));
  } catch (err) {
    post({ type: "unread", readers: ["name", "map"], message: `Text in the game can't be read: ${err instanceof Error ? err.message : String(err)}` });
  }
  for (const [i, file] of DATA_FILES.entries()) {
    try {
      const bytes = await files[i];
      if (live !== target) return;
      target.set_data(file, bytes);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      if (file === "maps.json") post({ type: "unread", readers: ["map"], message: `The map name can't be settled: ${why}` });
      else post({ type: "error", message: `Quest and item names can't be settled: ${why}` });
    }
  }
  try {
    const bytes = await layouts;
    if (live !== target) return;
    target.set_data("layouts.json", bytes);
  } catch {
    // Only where on the map the time went is lost; everything else reads as before.
  }
}

/** The tracker's state every half minute, so a reload carries on with the session. */
setInterval(() => {
  if (live && reads) post({ type: "snapshot", tracker: live.snapshot() });
}, 30_000);
