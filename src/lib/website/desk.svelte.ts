import { page } from "$app/state";
import { isWeb } from "$lib/platform";

/** The website opens Desk on a computer and Overlay on a phone. Settings is shared. */
export function websiteDesk() {
  if (!isWeb) return false;
  return page.route.id === "/desk" ||
    (page.route.id === "/settings" && typeof window !== "undefined" && window.innerWidth >= 760);
}
