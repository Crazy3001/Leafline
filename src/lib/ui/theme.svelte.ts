// The look every window is drawn in: the website's Dark or Light (website/themes.css), in the
// program's windows as on the site. Settings saved under the six older looks keep working: each
// maps to its dark or light half.

import { display, settingsLoad, watchSettings } from "$lib/settings.svelte";
import { palette, WEBSITE_THEMES } from "./themes";
import type { Theme } from "$lib/types";

export interface ThemeChoice {
  id: Theme;
  name: string;
  /** One line under the name in the picker. */
  line: string;
  dark: boolean;
}

export const THEMES: ThemeChoice[] = [
  { id: "focus-dark", name: "Focus Dark", line: "Forest and leaf, big clear type", dark: true },
  { id: "focus-light", name: "Focus Light", line: "Soft sage, big clear type", dark: false },
  { id: "ember-dark", name: "Ember Dark", line: "Graphite and amber", dark: true },
  { id: "ember-light", name: "Ember Light", line: "Warm stone, dark header", dark: false },
  { id: "sprout-light", name: "Sprout Light", line: "Cream, ink and stickers", dark: false },
  { id: "sprout-dark", name: "Sprout Dark", line: "Plum, ink and stickers", dark: true },
];

/** The looks to pick from. */
export function choices() {
  return WEBSITE_THEMES;
}

export function selectedTheme(): Theme {
  return palette(currentTheme());
}

export function themeAttribute(theme: Theme): string {
  return palette(theme) === "focus-light" ? "website-light" : "website-dark";
}

/** Whether the look in use is a dark one. */
export function darkLook(): boolean {
  return palette(currentTheme()) === "focus-dark";
}

/** What the sun/moon button says and switches to. */
export function lightSwitch(): { label: string; to: Theme } {
  return darkLook() ? { label: "Switch to Light", to: "focus-light" } : { label: "Switch to Dark", to: "focus-dark" };
}

/** Remembered per window so a window opens in its look before the settings arrive. */
const KEY = "leafline.theme";

function known(value: unknown): value is Theme {
  return THEMES.some((t) => t.id === value);
}

function remembered(): Theme | null {
  try {
    const value = localStorage.getItem(KEY);
    return known(value) ? value : null;
  } catch {
    return null;
  }
}

/** Use the last visible choice while the records worker is opening. */
function currentTheme(): Theme {
  if (!settingsLoad.done) {
    const first = remembered();
    if (first) return first;
  }
  return known(display.theme) ? display.theme : "focus-dark";
}

function remember(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // The look still applies; it just isn't remembered for this window's next start.
  }
}

/**
 * Keeps <html data-theme> in step with the settings. Call once from the root layout, inside an
 * effect root (a component's script).
 */
export function followTheme() {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = themeAttribute(currentTheme());
  watchSettings();
  $effect(() => {
    const theme = currentTheme();
    document.documentElement.dataset.theme = themeAttribute(theme);
    if (settingsLoad.done) remember(theme);
  });
}
