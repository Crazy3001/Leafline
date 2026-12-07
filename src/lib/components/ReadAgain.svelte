<script lang="ts">
  // The website's "Read again" for one of the game's windows: what is kept of it is let go, and
  // the next look at the window counts even if nothing in it moved. Only while the game is being
  // read and shows the character looked at; the quest log is added to, never dropped.
  import { RotateCcw } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import { forgetTab } from "$lib/bag.svelte";
  import { characters } from "$lib/characters.svelte";
  import { isWeb } from "$lib/platform";
  import { profile } from "$lib/profile.svelte";
  import { live } from "$lib/readings.svelte";
  import { tip } from "$lib/tip.svelte";

  let {
    window: which,
    tab,
    onstart,
    ondone,
  }: {
    window: "bag" | "worn" | "quests";
    tab?: string;
    /** Before anything is let go, so the page can stay where it is. */
    onstart?: () => void;
    ondone?: () => void;
  } = $props();

  const WHAT = {
    bag: "Forgets what was read of this tab. Then open it in game and hold it still.",
    worn: "Forgets what was read of your worn gear. Then open the Equipment window in game and hold it still.",
    quests: "Reads the Quest window again. Open it in game and keep your mouse off it for a few seconds.",
  };

  const shown = $derived(isWeb && live.liveStatus.state === "reading" && profile.live);
  let asked = $state(false);
  let problem = $state<string | null>(null);

  async function again() {
    problem = null;
    onstart?.();
    try {
      const name = characters.active;
      if (name && which !== "quests") {
        await backend.forgetWindow(name, which === "bag" ? (tab ?? null) : null);
        if (which === "bag" && tab) forgetTab(name, tab);
      }
      if (__LEAFLINE_WEB__) (await import("$lib/platform/live")).readAgain(which);
      ondone?.();
      asked = true;
      setTimeout(() => (asked = false), 6000);
    } catch (err) {
      problem = err instanceof Error ? err.message : String(err);
    }
  }
</script>

{#if shown}
  <button type="button" use:tip={problem ?? WHAT[which]} onclick={() => void again()}>
    <RotateCcw size={12} />{problem ? "Couldn't. Try again" : asked ? "Now open it in game" : "Read again"}
  </button>
{/if}

<style>
  button {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-height: 26px;
    padding: 0 var(--space-2);
    color: var(--muted);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-pill);
    background: transparent;
    font: inherit;
    font-size: var(--text-xs);
    white-space: nowrap;
    cursor: pointer;
  }

  button:hover {
    color: var(--text);
    background: var(--hover);
  }

  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
