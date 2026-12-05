import type { Theme } from "$lib/types";

export interface ThemeChoice {
  id: Theme;
  name: string;
  /** One line under the name in the picker. */
  line: string;
}

export const WEBSITE_THEMES: ThemeChoice[] = [
  { id: "focus-dark", name: "Dark", line: "Midnight slate and maple gold" },
  { id: "focus-light", name: "Light", line: "Sky, parchment and maple orange" },
];

/** Keep the existing settings format. All three legacy families share these two palettes. */
export function palette(value: unknown): Theme {
  return value === "focus-light" || value === "ember-light" || value === "sprout-light" ? "focus-light" : "focus-dark";
}
