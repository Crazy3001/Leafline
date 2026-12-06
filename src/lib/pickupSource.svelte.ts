// Where a pickup most likely came from. The Pickup Log never says, so this is a guess: the
// monsters on the map it was picked up on whose known drops include the item, going by the map
// data and the drop list on this PC.

import { backend } from "$lib/api";
import type { MobRow } from "$lib/types";

/** Per map label, the monsters there that drop each item, by folded item name. */
const known = $state<Record<string, Record<string, MobRow[]>>>({});
/** When each map was last looked up, in ms: an empty answer (data not downloaded yet) is asked again later. */
const asked = new Map<string, number>();
const RETRY_MS = 60_000;

const fold = (name: string) => name.trim().toLowerCase();

/** The map's name without its street, as a "Street : Name" label shows it. */
export function mapName(label: string): string {
  const at = label.indexOf(" : ");
  return at >= 0 ? label.slice(at + 3) : label;
}

async function load(label: string): Promise<Record<string, MobRow[]>> {
  const at = label.indexOf(" : ");
  const street = at >= 0 ? label.slice(0, at) : null;
  const found = await backend.findMap(mapName(label), street, null);
  if (!found || found.score < 0.85 || !found.card.mobs.length) return {};
  const mobs = [...found.card.mobs].sort((a, b) => b.count - a.count);
  const drops = await backend.monsterDrops(mobs.map((m) => m.name));
  const byItem: Record<string, MobRow[]> = {};
  for (const mob of mobs) {
    const list = drops.find((d) => d.monster === mob.name);
    for (const drop of list?.drops ?? []) {
      const key = fold(drop.item);
      const at = (byItem[key] ??= []);
      if (!at.some((m) => m.name === mob.name)) at.push(mob);
    }
  }
  return byItem;
}

/**
 * The monsters on the map labelled `map` that drop the item named `item`, the most common there
 * first. Empty when no map was known, none there drops it, or the data isn't on this PC yet.
 */
export function droppers(map: string | null, item: string): MobRow[] {
  if (!map) return [];
  const last = asked.get(map);
  const empty = !known[map] || Object.keys(known[map]).length === 0;
  if (last == null || (empty && Date.now() - last > RETRY_MS)) {
    asked.set(map, Date.now());
    // Called while the page draws, where the lookup's own state changes aren't allowed: start it just after.
    Promise.resolve()
      .then(() => load(map))
      .then((found) => (known[map] = found))
      .catch(() => {});
  }
  return known[map]?.[fold(item)] ?? [];
}

const places = new Map<string, Promise<{ mapId: number; mobs: MobRow[] } | null>>();

/** The map labelled `label` ("Street : Name") and its monsters, the most common first; null when
 *  the map data can't name it for sure. Asked once per label. */
export function mapMonsters(label: string): Promise<{ mapId: number; mobs: MobRow[] } | null> {
  let found = places.get(label);
  if (!found) {
    const at = label.indexOf(" : ");
    found = backend
      .findMap(mapName(label), at >= 0 ? label.slice(0, at) : null, null)
      .then((match) =>
        match && match.score >= 0.85 ? { mapId: match.card.map.id, mobs: [...match.card.mobs].sort((a, b) => b.count - a.count) } : null,
      )
      .catch(() => null);
    places.set(label, found);
    // An answer of nothing (data not downloaded yet) is asked again next time.
    void found.then((value) => value || places.delete(label));
  }
  return found;
}
