// Sharing a build plan as a code or a link, with no server: the player copies it and passes it on
// themselves. A link carries the code after the `#`, which the browser never sends to the site, so
// opening one only fills in the website's import screen, which the player confirms. The code is
// made and read by the backend (crates/leafline-core/src/build/share.rs); this only builds links
// and catches one arriving.

import { base } from "./base";
import { isWeb } from "./platform";

/** The website, for links made in the program. */
const SITE = "https://crazy3001.github.io/Leafline/";
/** A share link's fragment: `#build=<code>`. */
const FRAGMENT = "build=";

/** The link to a code: this site on the website, the public site in the program. */
export function shareLink(code: string): string {
  const site = isWeb ? `${location.origin}${base}/` : SITE;
  return `${site}#${FRAGMENT}${code}`;
}

/** A code from a link the player opened, waiting for the planner's import screen. */
export const incomingBuild = $state<{ code: string | null; seq: number }>({ code: null, seq: 0 });

/** Takes a share link's code out of the address, so a reload or a copied address doesn't bring it twice. */
function takeFromAddress() {
  const hash = location.hash.slice(1);
  if (!hash.startsWith(FRAGMENT)) return;
  let code = hash.slice(FRAGMENT.length);
  try {
    code = decodeURIComponent(code);
  } catch {
    // Left as it is: the backend says what is wrong with it.
  }
  if (!code.trim()) return;
  incomingBuild.code = code;
  incomingBuild.seq += 1;
  history.replaceState(history.state, "", location.pathname + location.search);
}

/** The import screen has it now, or the player turned it down. */
export function clearIncomingBuild() {
  incomingBuild.code = null;
}

// On the website, a link opened in a new tab or pasted into this one's address bar.
if (isWeb && typeof window !== "undefined") {
  takeFromAddress();
  window.addEventListener("hashchange", takeFromAddress);
}
