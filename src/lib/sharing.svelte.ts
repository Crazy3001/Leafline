// Where the website's live reading stands, said one way for the desk's sidebar pill and the banner
// over the views: not reading (red), shared but not reading the game (amber), reading (green), or
// sharing stopped by the browser (red). And the one way to start it.
import { backend } from "$lib/api";
import { pickHint, screensOnly } from "$lib/platform/capture";
import { live } from "$lib/readings.svelte";
import { pictureNotes, pictureProblem, sight } from "$lib/sight.svelte";

export type ShareTone = "off" | "picking" | "stuck" | "reading" | "failed";

/** The first step, while the browser's list of windows is open. */
const PICKING = "Pick the MapleStory window";

export { pickHint, screensOnly };

export const SHARE_TIP =
  "Leafline reads your level, EXP, mesos, map, quests and loot from the game window. The picture stays on this computer.\n" +
  "Keep the HUD and minimap in view.\n" +
  pickHint;

const READING_TIP =
  "Keep the HUD and minimap in view. Mesos are read while your inventory is open, quests from the Quest Helper and loot from the lines at the bottom right. The session saves itself after 5 minutes.";

/**
 * Whether the browser says the screen this page is on is in HDR, kept up to date if HDR is turned
 * on or off. Only this page's screen: on two screens the game's may differ, and some browsers
 * never say.
 */
export const screenHdr = $state({ on: false });
if (typeof matchMedia === "function") {
  const query = matchMedia("(dynamic-range: high)");
  screenHdr.on = query.matches;
  query.addEventListener?.("change", (e) => (screenHdr.on = e.matches));
}

/** Before sharing, when this screen is HDR. */
export const HDR_AHEAD =
  "Windows HDR looks on for this screen. It washes the game's picture out and Leafline may read nothing: turn HDR off in Windows display settings, then restart the game.";

/** Why starting failed before the browser got as far as a status. */
const started = $state<{ problem: string | null }>({ problem: null });

export type ShareState = {
  tone: ShareTone;
  /** A word or two for the pill, beside its button in the sidebar's width. */
  label: string;
  /** What to know or do, for a tooltip or the banner. */
  detail: string;
  /** Reading, but less well (Windows HDR, Default Ratio): the pill turns amber. */
  note: string | null;
  /** Windows HDR is on while reading: the banner says so. */
  hdr?: boolean;
};

export function shareState(): ShareState {
  const status = live.liveStatus;
  if (started.problem) return { tone: "failed", label: "Stopped", detail: started.problem, note: null };
  if (status.state === "failed") return { tone: "failed", label: "Stopped", detail: status.message, note: null };
  if (status.state === "off") return { tone: "off", label: "Not reading", detail: SHARE_TIP, note: null };
  if (status.state === "waiting") {
    if (status.reason.startsWith(PICKING)) return { tone: "picking", label: "Picking…", detail: status.reason, note: null };
    return { tone: "stuck", label: "Can't read it", detail: status.reason, note: null };
  }
  const unusable = sight.value?.picture ? pictureProblem() : null;
  if (unusable) return { tone: "stuck", label: "Can't read it", detail: unusable, note: null };
  const note =
    pictureNotes()[0] ??
    (status.wholeScreen ? "You're sharing a whole screen, so anything over the game is read too. Stop, then share the MapleStory window if it comes through." : null);
  return { tone: "reading", label: "Reading live", detail: note ?? READING_TIP, note, hdr: !!sight.value?.picture?.hdr };
}

/** Asks the browser for the game window; a refusal is kept to say. */
export async function startSharing() {
  started.problem = null;
  try {
    await backend.startLive();
  } catch (err) {
    started.problem = err instanceof Error ? err.message : String(err);
  }
}

export function stopSharing() {
  started.problem = null;
  void backend.stopLive();
}
