// Where the website's browser storage stands, apart from its worker, so pages the program also
// builds can read it without bundling the worker (the program has no web engine files to bundle).

/** Where the storage stands, for the banner that explains it. */
export const storage = $state<{
  state: "opening" | "open" | "in-use" | "moved" | "failed";
  problem: string | null;
}>({ state: "opening", problem: null });
