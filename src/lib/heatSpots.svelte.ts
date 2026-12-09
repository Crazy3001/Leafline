// Training spots the player made from heat zones: several zones they loop between, kept as one
// named spot on that map. Saved with the records (so the records file and backup carry them) as
// the heat squares it covers, not as zone numbers, since zones are numbered busiest first and that
// order changes with play. Each time the heat loads, a zone counts toward a spot when most of its
// heat lies in the spot's squares, so new play there adds to the spot.

import { backend } from "./api";
import type { HeatSpot, HotArea, KeptSpot, MapHeat } from "./types";

export type TrainingSpot = KeptSpot;

/** One thing to pick and compare: a saved spot, or a zone in no spot. */
export interface HeatUnit {
  key: string;
  name: string;
  /** The zones in it, by their place in the heat's areas. */
  members: number[];
  /** Its totals and box over all its zones. */
  area: HotArea;
  spot: TrainingSpot | null;
  /** The zone's number, for a lone zone. */
  zone: number | null;
}

const ENOUGH = 600;

/** Where spots were kept before they went into the records (2026-12-09): moved over once. */
const OLD_KEY = "leafline.heat.spots";

function oldSpots(): Record<string, TrainingSpot[]> {
  try {
    const kept = JSON.parse(localStorage.getItem(OLD_KEY) ?? "null");
    return kept && typeof kept === "object" ? kept : {};
  } catch {
    return {};
  }
}

/** The kept spots of maps loaded so far, by map. */
const saved = $state<Record<string, TrainingSpot[]>>({});

/** Reads a map's kept spots from the records, moving over any this browser or PC kept before. */
export async function loadSpots(map: string): Promise<void> {
  let spots = await backend.heatSpots(map);
  const old = oldSpots();
  if (old[map]?.length) {
    if (!spots.length) spots = await backend.setHeatSpots(map, old[map]);
    delete old[map];
    try {
      if (Object.keys(old).length) localStorage.setItem(OLD_KEY, JSON.stringify(old));
      else localStorage.removeItem(OLD_KEY);
    } catch {
      // Left there, it is only moved again if the map has no spots.
    }
  }
  saved[map] = spots;
}

function save(map: string) {
  backend.setHeatSpots(map, $state.snapshot(saved[map] ?? [])).then(
    (spots) => (saved[map] = spots),
    () => {},
  );
}

export const spotsOn = (map: string): TrainingSpot[] => saved[map] ?? [];

const cellKey = (x: number, y: number) => `${x},${y}`;

/** Adds zones' totals and boxes into one. */
export function together(areas: HotArea[]): HotArea {
  const add = (f: (a: HotArea) => number) =>
    areas.reduce((n, a) => n + f(a), 0);
  const seconds = add((a) => a.seconds);
  return {
    left: Math.min(...areas.map((a) => a.left)),
    top: Math.min(...areas.map((a) => a.top)),
    right: Math.max(...areas.map((a) => a.right)),
    bottom: Math.max(...areas.map((a) => a.bottom)),
    x: seconds ? add((a) => a.x * a.seconds) / seconds : (areas[0]?.x ?? 0),
    y: seconds ? add((a) => a.y * a.seconds) / seconds : (areas[0]?.y ?? 0),
    seconds,
    exp: add((a) => a.exp),
    kills: add((a) => a.kills),
    mesos: add((a) => a.mesos),
    percent: add((a) => a.percent),
    enough: seconds >= ENOUGH,
    cells: areas.flatMap((a) => a.cells),
  };
}

/** How much of a zone's heat lies in a set of squares, 0 to 1. */
function inside(area: HotArea, cells: Set<string>): number {
  const weight = (c: HeatSpot) => Math.max(c.heat, 0.001);
  const all = area.cells.reduce((n, c) => n + weight(c), 0);
  const ins = area.cells.reduce(
    (n, c) => n + (cells.has(cellKey(c.x, c.y)) ? weight(c) : 0),
    0,
  );
  return all ? ins / all : 0;
}

/**
 * The map's heat as things to pick: the saved spots that have time here first, then every other
 * zone. Reads only; growSpots saves any spread.
 */
export function heatUnits(map: string, heat: MapHeat): HeatUnit[] {
  const spots = spotsOn(map);
  const owner = new Map<number, number>();
  heat.areas.forEach((area, i) => {
    let best = -1;
    let bestShare = 0.5;
    spots.forEach((spot, s) => {
      const share = inside(
        area,
        new Set(spot.cells.map(([x, y]) => cellKey(x, y))),
      );
      if (share >= bestShare) [best, bestShare] = [s, share];
    });
    if (best >= 0) owner.set(i, best);
  });

  const units: HeatUnit[] = [];
  spots.forEach((spot, s) => {
    const members = heat.areas
      .map((_, i) => i)
      .filter((i) => owner.get(i) === s);
    if (!members.length) return;
    const area = together(members.map((i) => heat.areas[i]));
    units.push({
      key: `spot:${spot.id}`,
      name: spot.name,
      members,
      area,
      spot,
      zone: null,
    });
  });
  heat.areas.forEach((area, i) => {
    if (!owner.has(i))
      units.push({
        key: `zone:${i}`,
        name: `Zone ${i + 1}`,
        members: [i],
        area,
        spot: null,
        zone: i + 1,
      });
  });
  return units;
}

/** Widens saved spots to cover their zones as they spread with play, so they keep matching. */
export function growSpots(map: string, units: HeatUnit[]) {
  let grew = false;
  for (const u of units) {
    if (!u.spot) continue;
    const have = new Set(u.spot.cells.map(([x, y]) => cellKey(x, y)));
    const more = u.area.cells.filter((c) => !have.has(cellKey(c.x, c.y)));
    if (more.length) {
      u.spot.cells.push(...more.map((c): [number, number] => [c.x, c.y]));
      grew = true;
    }
  }
  if (grew) save(map);
}

/** A name for a new spot that no other spot on the map has. */
export function freshName(map: string): string {
  const taken = new Set(spotsOn(map).map((s) => s.name.toLowerCase()));
  for (let n = 1; ; n++) if (!taken.has(`spot ${n}`)) return `Spot ${n}`;
}

/** Keeps picked spots and zones as one named spot, in place of any spots among them. Returns its key. */
export function keepSpot(map: string, name: string, units: HeatUnit[]): string {
  const cells = new Map<string, [number, number]>();
  for (const u of units) {
    for (const [x, y] of u.spot?.cells ?? []) cells.set(cellKey(x, y), [x, y]);
    for (const c of u.area.cells) cells.set(cellKey(c.x, c.y), [c.x, c.y]);
  }
  const gone = new Set(units.flatMap((u) => (u.spot ? [u.spot.id] : [])));
  const spot: TrainingSpot = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: name.trim() || freshName(map),
    cells: [...cells.values()],
  };
  saved[map] = [...spotsOn(map).filter((s) => !gone.has(s.id)), spot];
  save(map);
  return `spot:${spot.id}`;
}

export function renameSpot(map: string, id: string, name: string) {
  const spot = spotsOn(map).find((s) => s.id === id);
  if (!spot || !name.trim()) return;
  spot.name = name.trim();
  save(map);
}

/** Splits a spot back into its zones. */
export function splitSpot(map: string, id: string) {
  saved[map] = spotsOn(map).filter((s) => s.id !== id);
  save(map);
}
