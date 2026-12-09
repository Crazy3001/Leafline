// Joining what was read of one inventory tab at different scroll positions into one tall bag, and
// carrying the stats read from a hovered item from one read of a position to the next. Views are
// joined only where their rows agree in one way; anything else stays apart, so nothing is counted
// twice or put where it isn't.

import type { BagCheck, BagItem, SlotCopy } from "./types";

export const COLUMNS = 5;
export const ROWS = 6;

export interface BagCell {
  /** The read this cell comes from, and its slot there. */
  view: BagCheck;
  slot: number;
  /** Null: holds something no picture matched. */
  item: BagItem | null;
  /** The copy hovered in game, with its own stats. */
  copy: SlotCopy | null;
  /** What the picture was matched to, when the hovered copy said otherwise. */
  drawn?: BagItem;
}

export interface BagBlock {
  rows: (BagCell | null)[][];
  /** The reads joined, the newest first. */
  views: BagCheck[];
  /** The row the newest read starts at. */
  liveRow: number;
}

/** Items that must agree for two reads to be joined. */
const LEAST_ALIKE = 3;
/** One slot may differ (a new pickup, a stack used up) for each this many that agree. */
const ALIKE_PER_CHANGE = 8;
/** Scroll thumb offsets this close are the same position. */
export const SAME_SCROLL = 3;

export const positionKey = (view: BagCheck) => `${view.tab}:${view.scroll ?? "unknown"}`;

/** A name without the `(F)`, `(M)` or `(+N)` the tooltip adds, for comparing. */
const bareName = (name: string) => name.replace(/\((?:[FM]|\+\d+)\)/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Whether a hovered copy can be the item a slot's picture was matched to: the same name, or one
 * of the items drawn alike (the picture can't tell them apart; the tooltip can).
 */
export function copyFits(item: BagItem, copy: { item: { name: string }; id?: number }): boolean {
  return bareName(copy.item.name) === bareName(item.name) || (copy.id != null && item.ids.includes(copy.id));
}

/**
 * The item a hovered copy says a slot holds, among those drawn alike: its own name and NPC price
 * in place of the first match's and the range. What says to keep any of them still holds.
 */
export function narrowed(item: BagItem, copy: SlotCopy | null): BagItem {
  if (!copy || !item.alike?.length) return item;
  const one = item.alike.find((alike) => alike.id === copy.id) ?? item.alike.find((alike) => bareName(alike.name) === bareName(copy.item.name));
  return one ? { ...item, name: one.name, price: one.price, priceRange: null } : item;
}

/**
 * The item a hovered copy names when the slot's picture was matched to something else: the
 * tooltip is right where the two disagree. Only what the item data says of it is known, so quest
 * asks and the build's plans aren't checked for it.
 */
function told(found: Pick<BagItem, "slot" | "count" | "countUnsure">, copy: SlotCopy): BagItem | null {
  const facts = copy.facts;
  if (copy.id == null || !facts) return null;
  const keep: BagItem["keep"] = [];
  if (facts.quest) keep.push({ kind: "quest" });
  if (facts.scroll) keep.push({ kind: "scroll" });
  return { slot: found.slot, count: found.count, ...(found.countUnsure ? { countUnsure: true } : {}), ids: [copy.id], name: facts.name, price: facts.price, priceRange: null, untradable: facts.untradable, keep, wantedBy: [] };
}

function cellOf(view: BagCheck, slot: number): BagCell | null {
  const found = view.items.find((found) => found.slot === slot) ?? null;
  if (!found && !view.unknown.includes(slot)) return null;
  const read = view.reads?.[slot] ?? null;
  // No picture matched, but the hovered tooltip says what it is. Gear is one; how many of anything else isn't known.
  if (!found && read) return { view, slot, item: told({ slot, count: 1, countUnsure: view.tab !== "equip" }, read), copy: read };
  if (found && read && !copyFits(found, read)) {
    const item = told(found, read);
    return item ? { view, slot, item, copy: read, drawn: found } : { view, slot, item: found, copy: null };
  }
  return { view, slot, item: found && narrowed(found, read), copy: read };
}

const rowsOf = (view: BagCheck) =>
  Array.from({ length: ROWS }, (_, row) => Array.from({ length: COLUMNS }, (_, col) => cellOf(view, row * COLUMNS + col)));

/** Goes by the picture, so reads of one position join whatever was hovered in each. */
export const signature = (cell: BagCell | null) => {
  const item = cell?.drawn ?? cell?.item;
  return cell == null ? "" : item ? `i${item.ids[0]}` : "?";
};

interface Anchor {
  scroll: number | undefined;
  row: number;
}

/** Whether `view` can start at `row`, going by how far each read was scrolled. */
function inOrder(anchors: Anchor[], view: BagCheck, row: number) {
  const scroll = view.scroll;
  if (scroll == null) return true;
  return anchors.every((anchor) => {
    if (anchor.scroll == null) return true;
    const moved = scroll - anchor.scroll;
    if (row > anchor.row) return moved > 0;
    if (row < anchor.row) return moved < 0;
    return Math.abs(moved) <= SAME_SCROLL;
  });
}

/** The one row of `rows` that `view` starts at, or null when there is none or more than one. */
function fit(rows: BagBlock["rows"], anchors: Anchor[], view: BagCheck): number | null {
  const seen = rowsOf(view);
  const found: number[] = [];
  for (let start = 1 - ROWS; start < rows.length; start++) {
    if (!inOrder(anchors, view, start)) continue;
    let alike = 0;
    let changed = 0;
    for (let r = 0; r < ROWS; r++) {
      const have = rows[start + r];
      if (!have) continue;
      for (let col = 0; col < COLUMNS; col++) {
        const a = signature(have[col]);
        const b = signature(seen[r][col]);
        // An unrecognized slot may have been named in the other read.
        if (a && b && (a === "?" || b === "?")) continue;
        if (a !== b) changed++;
        else if (a) alike++;
      }
    }
    if (alike >= LEAST_ALIKE && changed <= Math.floor(alike / ALIKE_PER_CHANGE)) found.push(start);
  }
  return found.length === 1 ? found[0] : null;
}

/** The newer cell, filled in with what only the older read of it knows. */
function merged(newer: BagCell | null, older: BagCell | null): BagCell | null {
  if (!newer || !older) return newer;
  if (!newer.item && older.item) return older;
  if (!newer.copy && older.copy && newer.item && (older.drawn ?? older.item)?.ids[0] === newer.item.ids[0]) {
    if (copyFits(newer.item, older.copy)) return { ...newer, item: narrowed(newer.item, older.copy), copy: older.copy };
    const item = told(newer.item, older.copy);
    if (item) return { ...newer, item, copy: older.copy, drawn: newer.item };
  }
  return newer;
}

/** One tab's reads as blocks of joined rows; the first holds the newest read. `views` newest first. */
export function joinViews(views: BagCheck[]): BagBlock[] {
  const blocks: BagBlock[] = [];
  const rest = [...views];
  while (rest.length) {
    const base = rest.shift()!;
    const block: BagBlock = { rows: rowsOf(base), views: [base], liveRow: 0 };
    let anchors: Anchor[] = [{ scroll: base.scroll, row: 0 }];
    for (let i = 0; i < rest.length; ) {
      const view = rest[i];
      let start = fit(block.rows, anchors, view);
      if (start == null) {
        i++;
        continue;
      }
      if (start < 0) {
        const added = -start;
        block.rows.unshift(...Array.from({ length: added }, () => []));
        block.liveRow += added;
        anchors = anchors.map((a) => ({ ...a, row: a.row + added }));
        start = 0;
      }
      rowsOf(view).forEach((row, r) => {
        const have = block.rows[start + r];
        block.rows[start + r] = have?.length ? have.map((cell, col) => merged(cell, row[col])) : row;
      });
      anchors.push({ scroll: view.scroll, row: start });
      block.views.push(view);
      rest.splice(i, 1);
      // What was left out before may fit now there are more rows.
      i = 0;
    }
    blocks.push(block);
  }
  return blocks;
}

const slotMark = (view: BagCheck, slot: number) => {
  const item = view.items.find((found) => found.slot === slot);
  if (item) return `i:${item.name}`;
  return view.unknown.includes(slot) ? `u:${view.unknownIcons?.[slot] ?? ""}` : "";
};

const sameLayout = (a: BagCheck, b: BagCheck) =>
  Array.from({ length: ROWS * COLUMNS }, (_, slot) => slot).every((slot) => slotMark(a, slot) === slotMark(b, slot));

const occupied = (view: BagCheck, slot: number) => view.unknown.includes(slot) || view.items.some((item) => item.slot === slot);
const itemAt = (view: BagCheck, slot: number) => view.items.find((item) => item.slot === slot);

/** Slots that can have changed for two reads of a position still to be taken as one bag. */
const FEW_CHANGES = 8;

const differing = (a: BagCheck, b: BagCheck) =>
  Array.from({ length: ROWS * COLUMNS }, (_, slot) => slot).filter((slot) => {
    if (occupied(a, slot) !== occupied(b, slot)) return true;
    const [x, y] = [itemAt(a, slot), itemAt(b, slot)];
    return !!x && !!y && x.name !== y.name && !x.ids.some((id) => y.ids.includes(id));
  }).length;

/**
 * The hovered copies of an earlier read of the same position that still hold in `next`: all of
 * them when nothing moved; when the same slots are filled with nothing named otherwise, each copy
 * whose slot holds its item or something unrecognized; with only a few slots changed (something
 * sold, picked up or moved; the game leaves the rest where they are), each copy whose own slot
 * still does; else only an item still in its slot whose name stands once in both, so one copy's
 * stats aren't put on another.
 */
export function carryReads(previous: BagCheck, next: BagCheck): Record<number, SlotCopy> {
  const out: Record<number, SlotCopy> = {};
  const still = previous.readId === next.readId || sameLayout(previous, next);
  const fewChanged = still || differing(previous, next) <= FEW_CHANGES;
  for (const [key, copy] of Object.entries(previous.reads ?? {})) {
    const slot = Number(key);
    const named = (view: BagCheck) => view.items.filter((item) => copyFits(item, copy));
    const [before, after] = [named(previous), named(next)];
    const there = next.items.find((item) => item.slot === slot);
    // A copy the tooltip named where the picture couldn't stays on whatever the picture names there now: the tooltip outranks it.
    // Scrolls are drawn alike, and the picture's match can be one the tooltip overruled: such a copy
    // stays while the slot still shows that drawing (the matches share an item).
    const was = previous.items.find((item) => item.slot === slot);
    const sameDrawing = !!there && !!was && was.ids.some((id) => there.ids.includes(id));
    const holds = there ? sameDrawing || copyFits(there, copy) || (previous.unknown.includes(slot) && copy.facts != null) : next.unknown.includes(slot);
    if (still || (fewChanged && occupied(previous, slot) && holds) || (before.length === 1 && after.length === 1 && before[0].slot === slot && after[0].slot === slot)) out[slot] = copy;
  }
  return { ...out, ...next.reads };
}
