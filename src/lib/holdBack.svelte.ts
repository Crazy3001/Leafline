// How many of an item to hold back from selling: what quests being done ask for, what later ones
// will, a recipe the player means to craft, and an amount of their own. Quest and recipe counts
// are from the map data. The player's choices are kept in this browser.

import { backend } from "./api";
import { shownCharacter } from "./profile.svelte";
import { questLog } from "./questlog.svelte";
import { followedQuests } from "./quests.svelte";
import { live } from "./readings.svelte";
import type { BagItem, QuestSheet, Recipe } from "./types";

/** Later quests counted ask for at most this many levels more than the character's. */
export const LEVELS_AHEAD = 10;

export interface HoldChoice {
  current: boolean;
  future: boolean;
  recipe: number | null;
  crafts: number;
  own: number;
}

const DEFAULT: HoldChoice = { current: true, future: false, recipe: null, crafts: 0, own: 0 };
const KEY = "leafline.holdBack";

function stored(): Record<string, HoldChoice> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") ?? {};
  } catch {
    return {};
  }
}

const choices = $state<Record<string, HoldChoice>>(stored());

const fold = (name: string | null | undefined) => name?.trim().toLowerCase() ?? "";
const keyOf = (character: string | null | undefined, item: string) => `${fold(character)}:${fold(item)}`;

export const choiceOf = (character: string | null | undefined, item: string): HoldChoice => ({ ...DEFAULT, ...choices[keyOf(character, item)] });

export function choose(character: string | null | undefined, item: string, change: Partial<HoldChoice>) {
  choices[keyOf(character, item)] = { ...choiceOf(character, item), ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(choices));
  } catch {
    // With the storage full, the choices last until the page is closed.
  }
}

/** Quest sheets and the recipes using an item, as they arrive. */
const sheets = $state<Record<number, QuestSheet>>({});
const recipes = $state<Record<number, Recipe[]>>({});
const asked = new Set<string>();

function once(key: string, load: () => Promise<void>) {
  if (asked.has(key)) return;
  asked.add(key);
  // Without map data yet, it is asked for again the next time.
  load().catch(() => asked.delete(key));
}

/** Fetches what the amounts of these items are worked out from. */
export function loadNeeds(items: BagItem[]) {
  for (const item of items) {
    for (const { id } of item.wantedBy) {
      once(`quest:${id}`, async () => {
        const found = await backend.questSheet(id, null, null, null);
        if (found) sheets[id] = found.sheet;
      });
    }
    if (item.keep.some((k) => k.kind === "recipe")) {
      const id = item.ids[0];
      once(`recipes:${id}`, async () => {
        recipes[id] = (await backend.itemCrafting(id))?.usedIn ?? [];
      });
    }
  }
}

export const recipesUsing = (item: BagItem): Recipe[] => recipes[item.ids[0]] ?? [];

export const askedBy = (recipe: Recipe, item: BagItem) => recipe.ingredients.filter((i) => item.ids.includes(i.id)).reduce((sum, i) => sum + i.count, 0);

export interface QuestAmount {
  id: number;
  name: string;
  count: number;
}

export interface Hold {
  choice: HoldChoice;
  current: QuestAmount[];
  future: QuestAmount[];
  crafting: number;
  total: number;
}

const sum = (list: QuestAmount[]) => list.reduce((total, quest) => total + quest.count, 0);

export function holdOf(item: BagItem, character: string | null | undefined): Hold {
  const choice = choiceOf(character, item.name);
  const log = questLog.log;
  const logged = log && (!character || !log.character || fold(log.character) === fold(character)) ? log.quests : [];
  const doing = new Set([
    ...followedQuests(character ?? undefined).map((f) => f.id),
    ...logged.filter((q) => q.state === "inProgress" && q.questId != null).map((q) => q.questId!),
  ]);
  const done = new Set(logged.filter((q) => q.done && q.state !== "inProgress").map((q) => q.questId));
  const shown = shownCharacter();
  const mine = !character || fold(shown.name) === fold(character);
  const helper = new Set(mine ? (live.analysis?.quest?.quests ?? []).map((q) => fold(q.title)) : []);
  const level = mine ? shown.level.value : null;

  const current: QuestAmount[] = [];
  const future: QuestAmount[] = [];
  for (const quest of new Map(item.wantedBy.map((q) => [q.id, q])).values()) {
    const sheet = sheets[quest.id];
    if (!sheet) continue;
    const count = sheet.objectives
      .filter((o) => o.guide.kind === "item" && [o.guide.target, o.guide.item].some((name) => fold(name) === fold(item.name)))
      .reduce((total, o) => total + o.count, 0);
    if (!count) continue;
    const entry = { id: quest.id, name: quest.name, count };
    if (doing.has(quest.id) || helper.has(fold(quest.name))) current.push(entry);
    else if (!done.has(quest.id) && (level == null || (sheet.row.levelMin ?? 0) <= level + LEVELS_AHEAD)) future.push(entry);
  }
  const recipe = recipesUsing(item).find((r) => r.id === choice.recipe);
  const crafting = recipe ? askedBy(recipe, item) * choice.crafts : 0;
  const total = (choice.current ? sum(current) : 0) + (choice.future ? sum(future) : 0) + crafting + choice.own;
  return { choice, current, future, crafting, total };
}
