// Links to Club FM (maplefm.gg), a player-run Free Market price board, in the form its maker, Maya,
// asked for on 2026-12-05: every link carries `ref=leafline`. Her permission covers links the
// player opens, and her logo with credit. Its prices stay on the site: nothing may be pulled from
// it automatically, so Leafline only builds addresses and never fetches anything from it.

const SITE = "https://maplefm.gg/";
const REF = "ref=leafline";

/** The site itself, for the credit. */
export const MAPLEFM_HOME = `${SITE}?${REF}`;

/** The stats a link can filter by, under the names tooltips and the item data use. */
const FILTERS: [string, RegExp][] = [
  ["ATT", /^(weapon )?(attack|att\.)$/i],
  ["MATT", /^magic( attack| att\.)?$/i],
  ["STR", /^str$/i],
  ["DEX", /^dex$/i],
  ["INT", /^int$/i],
  ["LUK", /^luk$/i],
  ["CRIT", /^crit(ical|\.)? rate$/i],
  ["CRITDMG", /^crit(ical|\.)? damage$/i],
  ["ACC", /^accuracy$/i],
  ["AVOID", /^(avoid(ability)?|evasion)$/i],
  ["SPEED", /^speed$/i],
  ["JUMP", /^jump$/i],
  ["HP", /^(max ?)?hp$/i],
  ["MP", /^(max ?)?mp$/i],
  ["WDEF", /^weapon def(\.|ense)?$/i],
];

export interface MarketFilter {
  stat: string;
  /** The total the item shows, not the bonus over base. */
  min: number;
}

/** The filters a link can carry for these stats. Ones the site doesn't filter by are left out. */
export function maplefmFilters(stats: { label: string; value: number }[]): MarketFilter[] {
  return FILTERS.flatMap(([stat, label]) => {
    const found = stats.find((s) => label.test(s.label.trim()));
    return found && found.value > 0 ? [{ stat, min: found.value }] : [];
  });
}

/**
 * The item's card there, by its name as the game shows it, showing copies with at least these
 * numbers. No world is named, so the player's own choice on the site stands.
 */
export function maplefmItem(name: string, filters: MarketFilter[] = []) {
  const stats = filters.map((f) => `&a=st:${f.stat}.${f.min}-`).join("");
  return `${SITE}?q=${encodeURIComponent(name.trim())}${stats}&${REF}`;
}
