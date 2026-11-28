// The look every window is drawn in: one of six sets of colours, fonts, corners and outlines
// over the same layout (app.css for Ember Dark, ui/themes.css for the rest). Focus is the default.

import { display, settingsLoad, watchSettings } from "$lib/settings.svelte";
import { palette, WEBSITE_THEMES } from "./themes";
import { websiteDesk } from "$lib/website/desk.svelte";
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

/** Theme choices and stored ID for the surface currently open. */
export function choices() {
  return websiteDesk() ? WEBSITE_THEMES : THEMES;
}

export function selectedTheme(): Theme {
  const theme = currentTheme();
  return websiteDesk() ? palette(theme) : theme;
}

export function themeAttribute(theme: Theme): string {
  return websiteDesk() ? (palette(theme) === "focus-light" ? "website-light" : "website-dark") : theme;
}

/** Whether the look in use is a dark one. */
export function darkLook(): boolean {
  const theme = currentTheme();
  return THEMES.find((t) => t.id === theme)?.dark ?? true;
}

/** The same look's other half: Focus Dark and Focus Light, Ember Dark and Ember Light, and so on. */
const OTHER: Record<Theme, Theme> = {
  "focus-dark": "focus-light",
  "focus-light": "focus-dark",
  "ember-dark": "ember-light",
  "ember-light": "ember-dark",
  "sprout-light": "sprout-dark",
  "sprout-dark": "sprout-light",
};

/** What the sun/moon button says and switches to. */
export function lightSwitch(): { label: string; to: Theme } {
  if (websiteDesk()) {
    return darkLook() ? { label: "Switch to Light", to: "focus-light" } : { label: "Switch to Dark", to: "focus-dark" };
  }
  const to = OTHER[currentTheme()];
  const name = THEMES.find((t) => t.id === to)?.name ?? "";
  return { label: `Switch to ${name}`, to };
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
