const grouped = new Intl.NumberFormat("en-US");

/**
 * How far along a quest objective is, from 0 to 1. Items to use up count down to a target of 0
 * (`1 / 0 Roger's Apple`, then `0 / 0`), so those are done at 0.
 */
export function objectiveProgress({ current, required }: { current: number; required: number }): number {
  return required === 0 ? Number(current === 0) : Math.min(1, current / required);
}

export function formatNumber(value: number | null | undefined): string {
  return value == null ? "—" : grouped.format(value);
}

export function formatPercent(value: number | null | undefined): string {
  return value == null ? "—" : `${value.toFixed(2)}%`;
}

export function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

export function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;
}

/** Title case for job flags such as `MAGICIAN`. */
export function titleCase(text: string): string {
  return text.charAt(0) + text.slice(1).toLowerCase();
}

/** Large amounts in short form: `22.6k`, `1.35M`. */
export function formatCompact(value: number | null | undefined): string {
  if (value == null) return "—";
  const size = Math.abs(value);
  if (size >= 1e6) return `${(value / 1e6).toFixed(size >= 1e7 ? 1 : 2)}M`;
  if (size >= 1e4) return `${(value / 1e3).toFixed(size >= 1e5 ? 0 : 1)}k`;
  return grouped.format(Math.round(value));
}

/** A span of time: `45s`, `12m`, `2h 05m`. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/**
 * The clock time `seconds` from now, as the PC shows times: `9:42 PM`, with the day in front
 * when it is more than most of a day away (`Sat 1:05 AM`). Empty past a week, where a time of day
 * means nothing.
 */
export function formatClockIn(seconds: number | null | undefined, now = Date.now()): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0 || seconds > 7 * 86400) return "";
  const at = new Date(now + seconds * 1000);
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  // Within the next day the time alone is clear, even past midnight.
  const soon = seconds < 20 * 3600 || new Date(now).toDateString() === at.toDateString();
  return soon ? time : `${at.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

/** How long ago something was, roughly: `just now`, `12m ago`, `3h ago`, `2d ago`. */
export function formatAgo(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return "just now";
  if (total < 3600) return `${Math.floor(total / 60)}m ago`;
  if (total < 86400) return `${Math.floor(total / 3600)}h ago`;
  return `${Math.floor(total / 86400)}d ago`;
}

/** A map as the collapsed minimap writes it, `Victoria Road : Henesys`, which is how the session tracker keys maps. */
export function mapLabel(map: { street: string | null; name: string }): string {
  return map.street ? `${map.street} : ${map.name}` : map.name;
}

/** How far a map is from the player: portals, and steps with any travel turned on. */
export function groundDistance(ground: { hops: number | null; travel: { hops: number } | null }, located: boolean): string {
  if (ground.hops === 0) return "you're here";
  const walk = ground.hops == null ? "no portal route" : `${ground.hops} portal${ground.hops === 1 ? "" : "s"}`;
  if (ground.travel) return `${walk} · ${ground.travel.hops} with travel`;
  return ground.hops == null && !located ? "" : walk;
}

/**
 * A quest's name apart from the bracketed series or kind the game writes in front of it, such as
 * `[Event] Halloween Candies`, so the tag can be shown small beside the name.
 */
export function questTitle(name: string): { tag: string | null; name: string } {
  const m = /^\[([^\]]+)\]\s*(.+)$/.exec(name.trim());
  return m ? { tag: m[1].trim(), name: m[2] } : { tag: null, name };
}

/** A party size as the log shows it: `Solo`, `4 ppl`. Null when it wasn't read. */
export function partyLabel(size: number | null | undefined): string | null {
  if (size == null) return null;
  return size <= 1 ? "Solo" : `${size} ppl`;
}

/** A monster's name as the game shows it. The map data numbers variants that share a name, such
 *  as Jr. Boogie 1 and 2 or Fairy 1 to 4. */
export const monsterLabel = (name: string) => name.replace(/ \d$/, "");

/** The street and name of a map label, for two-line display. */
export function splitMapLabel(label: string): { street: string | null; name: string } {
  const at = label.indexOf(" : ");
  return at < 0 ? { street: null, name: label } : { street: label.slice(0, at), name: label.slice(at + 3) };
}

/**
 * A price as typed: `120000`, `120,000`, `120k`, `1.2m`. Null when it isn't one.
 */
export function parsePrice(text: string): number | null {
  const match = text.trim().toLowerCase().replace(/[,\s_]/g, "").match(/^(\d+(?:\.\d+)?)([kmb]?)$/);
  if (!match) return null;
  const scale = { "": 1, k: 1e3, m: 1e6, b: 1e9 }[match[2] as "" | "k" | "m" | "b"];
  const value = Math.round(Number(match[1]) * scale);
  return value > 0 && Number.isSafeInteger(value) ? value : null;
}

/** A day as `29 Oct`, for logged records. */
export function formatDay(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** Mesos in short form without a trailing `.0`: `85k`, `1.2M`, `950`. */
export function formatMesos(value: number | null | undefined): string {
  return formatCompact(value).replace(/\.0(?=[kM])/, "");
}

/**
 * Attack speed as the game's tooltips word it, from the data's number. Only the numbers seen
 * beside a tooltip in Classic are named; others stay numbers rather than guess.
 */
export function attackSpeedName(speed: number): string | null {
  // 5: the Wooden Club's tooltip says Fast (2026-12-03).
  return ({ 3: "Very Fast", 4: "Fast", 5: "Fast", 7: "Slow" } as Record<number, string>)[speed] ?? null;
}

/** The data's attack speed as one line: `Fast (5)`, or the number alone where the name isn't known. */
export function attackSpeedText(speed: number): string {
  const name = attackSpeedName(speed);
  return name ? `${name} (${speed})` : String(speed);
}

/** A length of time in words: "40 s", "23 min", "1 h 5 min". */
export function formatSpan(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
}

/** A time of day from Unix seconds: "2:15 PM", with the weekday when not today. */
export function formatTimeOfDay(unix: number, now = Date.now()): string {
  const at = new Date(unix * 1000);
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return new Date(now).toDateString() === at.toDateString() ? time : `${at.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

/** What a session covers: "Started 2:15 PM · 23 min active of 41 min". Null before it starts. */
export function sessionCoverage(s: { startedAt: number | null; activeSeconds: number; elapsedSeconds: number } | null | undefined) {
  if (!s?.startedAt) return null;
  const started = formatTimeOfDay(s.startedAt);
  const of = s.elapsedSeconds >= s.activeSeconds + 60 ? ` of ${formatSpan(s.elapsedSeconds)}` : "";
  return { started, line: `Started ${started} · ${formatSpan(s.activeSeconds)} active${of}` };
}
