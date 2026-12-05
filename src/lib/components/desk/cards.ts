// How the board's cards look in the app: their icons, which need a frame of their own, and
// where their links lead.

import {
  CalendarDays,
  ChartLine,
  ChartNoAxesCombined,
  Coins,
  Flag,
  MapPin,
  Milestone,
  ScanLine,
  ScrollText,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Swords,
  Target,
  Timer,
  UserRound,
  Wrench,
} from "@lucide/svelte";

import type { CardId } from "$lib/board";

export const CARD_ICONS: Record<CardId, typeof Coins> = {
  next: Sparkles,
  quests: Flag,
  map: MapPin,
  pickups: ShoppingBag,
  today: CalendarDays,
  item: ScanLine,
  timers: Timer,
  session: Swords,
  chart: ChartNoAxesCombined,
  goal: Target,
  where: MapPin,
  log: ChartLine,
  character: UserRound,
  build: Wrench,
  tracked: Star,
  planner: Milestone,
  lookup: Search,
  questlist: ScrollText,
};

/** Cards that don't draw a card of their own. */
export const FRAMED: CardId[] = ["log", "build", "planner", "lookup", "questlist"];

/** Where the links on cards lead; the desk page decides whether a card on the board will do. */
export interface BoardLinks {
  me: () => void;
  quests: () => void;
  map: (id?: number) => void;
  maps: (place: string) => void;
  findMap: () => void;
  session: () => void;
  where: () => void;
  log: () => void;
  item: () => void;
  findItem: () => void;
}
