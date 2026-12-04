// Searching everything at once: items, monsters, maps, NPCs, quests, skills and Leafline's own
// tools. The top row's drop-down and Look up both ask here, so they find the same things in the
// same order: the kind with the closest name first, and the closest names first within it.

import { backend } from "./api";
import { blankQuery, itemSlot } from "./items.svelte";
import { blankMonsterQuery } from "./monsters.svelte";
import type { PictureKind } from "./pictures";
import { blankNpcQuery } from "./places.svelte";
import { blankSearch } from "./quests.svelte";
import { loadSkills, skillData } from "./skills.svelte";
import { TOOLS } from "./shell/tabs";

export type FoundKind = "items" | "monsters" | "maps" | "npcs" | "quests" | "skills" | "tools";

export interface FoundRow {
  kind: FoundKind;
  /** The id in its kind; for a tool, its place in `TOOLS`. */
  id: number;
  name: string;
  line: string | null;
  aside: string | null;
  picture: PictureKind | null;
}

export interface FoundGroup {
  kind: FoundKind;
  label: string;
  /** Every match of this kind, of which `rows` are the first. */
  total: number;
  rows: FoundRow[];
  /** How close its closest name is; see `closeness`. */
  best: number;
}

/** The most rows a group carries. */
const MOST = 12;

/** The order of groups whose names are equally close. */
const ORDER: { kind: FoundKind; label: string }[] = [
  { kind: "items", label: "Items" },
  { kind: "monsters", label: "Monsters" },
  { kind: "maps", label: "Maps" },
  { kind: "npcs", label: "NPCs" },
  { kind: "quests", label: "Quests" },
  { kind: "skills", label: "Skills" },
  { kind: "tools", label: "Tools" },
];

/** 3 the name itself, 2 the name starts with the words, 1 a word of it does, 0 anything else. */
export function closeness(name: string, words: string): number {
  const n = name.toLowerCase();
  const w = words.trim().toLowerCase();
  if (!w) return 0;
  if (n === w) return 3;
  if (n.startsWith(w)) return 2;
  return n.split(/[^a-z0-9']+/).some((part) => part.startsWith(w)) ? 1 : 0;
}

function group(kind: FoundKind, rows: FoundRow[], total: number, words: string): FoundGroup | null {
  if (!total || !rows.length) return null;
  const ranked = rows
    .map((row, at) => ({ row, at, score: closeness(row.name, words) }))
    .sort((a, b) => b.score - a.score || a.at - b.at);
  return {
    kind,
    label: ORDER.find((k) => k.kind === kind)!.label,
    total,
    rows: ranked.slice(0, MOST).map((r) => r.row),
    best: ranked[0].score,
  };
}

function toolRows(words: string): FoundRow[] {
  const q = words.toLowerCase();
  return TOOLS.map((tool, id) => ({ tool, id }))
    // A word of the tool's name starting with what was typed; its line counts once there is enough to go on.
    .filter(
      ({ tool }) =>
        tool.title.toLowerCase().split(" ").some((word) => word.startsWith(q)) ||
        (q.length >= 3 && (tool.title.toLowerCase().includes(q) || tool.line.toLowerCase().includes(q))),
    )
    .map(({ tool, id }) => ({ kind: "tools", id, name: tool.title, line: tool.line, aside: null, picture: null }));
}

const levelSpan = (min: number | null) => (min == null ? null : `Lv ${min}`);

/** Every kind searched for `words`, closest first. `mapData` says whether the data kinds can be asked. */
export async function searchEverything(
  words: string,
  { ready, level, character }: { ready: boolean; level: number | null; character: string | null },
): Promise<FoundGroup[]> {
  const [items, monsters, maps, npcs, quests] = ready
    ? await Promise.all([
        backend.searchItems({ ...blankQuery(), text: words }, level, character).catch(() => null),
        backend.searchMonsters({ ...blankMonsterQuery(), text: words }).catch(() => null),
        backend.searchMaps(words).catch(() => null),
        backend.searchNpcs({ ...blankNpcQuery(), text: words }).catch(() => null),
        backend.searchQuests({ ...blankSearch(), text: words }).catch(() => null),
      ])
    : [null, null, null, null, null];
  await loadSkills();

  // "Closest" pages are guesses for when nothing matched: fine in a list of one kind, noise here.
  const real = <T extends { closest?: boolean }>(page: T | null) => (page && !page.closest ? page : null);
  const knownMaps = (maps ?? []).filter((m) => m.known);
  const q = words.toLowerCase();
  // By name or what it does, as the skills list searches.
  const terms = q.split(/\s+/).filter(Boolean);
  const skills = skillData.skills.filter((s) => terms.every((w) => s.name.toLowerCase().includes(w) || (s.description ?? "").toLowerCase().includes(w)));

  const groups = [
    group(
      "items",
      (real(items)?.items ?? []).map((i) => ({
        kind: "items",
        id: i.id,
        name: i.name,
        line: itemSlot(i),
        aside: i.kind === "equip" && i.reqLevel ? `Lv ${i.reqLevel}` : null,
        picture: "item",
      })),
      real(items)?.total ?? 0,
      words,
    ),
    group(
      "monsters",
      (real(monsters)?.monsters ?? []).map((m) => ({
        kind: "monsters",
        id: m.id,
        name: m.name,
        line: m.boss ? "Boss" : (m.note ?? null),
        aside: `Lv ${m.level}`,
        picture: "mob",
      })),
      real(monsters)?.total ?? 0,
      words,
    ),
    group(
      "maps",
      knownMaps.map((m) => ({ kind: "maps", id: m.id, name: m.name, line: m.street, aside: null, picture: "mark" })),
      knownMaps.length,
      words,
    ),
    group(
      "npcs",
      (real(npcs)?.npcs ?? []).map((n) => ({
        kind: "npcs",
        id: n.id,
        name: n.name,
        line: [n.map, n.maps > 1 ? `+${n.maps - 1} more` : null].filter(Boolean).join(" · ") || null,
        aside: n.quests ? `${n.quests} quest${n.quests === 1 ? "" : "s"}` : null,
        picture: "npc",
      })),
      real(npcs)?.total ?? 0,
      words,
    ),
    group(
      "quests",
      (quests?.quests ?? []).map((r) => ({
        kind: "quests",
        id: r.id,
        name: r.name,
        line: [r.region, r.giver].filter(Boolean).join(" · ") || null,
        aside: levelSpan(r.levelMin),
        picture: null,
      })),
      quests?.total ?? 0,
      words,
    ),
    group(
      "skills",
      skills.map((s) => ({
        kind: "skills",
        id: s.id,
        name: s.name,
        line: `${s.className}${s.jobTier && s.jobTier !== s.className ? ` · ${s.jobTier}` : ""}${s.passive ? " · passive" : ""}`,
        aside: `max ${s.maxLevel}`,
        picture: "skill",
      })),
      skills.length,
      words,
    ),
    group("tools", toolRows(words), toolRows(words).length, words),
  ].filter((g): g is FoundGroup => g != null);

  const place = (g: FoundGroup) => ORDER.findIndex((k) => k.kind === g.kind);
  return groups.sort((a, b) => b.best - a.best || place(a) - place(b));
}
