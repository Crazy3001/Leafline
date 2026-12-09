// What community sharing sends and never sends, in one place. The Privacy switch, the one-time offer
// and Settings → Privacy all show these lists, and backend/drops/README.md says the same. Each
// "Shared" entry names the upload fields it covers (paths into the JSON the app sends): the Worker
// refuses any field it doesn't know, and backend/drops/test/wording.test.ts fails when the Worker
// accepts a field no entry here names. Keep the words plain and the sentences short.

export interface SharedThing {
  /** What the player reads. */
  text: string;
  /** The upload fields it covers. */
  fields: string[];
}

export const SHARED: SharedThing[] = [
  { text: "The map", fields: ["maps.mapId"] },
  { text: "Items you picked up right after a kill there, and how many", fields: ["maps.items.itemId", "maps.items.count"] },
  { text: "Kills", fields: ["maps.kills", "maps.rates.kills"] },
  { text: "Mesos picked up", fields: ["maps.rates.mesos"] },
  { text: "EXP from kills (never quest EXP)", fields: ["maps.rates.exp"] },
  { text: "Active minutes", fields: ["seconds", "maps.rates.activeMinutes"] },
  { text: "Solo or party", fields: ["maps.rates.party"] },
  { text: "Your level band, 5 levels wide (like 30–34)", fields: ["maps.rates.levelBand"] },
  { text: "Your job branch (like Warrior or Thief)", fields: ["maps.rates.job"] },
  {
    text: "Where on the map you stood: the time in each small square of the minimap, added up (no path, no times)",
    fields: ["maps.heat.x", "maps.heat.y", "maps.heat.seconds"],
  },
  { text: "The Leafline version", fields: ["clientVersion"] },
  { text: "A random ID for the session, so it counts once", fields: ["sessionId"] },
  {
    text: "A random ID for this install and a Cloudflare bot check, or your sign-in ID only if you sign in",
    fields: ["installSecret", "turnstileToken"],
  },
  { text: "That you share it under CC BY-SA 4.0", fields: ["licence"] },
];

export const NEVER_SHARED: string[] = [
  "Your character's name",
  "Your exact level",
  "Chat",
  "Screenshots or pictures",
  "Other players",
  "Your IP address. It is kept only as a salted hash for rate limits, and deleted after 3 days.",
  "The time you played",
];

export const WHO_SEES =
  "Everyone can see the community lists, signed in or not. They show totals only: how often an item drops, and the middle and range of training rates. No list shows who reported what.";

export const LICENCE_TEXT =
  "What you share is published under CC BY-SA 4.0, so anyone may reuse it if they credit the Leafline community.";

export const TURN_OFF_TEXT =
  "Turn the Share switch off at any time. That stops all future uploads. Sessions under 10 active minutes are never sent.";
