// Display settings shared by the overlay, pinned panels and the Settings window.

import { backend } from "./api";
import type { BuildRules, DisplaySettings } from "./types";

/** As in crates/leafline-core/src/build/rules.rs, in the same order. */
export const DEFAULT_RULES: BuildRules = {
  apPerLevel: 5,
  spPerLevel: 3,
  beginnerSpPerLevel: 1,
  advancementSp: 1,
  firstJobLevel: 10,
  secondJobLevel: 30,
};

export const display = $state<DisplaySettings>({
  opacity: 1,
  scale: 1,
  alwaysOnTop: true,
  keepGameFocus: true,
  compactShape: "card",
  hotkeys: { enabled: true, keys: {} },
  travel: { enabled: false, cabs: true, vipCabs: false, scrolls: true },
  live: { enabled: true, interval: 2, pauseAfter: 15, window: null, pickupLog: true, itemTooltips: true, characterWindows: true, bagCheck: true, questWindow: true, characterLook: true, wornGear: true },
  buildRules: DEFAULT_RULES,
  framesFolder: null,
  setupDone: false,
  updateCheck: false,
  showPictures: true,
  theme: "focus-dark",
});

const NUMPAD: Record<string, string> = { Add: "+", Subtract: "-", Multiply: "*", Divide: "/", Decimal: ".", Enter: "Enter" };

/** How a key is written for people: `ScrollLock` as `Scroll Lock`, `Super` as `Win`, `Numpad5` as `Num 5`. */
export function keyName(keys: string): string {
  return keys
    .split("+")
    .map((k) =>
      k.startsWith("Numpad")
        ? `Num ${NUMPAD[k.slice(6)] ?? k.slice(6)}`
        : ({ ScrollLock: "Scroll Lock", Super: "Win", PageUp: "Page Up", PageDown: "Page Down" }[k] ?? k),
    )
    .join("+");
}

/** The hotkey for an action as people read it, or "" if it has none or hotkeys are off. */
export function hotkey(action: string): string {
  const keys = display.hotkeys.enabled ? (display.hotkeys.keys[action] ?? "") : "";
  return keys ? keyName(keys) : "";
}

/**
 * Keeps hotkey presses quiet (reported, not run) until the returned function is called, renewing
 * the backend's 30-second hold so a page that disappears can't leave hotkeys dead.
 */
export function quietHotkeys(): () => void {
  backend.setHotkeysQuiet(true);
  const renew = setInterval(() => backend.setHotkeysQuiet(true), 10_000);
  return () => {
    clearInterval(renew);
    backend.setHotkeysQuiet(false);
  };
}

/** Whether any hotkey is a numpad key, which only arrives while Num Lock is on. */
export function usesNumpad(keys: Record<string, string>): boolean {
  return Object.values(keys).some((k) => /(^|\+)Numpad/.test(k));
}

/** ` (F10)` after a button's title, or nothing when that action has no hotkey. */
export function keyHint(action: string): string {
  const keys = hotkey(action);
  return keys ? ` (${keys})` : "";
}

/** Changes whenever the travel routes may use changes, for effects that ask for routes. */
export function travelKey(): string {
  const t = display.travel;
  return t.enabled ? `${t.cabs}${t.vipCabs}${t.scrolls}` : "off";
}

/** True once the saved settings have been read, so a window can tell a default from a choice. */
export const settingsLoad = $state({ done: false });

let watching = false;

/** Loads the settings once and follows changes made in the Settings window. */
export function watchSettings() {
  if (watching) return;
  watching = true;
  backend.settings().then((s) => {
    Object.assign(display, s);
    settingsLoad.done = true;
  });
  backend.onSettings((s) => Object.assign(display, s));
}

/** Saves a change; every window receives it through the settings event. */
export async function changeSettings(change: Partial<DisplaySettings>) {
  Object.assign(display, change);
  Object.assign(display, await backend.updateSettings({ ...display }));
}
