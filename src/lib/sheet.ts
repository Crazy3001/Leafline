/** What the desk view's character page shows in its Stats card, from the character's readings. */
export interface SheetExtra {
  /** Mesos carried, and how old the number is where it is only remembered. */
  mesos: { value: number; note: string | null } | null;
  /** How to get the character's look, where none is saved. */
  hint: string | null;
}
