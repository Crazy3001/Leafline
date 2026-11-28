import { page } from "$app/state";
import { isWeb } from "$lib/platform";

/** The website opens Desk on a computer and Overlay on a phone. Settings is shared. */
export function websiteDesk() {
  return page.route.id === "/desk" ||
    (isWeb && page.route.id === "/settings" && typeof window !== "undefined" && window.innerWidth >= 760);
}
