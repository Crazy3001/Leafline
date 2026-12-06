// Reference data from Leafline-data: where monsters live and what they are known to drop.
// Used to decide what needs a moderator, what counts as "on the drop table", and how much EXP a
// map's monsters could give at most.

import { Env, chunks, now } from './util';

const REFRESH_AFTER = 24 * 3600;

interface MonsterFile {
  id: number;
  exp?: number;
  spawns?: { map_id: number }[];
}
interface DropsFile {
  monsters: { id: number; drops: { item: number }[] }[];
}

/** Turns the two files into the pairs stored; exported for tests. */
export function parseRef(monsters: MonsterFile[], drops: DropsFile) {
  const monsterMaps: [number, number][] = [];
  const best = new Map<number, number>();
  for (const m of monsters) {
    for (const s of m.spawns ?? []) {
      monsterMaps.push([m.id, s.map_id]);
      if (typeof m.exp === 'number' && m.exp > (best.get(s.map_id) ?? 0)) best.set(s.map_id, m.exp);
    }
  }
  const mapExp: [number, number][] = [...best];
  const monsterItems: [number, number][] = [];
  for (const m of drops.monsters ?? []) for (const d of m.drops ?? []) monsterItems.push([m.id, d.item]);
  return { monsterMaps, monsterItems, mapExp };
}

/** Replaces the reference tables if they are older than a day (or `force`). */
export async function syncRef(env: Env, force = false): Promise<{ synced: boolean; monsterMaps?: number; monsterItems?: number }> {
  const last = await env.DB.prepare("SELECT value FROM ref_meta WHERE key = 'synced_at'").first<{ value: string }>();
  if (!force && last && now() - Number(last.value) < REFRESH_AFTER) return { synced: false };
  const [mRes, dRes] = await Promise.all([fetch(env.REF_MONSTERS_URL), fetch(env.REF_DROPS_URL)]);
  if (!mRes.ok || !dRes.ok) throw new Error(`reference download failed: ${mRes.status} / ${dRes.status}`);
  const { monsterMaps, monsterItems, mapExp } = parseRef((await mRes.json()) as MonsterFile[], (await dRes.json()) as DropsFile);
  if (monsterMaps.length === 0) throw new Error('reference data had no spawns; keeping the old tables');
  const statements = [
    env.DB.prepare('DELETE FROM ref_monster_maps'),
    env.DB.prepare('DELETE FROM ref_monster_items'),
    env.DB.prepare('DELETE FROM ref_map_exp'),
  ];
  for (const part of chunks(mapExp, 30)) {
    statements.push(
      env.DB.prepare(`INSERT OR IGNORE INTO ref_map_exp (map_id, best_exp) VALUES ${part.map(() => '(?, ?)').join(', ')}`).bind(...part.flat()),
    );
  }
  for (const part of chunks(monsterMaps, 30)) {
    statements.push(
      env.DB.prepare(`INSERT OR IGNORE INTO ref_monster_maps (monster_id, map_id) VALUES ${part.map(() => '(?, ?)').join(', ')}`).bind(
        ...part.flat(),
      ),
    );
  }
  for (const part of chunks(monsterItems, 30)) {
    statements.push(
      env.DB.prepare(`INSERT OR IGNORE INTO ref_monster_items (monster_id, item_id) VALUES ${part.map(() => '(?, ?)').join(', ')}`).bind(
        ...part.flat(),
      ),
    );
  }
  statements.push(
    env.DB.prepare("INSERT INTO ref_meta (key, value) VALUES ('synced_at', ?1) ON CONFLICT (key) DO UPDATE SET value = ?1").bind(
      String(now()),
    ),
  );
  await env.DB.batch(statements);
  return { synced: true, monsterMaps: monsterMaps.length, monsterItems: monsterItems.length };
}
