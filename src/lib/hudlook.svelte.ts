// Which look the compact in-game overlay wears: the Focus card, or the classic strip it replaced.
// A preference of this computer's windows only, so it lives in local storage; the settings window
// and the overlay hear each other's change through the storage event.

export type HudLook = "focus" | "classic";

const KEY = "leafline.overlay.hudLook";

function stored(): HudLook {
  try {
    return localStorage.getItem(KEY) === "classic" ? "classic" : "focus";
  } catch {
    return "focus";
  }
}

export const hudLook = $state<{ value: HudLook }>({ value: stored() });

export function setHudLook(value: HudLook) {
  hudLook.value = value;
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // Remembering the look is a convenience only.
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) hudLook.value = stored();
  });
}
