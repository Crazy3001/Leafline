// The live copy of My layout's boards, its undo steps, and the way a link from elsewhere points
// at a card that is already on the board.

import { activeBoard, cardsOn, loadBoards, saveBoards, type Board, type BoardPrefs, type CardId } from "./board";

const UNDO_STEPS = 30;

export const boards = $state<{ prefs: BoardPrefs; past: string[] }>({ prefs: loadBoards(), past: [] });

/** The card a link asked to be shown; `seq` counts up with each ask, until the board takes it. */
export const wanted = $state<{ card: CardId | null; seq: number }>({ card: null, seq: 0 });

export const shownBoard = (): Board => activeBoard(boards.prefs);

function save() {
  saveBoards($state.snapshot(boards.prefs));
}

/** A change that Undo can take back. */
export function edit(next: BoardPrefs) {
  const before = JSON.stringify(boards.prefs);
  if (JSON.stringify(next) === before) return;
  boards.past = [...boards.past.slice(1 - UNDO_STEPS), before];
  boards.prefs = next;
  save();
}

export function editBoard(next: Board) {
  const prefs = $state.snapshot(boards.prefs);
  edit({ ...prefs, boards: prefs.boards.map((b) => (b.id === next.id ? next : b)) });
}

export function undo() {
  const last = boards.past.at(-1);
  if (!last) return;
  boards.past = boards.past.slice(0, -1);
  boards.prefs = JSON.parse(last);
  save();
}

/** Which board shows isn't something to undo. */
export function showBoard(id: string) {
  boards.prefs.active = id;
  save();
}

/** Points at the first of these cards that the shown board has. False if it has none. */
export function showCard(...ids: CardId[]): boolean {
  const on = cardsOn(shownBoard());
  const card = ids.find((id) => on.includes(id));
  if (!card) return false;
  wanted.card = card;
  wanted.seq += 1;
  return true;
}
