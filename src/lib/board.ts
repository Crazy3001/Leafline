// "My layout" on the desk: boards of cards the player picks and arranges, in one to three columns
// with room underneath for cards that run the full width.
// Each card takes the height it needs and the page scrolls as one. Everything here is plain data
// and moves; board.svelte.ts keeps the live copy and DeskBoard.svelte draws it.

export type CardId =
  | "next"
  | "quests"
  | "map"
  | "pickups"
  | "today"
  | "item"
  | "timers"
  | "session"
  | "chart"
  | "goal"
  | "where"
  | "log"
  | "character"
  | "build"
  | "tracked"
  | "planner"
  | "lookup"
  | "questlist";

export type CardGroup = "Now" | "Training" | "Character" | "Browse";

/** How tall a card may be: all it needs, or a fixed height it scrolls inside. */
export type CardSize = "fit" | "short" | "tall";

export interface CardSpec {
  id: CardId;
  title: string;
  about: string;
  group: CardGroup;
  /** The sizes offered, the starting one first. */
  sizes: CardSize[];
  /** Starts across the full width: its tables or tabs need the room. */
  wide?: boolean;
}

const ANY: CardSize[] = ["fit", "short", "tall"];
const LONG: CardSize[] = ["tall", "short", "fit"];

export const CARDS: CardSpec[] = [
  { id: "next", group: "Now", title: "Next up", about: "What's worth doing now, best first", sizes: ANY },
  { id: "quests", group: "Now", title: "Tracked quests", about: "The quests you're on and how far along", sizes: ANY },
  { id: "map", group: "Now", title: "Current map", about: "Where you are: monsters, drops and ways out", sizes: ANY },
  { id: "pickups", group: "Now", title: "Session pickups", about: "Items and mesos picked up this session", sizes: ANY },
  { id: "today", group: "Now", title: "Today", about: "Play, EXP, mesos and items since midnight", sizes: ["fit"] },
  { id: "item", group: "Now", title: "Last read item", about: "The item you last rested the mouse on", sizes: ANY },
  { id: "timers", group: "Now", title: "Timers", about: "Countdowns you start yourself", sizes: ["fit"] },
  { id: "session", group: "Training", title: "This session", about: "Rates, this map, your maps and what came in", sizes: ANY },
  { id: "chart", group: "Training", title: "Session graph", about: "How your rate has moved", sizes: ["fit"] },
  { id: "goal", group: "Training", title: "Level goal", about: "How much play to the level you want", sizes: ["fit"] },
  { id: "where", group: "Training", title: "Where to train", about: "Maps for your level", sizes: LONG },
  { id: "log", group: "Training", title: "Training log", about: "Past sessions and maps", sizes: ["tall", "short"], wide: true },
  { id: "character", group: "Character", title: "Character", about: "Level, bars, mesos and stats as read", sizes: ANY },
  { id: "build", group: "Character", title: "Build", about: "What your plan says at this level", sizes: ANY },
  { id: "tracked", group: "Character", title: "Tracked items", about: "Starred items and who drops them", sizes: ANY },
  { id: "planner", group: "Character", title: "Build planner", about: "The whole planner", sizes: ["tall"], wide: true },
  { id: "lookup", group: "Browse", title: "Look up", about: "Items, monsters, maps, NPCs, skills and crafting", sizes: LONG },
  { id: "questlist", group: "Browse", title: "Quest list", about: "Every quest, with search", sizes: LONG },
];

export const GROUPS: CardGroup[] = ["Now", "Training", "Character", "Browse"];

export function spec(id: CardId): CardSpec {
  return CARDS.find((c) => c.id === id) ?? CARDS[0];
}

export type BoardLayout = "one" | "two" | "wideLeft" | "wideRight" | "three";

export const LAYOUTS: { id: BoardLayout; label: string; columns: number }[] = [
  { id: "one", label: "One column", columns: 1 },
  { id: "two", label: "Two equal", columns: 2 },
  { id: "wideLeft", label: "Wide left", columns: 2 },
  { id: "wideRight", label: "Wide right", columns: 2 },
  { id: "three", label: "Three", columns: 3 },
];

export const columnsIn = (layout: BoardLayout) => LAYOUTS.find((l) => l.id === layout)?.columns ?? 1;

export interface Placed {
  id: CardId;
  size: CardSize;
}

export interface Board {
  id: string;
  name: string;
  layout: BoardLayout;
  /** Exactly as many as the layout has. A card is on a board at most once. */
  columns: Placed[][];
  /** Cards across the full width, under the columns. */
  below: Placed[];
}

export interface BoardPrefs {
  boards: Board[];
  active: string;
}

/** How many boards can be added. Layouts carried over from before may be more. */
export const MAX_BOARDS = 3;
export const MAX_NAME = 24;

export const BOARD_KEY = "leafline.desk.boards";
/** Where the tabs of columns from before boards were saved. Read once, never written here. */
const OLD_KEY = "leafline.desk";

export const placed = (id: CardId, size?: CardSize): Placed => {
  const sizes = spec(id).sizes;
  return { id, size: size && sizes.includes(size) ? size : sizes[0] };
};

export function startingBoard(id = "board1", name = "My board"): Board {
  return {
    id,
    name,
    layout: "three",
    columns: [
      [placed("next"), placed("quests")],
      [placed("map"), placed("pickups")],
      [placed("chart"), placed("goal"), placed("timers")],
    ],
    below: [],
  };
}

/** Every place cards can be: the columns, then the full width under them (the last one). */
export const lanes = (board: Board): Placed[][] => [...board.columns, board.below];

export const cardsOn = (board: Board): CardId[] => lanes(board).flatMap((c) => c.map((p) => p.id));

/** A copy of the board with its lanes changed by `make`, which may change them in place. */
function withLanes(board: Board, make: (lanes: Placed[][]) => void): Board {
  const next = lanes(board).map((c) => c.map((p) => ({ ...p })));
  make(next);
  const below = next.pop()!;
  return { ...board, columns: next, below };
}

export function find(board: Board, id: CardId): [number, number] | null {
  const all = lanes(board);
  for (let c = 0; c < all.length; c++) {
    const at = all[c].findIndex((p) => p.id === id);
    if (at >= 0) return [c, at];
  }
  return null;
}

const shortest = (columns: Placed[][]) => columns.reduce((best, c, i) => (c.length < columns[best].length ? i : best), 0);

/** Adds a card: a wide one across the bottom, any other to the column with the fewest. */
export function addCard(board: Board, id: CardId): Board {
  if (find(board, id)) return board;
  return withLanes(board, (all) => {
    const lane = spec(id).wide ? all.length - 1 : shortest(board.columns);
    all[lane].push(placed(id));
  });
}

export function removeCard(board: Board, id: CardId): Board {
  return withLanes(board, (all) => all.forEach((c, i) => (all[i] = c.filter((p) => p.id !== id))));
}

/** Puts a card in lane `lane`, before the card now at `index` there (or at the end). */
export function moveCard(board: Board, id: CardId, lane: number, index: number): Board {
  const from = find(board, id);
  if (!from || !lanes(board)[lane]) return board;
  // Taking it out of the same lane above the target moves the target up one.
  const to = from[0] === lane && from[1] < index ? index - 1 : index;
  return withLanes(board, (all) => {
    const [card] = all[from[0]].splice(from[1], 1);
    all[lane].splice(Math.max(0, Math.min(to, all[lane].length)), 0, card);
  });
}

/** Whether a card runs across the full width. */
export const isBelow = (board: Board, id: CardId) => board.below.some((p) => p.id === id);

/** Sends a card across the bottom, or back up into the shortest column. */
export function spread(board: Board, id: CardId): Board {
  const lane = isBelow(board, id) ? shortest(board.columns) : board.columns.length;
  return moveCard(board, id, lane, lanes(board)[lane].length);
}

export type Nudge = "up" | "down" | "left" | "right";

export function canNudge(board: Board, id: CardId, way: Nudge): boolean {
  const at = find(board, id);
  if (!at) return false;
  const [c, i] = at;
  if (way === "up") return i > 0;
  if (way === "down") return i < lanes(board)[c].length - 1;
  if (c === board.columns.length) return false;
  return way === "left" ? c > 0 : c < board.columns.length - 1;
}

/** One step up, down or across, for those not dragging. */
export function nudgeCard(board: Board, id: CardId, way: Nudge): Board {
  if (!canNudge(board, id, way)) return board;
  const [c, i] = find(board, id)!;
  if (way === "up") return moveCard(board, id, c, i - 1);
  if (way === "down") return moveCard(board, id, c, i + 2);
  const column = c + (way === "left" ? -1 : 1);
  return moveCard(board, id, column, Math.min(i, board.columns[column].length));
}

export function sizeCard(board: Board, id: CardId, size: CardSize): Board {
  return withLanes(board, (all) => all.forEach((c, i) => (all[i] = c.map((p) => (p.id === id ? placed(id, size) : p)))));
}

/** Changes the columns. Cards from columns that go join the last one left, so none are lost. */
export function setLayout(board: Board, layout: BoardLayout): Board {
  const count = columnsIn(layout);
  const next: Board = { ...board, layout, columns: board.columns.map((c) => [...c]) };
  while (next.columns.length < count) next.columns.push([]);
  const dropped = next.columns.splice(count).flat();
  next.columns[count - 1].push(...dropped);
  return next;
}

export function newBoardId(boards: Board[]): string {
  let n = 1;
  while (boards.some((b) => b.id === `board${n}`)) n++;
  return `board${n}`;
}

/** The board shown. */
export const activeBoard = (prefs: BoardPrefs): Board => prefs.boards.find((b) => b.id === prefs.active) ?? prefs.boards[0];

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => v != null && typeof v === "object" && !Array.isArray(v);

/** A saved board with anything unknown or doubled left out, or null if it isn't one. */
function readBoard(raw: unknown, taken: Board[]): Board | null {
  if (!isObject(raw) || !Array.isArray(raw.columns)) return null;
  const layout = LAYOUTS.find((l) => l.id === raw.layout)?.id ?? "three";
  const seen = new Set<string>();
  const read = (column: unknown) =>
    (Array.isArray(column) ? column : []).flatMap((p): Placed[] => {
      if (!isObject(p) || typeof p.id !== "string" || seen.has(p.id)) return [];
      const known = CARDS.find((c) => c.id === p.id);
      if (!known) return [];
      seen.add(known.id);
      return [placed(known.id, p.size as CardSize)];
    });
  const columns = raw.columns.map(read);
  const below = read(raw.below);
  const id = typeof raw.id === "string" && raw.id && !taken.some((b) => b.id === raw.id) ? raw.id : newBoardId(taken);
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, MAX_NAME) : "";
  const count = columnsIn(layout);
  while (columns.length < count) columns.push([]);
  const rest = columns.splice(count).flat();
  columns[count - 1].push(...rest);
  return { id, name: name || "My board", layout, columns, below };
}

// The tabs as they started before boards: one the player never changed isn't worth carrying over.
const OLD_TABS: { id: string; name: string; columns: string[][] }[] = [
  { id: "training", name: "Training", columns: [["train"], ["map"], ["character"]] },
  { id: "questing", name: "Questing", columns: [["quests"], ["map"], ["item"]] },
  { id: "character", name: "Character", columns: [["character"], ["item"]] },
  { id: "log", name: "Training log", columns: [["log"]] },
  { id: "planner", name: "Build planner", columns: [["planner"]] },
  { id: "custom1", name: "Custom 1", columns: [["map"], ["quests"]] },
  { id: "custom2", name: "Custom 2", columns: [["train"], ["item"]] },
];

/** The cards that show what an old panel did. */
const OLD_PANELS: Record<string, CardId[]> = {
  now: ["next"],
  character: ["character", "build"],
  stats: ["character"],
  build: ["build"],
  map: ["map"],
  train: ["session", "where"],
  quests: ["questlist"],
  item: ["lookup"],
  log: ["log"],
  planner: ["planner"],
};

function fromOldColumns(id: string, name: string, old: string[][]): Board | null {
  const seen = new Set<CardId>();
  const below: Placed[] = [];
  const columns = old
    .map((column) =>
      column
        .flatMap((panel) => (OLD_PANELS[panel] ?? []).filter((c) => !seen.has(c) && seen.add(c)).map((c) => placed(c)))
        // The training log and the planner run across the full width now.
        .filter((p) => !spec(p.id).wide || !below.push(p)),
    )
    .filter((c) => c.length > 0);
  if (!columns.length && !below.length) return null;
  if (!columns.length) columns.push([]);
  if (columns.length > 3) columns[2].push(...columns.splice(3).flat());
  const layout: BoardLayout = columns.length === 1 ? "one" : columns.length === 2 ? "two" : "three";
  return { id, name, layout, columns, below };
}

const isColumns = (v: unknown): v is string[][] =>
  Array.isArray(v) && v.length > 0 && v.every((c) => Array.isArray(c) && c.every((p) => typeof p === "string"));

/** Boards from the tabs of before: those the player renamed or rearranged. */
export function migrate(old: unknown): BoardPrefs {
  const boards: Board[] = [];
  let active = "";
  if (isObject(old)) {
    const tabs = Array.isArray(old.tabs) ? old.tabs.filter(isObject) : [];
    for (const d of OLD_TABS) {
      const own = tabs.find((t) => t.id === d.id);
      const columns = isColumns(own?.columns)
        ? own.columns
        : // From before tabs: the player's one layout.
          d.id === "custom1" && isColumns(old.mine)
          ? old.mine
          : d.columns;
      const name = (typeof own?.name === "string" && own.name.trim().slice(0, MAX_NAME)) || d.name;
      if (name === d.name && JSON.stringify(columns) === JSON.stringify(d.columns)) continue;
      const board = fromOldColumns(newBoardId(boards), name, columns);
      if (!board) continue;
      boards.push(board);
      if (old.active === d.id) active = board.id;
    }
  }
  if (!boards.length) boards.push(startingBoard());
  return { boards, active: active || boards[0].id };
}

/** The saved boards, or those the old tabs become, from what each key holds. */
export function readPrefs(saved: string | null, old: string | null): BoardPrefs {
  const parse = (text: string | null): unknown => {
    try {
      return JSON.parse(text ?? "null");
    } catch {
      return null;
    }
  };
  const own = parse(saved);
  if (isObject(own) && Array.isArray(own.boards)) {
    const boards: Board[] = [];
    for (const raw of own.boards) {
      const board = readBoard(raw, boards);
      if (board) boards.push(board);
    }
    if (boards.length) {
      const active = boards.some((b) => b.id === own.active) ? (own.active as string) : boards[0].id;
      return { boards, active };
    }
  }
  return migrate(parse(old));
}

export function loadBoards(): BoardPrefs {
  try {
    return readPrefs(localStorage.getItem(BOARD_KEY), localStorage.getItem(OLD_KEY));
  } catch {
    return migrate(null);
  }
}

export function saveBoards(prefs: BoardPrefs) {
  try {
    localStorage.setItem(BOARD_KEY, JSON.stringify(prefs));
  } catch {
    // A convenience only: the starting board still works.
  }
}
