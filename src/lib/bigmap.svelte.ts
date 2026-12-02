// The large map view: one map's picture over the whole window, opened by clicking any map
// picture. Each window's layout holds one.
import { closePeek } from "$lib/peek.svelte";

export type BigMapShown = {
  id: number;
  /** The portal the trip takes next from this map, as the picture that was clicked had it. */
  next: { portal: string | null; to: number } | null;
};

export const bigMap = $state<{ shown: BigMapShown | null }>({ shown: null });

export function openBigMap(id: number, next: BigMapShown["next"] = null) {
  // A card open under the view would only be hidden by it. Pinned cards stay.
  closePeek();
  bigMap.shown = { id, next };
}

export function closeBigMap() {
  bigMap.shown = null;
}
