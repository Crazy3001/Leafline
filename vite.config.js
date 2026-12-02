import { defineConfig } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";
import adapter from "@sveltejs/adapter-static";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// Tauri doesn't have a Node.js server to do proper SSR
// so we use adapter-static with a fallback to index.html to put the site in SPA mode
// See: https://svelte.dev/docs/kit/single-page-apps
// See: https://v2.tauri.app/start/frontend/sveltekit/ for more info
//
// The website (`npm run build:web`, which sets LEAFLINE_TARGET=web) is the same pages served from
// GitHub Pages at crazy3001.github.io/Leafline: hence its base path and a 404.html fallback, which
// Pages serves for any address it doesn't have.
const web = process.env.LEAFLINE_TARGET === "web";

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    sveltekit({
      preprocess: vitePreprocess(),
      // Every import in the app says $lib. SvelteKit 3 dropped it as a built-in; this keeps it.
      alias: { $lib: "src/lib" },
      adapter: adapter(
        web ? { pages: "build-web", assets: "build-web", fallback: "404.html" } : { fallback: "index.html" },
      ),
      paths: { base: web ? "/Leafline" : "" },
      // The website writes a page per route (see routes/+layout.ts). The program's own windows with
      // a parameter in the address (a card, a pinned panel) aren't linked on the website.
      prerender: { handleUnseenRoutes: "ignore" },
    }),
  ],

  // The website is Vite's "web" mode. A constant, so the program's build drops the website's code.
  define: { __LEAFLINE_WEB__: JSON.stringify(mode === "web") },
  // Its own dependency cache, so the website's dev server (npm run dev:web) can run beside the
  // program's without rewriting the pre-bundled packages under the program's open windows.
  cacheDir: mode === "web" ? "node_modules/.vite-web" : "node_modules/.vite",

  // WebView2 and WKWebView both support top-level await, used to pick the backend.
  build: { target: "es2022" },
  // The website's worker imports its WebAssembly glue as a module.
  worker: { format: "es" },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || "127.0.0.1",
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching the Rust code and the build folders
      ignored: ["**/src-tauri/**", "**/crates/**", "**/target/**", "**/build-web/**"],
    },
  },
}));
