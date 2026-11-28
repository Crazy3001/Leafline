<script lang="ts">
  import { ChevronDown } from "@lucide/svelte";

  import CharacterList from "$lib/components/CharacterList.svelte";
  import { characters, switched, watchSwitches } from "$lib/characters.svelte";
  import { shownCharacter, watchProfile } from "$lib/profile.svelte";
  watchProfile();
  watchSwitches();

  let open = $state(false);
  let button = $state<HTMLButtonElement>();
  let box = $state<HTMLElement>();

  /** Closes the list, focus back on the switch. */
  function close() {
    open = false;
    button?.focus();
  }
  const shown = $derived(shownCharacter());
  const none = $derived(characters.known.length === 0);
  /** A switch made by logging in, said for a few seconds. */
  const fresh = $derived(switched.name != null && !characters.all && switched.name === characters.active);
  function onkeydown(event: KeyboardEvent) {
    if (open && event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }

  /** A click outside the switch closes the list, leaving focus where the click put it. */
  function onpointerdown(event: PointerEvent) {
    if (open && box && !box.contains(event.target as Node)) open = false;
  }
</script>

<svelte:window {onkeydown} {onpointerdown} />

<div class="switch" bind:this={box}>
  <button class="current" class:fresh bind:this={button} aria-haspopup="listbox" aria-expanded={open}
    aria-label={none ? "Your character" : `Character: ${characters.all ? "All characters" : shown.name}. Pick another`}
    onclick={() => (open = !open)}>
    <strong>{characters.all ? "All characters" : shown.name ?? "Your character"}</strong><ChevronDown size={16} />
  </button>
  {#if characters.all}<small>Goal and potions: {characters.active}</small>
  {:else if fresh}<small>Switched: in game now</small>{/if}
  {#if open}<div class="menu"><CharacterList onpick={close} /></div>{/if}
</div>

<style>
  .switch { position: relative; min-width: 0; }
  .current { display: inline-flex; max-width: 100%; align-items: center; gap: 7px; padding: 0 4px 0 0; color: var(--text); border: 0; background: transparent; font: inherit; cursor: pointer; text-align: left; }
  .current strong { overflow-wrap: anywhere; font-size: clamp(19px, 1.7vw, 28px); line-height: 1.1; letter-spacing: -.045em; }
  .current :global(svg) { flex: none; color: var(--muted); }
  .current:hover, .current.fresh { color: var(--accent-text); }
  small { display: block; color: var(--good); }
  .menu { position: absolute; z-index: 5; top: calc(100% + 6px); left: 0; width: min(280px, 55vw); max-height: 55vh; overflow: auto; padding: 6px; border: 1px solid var(--control-line); border-radius: var(--radius); background: var(--surface-raised); box-shadow: var(--shadow-lg); }
  @container desk-main (max-width: 560px) {
    .switch { position: static; }
    .menu { left: 0; width: min(280px, 100%); }
  }
</style>
