// A short highlight on a value that just changed from a reading: `use:flash={[who, value]}`. The
// first value, a value filled in where there was none, and another character's say nothing. The
// look is `.just-changed` in app.css. The website only.

import { isWeb } from "./platform";

const SHOWN_MS = 1600;

export function flash(node: HTMLElement, key: [who: string | null | undefined, value: unknown]) {
  let [who, value] = key;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    update([nextWho, next]: [string | null | undefined, unknown]) {
      const changed = isWeb && nextWho === who && value != null && next != null && next !== value;
      who = nextWho;
      value = next;
      if (!changed) return;
      clearTimeout(timer);
      node.classList.remove("just-changed");
      // Read a layout value so a change while it is still lit starts the highlight again.
      void node.offsetWidth;
      node.classList.add("just-changed");
      timer = setTimeout(() => node.classList.remove("just-changed"), SHOWN_MS);
    },
    destroy: () => clearTimeout(timer),
  };
}
