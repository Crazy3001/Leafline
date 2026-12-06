// Cloudflare Turnstile, the check an anonymous shared session carries. It runs out of sight in a
// corner of the page and shows itself only when Cloudflare wants a click. The program's window is
// on tauri.localhost and the website on crazy3001.github.io; the widget allows both (and localhost).

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
/** Long enough for a click when Cloudflare asks for one. */
const WAIT_MS = 90_000;

interface Turnstile {
  render(
    el: HTMLElement,
    options: {
      sitekey: string;
      appearance: "interaction-only";
      size?: "flexible" | "normal" | "compact";
      callback: (token: string) => void;
      "error-callback": () => void;
      "timeout-callback"?: () => void;
    },
  ): string;
  remove(id: string): void;
}

let loading: Promise<Turnstile> | null = null;

function script(): Promise<Turnstile> {
  const ready = () => (window as unknown as { turnstile?: Turnstile }).turnstile;
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const found = ready();
    if (found) return resolve(found);
    const tag = document.createElement("script");
    tag.src = SCRIPT;
    tag.async = true;
    tag.onload = () => {
      const t = ready();
      if (t) resolve(t);
      else reject(new Error("The check didn't load."));
    };
    tag.onerror = () => {
      tag.remove();
      reject(new Error("The check couldn't be reached."));
    };
    document.head.append(tag);
  }).catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

/** A one-time Turnstile token for `siteKey`. Rejects when the check fails or isn't answered. */
export async function getTurnstileToken(siteKey: string): Promise<string> {
  const turnstile = await script();
  const box = document.createElement("div");
  box.className = "turnstile-box";
  Object.assign(box.style, { position: "fixed", right: "12px", bottom: "12px", zIndex: "10000" });
  document.body.append(box);
  let id = "";
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The check wasn't answered.")), WAIT_MS);
      id = turnstile.render(box, {
        sitekey: siteKey,
        appearance: "interaction-only",
        callback: (token) => {
          clearTimeout(timer);
          resolve(token);
        },
        "error-callback": () => {
          clearTimeout(timer);
          reject(new Error("The check didn't pass."));
        },
        "timeout-callback": () => {
          clearTimeout(timer);
          reject(new Error("The check wasn't answered."));
        },
      });
    });
  } finally {
    if (id) turnstile.remove(id);
    box.remove();
  }
}
