// The program's reads of the game's windows, noted as the website notes its own (see
// platform/live.ts): they tick Get started's rows, light the reading marks and say a quiet
// "Read your …" at the foot of the window. Each window listens for itself; the notes are kept in
// local storage, so every window agrees.

import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { backend } from "./api";
import { isWeb } from "./platform";
import { noteReads, openWindows, type WindowPart, type WindowViews } from "./readNotes.svelte";

let watching = false;

export function watchProgramReads() {
  if (isWeb || watching || typeof window === "undefined") return;
  watching = true;
  /** Reads from before this window opened aren't news. */
  const since = Date.now() / 1000;
  void backend.onCharacterRead((read) => {
    if (read.problem) return;
    const parts: WindowPart[] = [];
    if (read.stats) parts.push("stat");
    if (read.skills) parts.push("skills");
    noteReads(parts, null);
  });
  void backend.onBag((check) => {
    if (!check.busy && check.tab) noteReads([`bag:${check.tab}` as WindowPart], check.character);
  });
  void backend.onWorn((worn) => {
    if (!worn.problem) noteReads(["equip"], worn.character);
  });
  // The quest log changes for marks and the Quest Helper too: only a newer look at the Quest
  // window counts.
  const questSeen = new Map<string, number>();
  const quests = (name: string) =>
    backend
      .questLog(name)
      .then((log) => {
        const newest = Math.max(0, ...(log?.looks ?? []).map((l) => l.seenAt));
        const before = questSeen.get(name) ?? since;
        if (newest > before) noteReads(["quests"], name);
        questSeen.set(name, Math.max(before, newest));
      })
      .catch(() => {});
  void backend.onQuestLog((name) => void quests(name));
  // A look kept from Character Info: noted when the newest one is newer than the last seen.
  let lookAt = since;
  const looks = () =>
    backend
      .characterLooks()
      .then((list) => {
        const newest = list[0];
        if (!newest) return;
        if (newest.readAt > lookAt) noteReads(["look"], newest.name);
        lookAt = Math.max(lookAt, newest.readAt);
      })
      .catch(() => {});
  void looks();
  void backend.onKnownCharacter(() => void looks());
  // Which windows are being read right now, for "Reading your …" and the marks' Reading/Stuck.
  if (isTauri()) void listen<WindowViews>("window-views", (e) => (openWindows.views = e.payload));
  void backend.onLive((status) => {
    if (status.state !== "reading") openWindows.views = {};
  });
}
