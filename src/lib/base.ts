// Where the app is served from, without a trailing slash: "/Leafline" on the website, "" in the program.
import { resolve } from "$app/paths";

export const base = resolve("/").replace(/\/$/, "");
