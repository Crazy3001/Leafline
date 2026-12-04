// The one "Where" filter of the map, monster and NPC lists: an area or a region, never both.

const REGION = "region:";

export const whereValue = (query: { area: string | null; region: string | null }) =>
  query.area ?? (query.region ? REGION + query.region : null);

export const whereChange = (value: string | null) =>
  value?.startsWith(REGION) ? { area: null, region: value.slice(REGION.length) } : { area: value, region: null };

/** The regions that aren't already among the areas. */
export const regionGroup = (areas: string[], regions: string[]) => [
  { label: "Regions", options: regions.filter((r) => !areas.includes(r)).map((r) => ({ id: REGION + r, label: r })) },
];
