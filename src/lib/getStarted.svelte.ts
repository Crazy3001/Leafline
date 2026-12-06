// How far the website's Get started checklist is, kept in this browser: the steps that have ticked
// (a tick stays, whatever the game does later), those skipped, and whether it was put away.

export type StepId = "game" | "share" | "windows" | "build" | "data";

export const STEPS: StepId[] = ["game", "share", "windows", "build", "data"];

interface Saved {
  dismissed: boolean;
  done: StepId[];
  skipped: StepId[];
}

const KEY = "leafline.getStarted.v1";

function stored(): Saved {
  const fresh: Saved = { dismissed: false, done: [], skipped: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    const known = (list: unknown) => (Array.isArray(list) ? STEPS.filter((id) => list.includes(id)) : []);
    return { dismissed: saved?.dismissed === true, done: known(saved?.done), skipped: known(saved?.skipped) };
  } catch {
    return fresh;
  }
}

export const started = $state<Saved>(typeof localStorage === "undefined" ? { dismissed: false, done: [], skipped: [] } : stored());

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(started));
  } catch {
    // For this visit only, then.
  }
}

if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) Object.assign(started, stored());
  });

export function tick(id: StepId) {
  if (started.done.includes(id)) return;
  started.done = [...started.done, id];
  started.skipped = started.skipped.filter((s) => s !== id);
  save();
}

export function skip(id: StepId, skipped = true) {
  started.skipped = skipped ? [...started.skipped.filter((s) => s !== id), id] : started.skipped.filter((s) => s !== id);
  save();
}

export function dismiss(dismissed = true) {
  started.dismissed = dismissed;
  save();
}
