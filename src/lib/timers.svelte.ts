// Countdown timers the player starts themselves. One list for the whole window, kept in this PC's
// storage, which every Leafline window shares. A finished timer only reads "Done": no sound,
// popup or flashing asks the player to act.

export interface Countdown {
  id: number;
  name: string;
  seconds: number;
  /** When it was started, in ms. */
  startedAt: number;
}

const KEY = "leafline.timers";
export const PRESETS = [1, 5, 10, 30];
/** The longest a timer runs, in minutes. */
export const MAX_MINUTES = 600;

function load(): Countdown[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

export const timers = $state<{ list: Countdown[] }>({ list: load() });

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) timers.list = load();
  });
}

function store(next: Countdown[]) {
  timers.list = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Timers still run in this window.
  }
}

/** Whether a typed length can start a timer: an empty or zero box can't. */
export const usableMinutes = (minutes: number | null | undefined): minutes is number =>
  typeof minutes === "number" && minutes > 0 && minutes <= MAX_MINUTES;

export function startTimer(minutes: number, name = "") {
  if (!usableMinutes(minutes)) return;
  const id = Math.max(0, ...timers.list.map((t) => t.id)) + 1;
  const seconds = Math.max(1, Math.round(minutes * 60));
  store([...timers.list, { id, name: name.trim() || `${minutes} min timer`, seconds, startedAt: Date.now() }]);
}

export function restartTimer(id: number) {
  store(timers.list.map((t) => (t.id === id ? { ...t, startedAt: Date.now() } : t)));
}

export function removeTimer(id: number) {
  store(timers.list.filter((t) => t.id !== id));
}

/** Seconds left. `now` can lag a start by up to a tick, which must not add a second. */
export function secondsLeft(timer: Countdown, now: number): number {
  return Math.max(0, timer.seconds - Math.floor(Math.max(0, now - timer.startedAt) / 1000));
}
