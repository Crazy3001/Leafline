<script lang="ts">
  // The program's global hotkeys. Anything that would throw away keys the player picked asks first.
  import { Check } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { backend } from "$lib/api";
  import HotkeyButton from "$lib/components/HotkeyButton.svelte";
  import { changeSettings, display, keyName, usesNumpad } from "$lib/settings.svelte";
  import type { HotkeyChoice, ShortcutInfo } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";
  import Switch from "$lib/ui/Switch.svelte";

  import SettingGroup from "./SettingGroup.svelte";
  import SettingRow from "./SettingRow.svelte";

  let shortcuts = $state<ShortcutInfo[]>([]);
  let hotkeyError = $state<string | null>(null);
  /** When each hotkey last arrived, so the list can show it was received. */
  let received = $state<Record<string, number>>({});
  let now = $state(Date.now());
  let asking = $state<"suggested" | "clear" | null>(null);

  onMount(() => {
    backend.shortcuts().then((s) => (shortcuts = s));
    const stop = backend.onHotkey((action) => {
      received[action] = Date.now();
      now = Date.now();
      setTimeout(() => (now = Date.now()), 3100);
    });
    return () => {
      stop.then((unlisten) => unlisten());
    };
  });

  async function setHotkeys(change: Partial<HotkeyChoice>) {
    hotkeyError = null;
    asking = null;
    try {
      await changeSettings({ hotkeys: { ...display.hotkeys, ...change } });
    } catch (e) {
      hotkeyError = String(e);
      Object.assign(display, await backend.settings());
    }
    shortcuts = await backend.shortcuts();
  }

  function setKey(action: string, keys: string) {
    setHotkeys({ keys: { ...display.hotkeys.keys, [action]: keys } });
  }

  const suggested = $derived(Object.fromEntries(shortcuts.filter((s) => s.suggestedKeys).map((s) => [s.action, s.suggestedKeys])));
  const set = $derived(Object.entries(display.hotkeys.keys).filter(([, keys]) => keys));
  /** Keys set now that the suggested ones would change or drop. */
  const lost = $derived(set.filter(([action, keys]) => suggested[action] !== keys).length);

  function useSuggested() {
    if (lost && asking !== "suggested") asking = "suggested";
    else setHotkeys({ keys: suggested });
  }

  /** Hotkeys holding Ctrl or Alt, which the game also sees while they are held. */
  const gameModifiers = $derived(shortcuts.filter((s) => /(^|\+)(Ctrl|Alt)\+/.test(s.keys)));
  const taken = $derived(shortcuts.filter((s) => s.taken));
</script>

<p class="intro">
  They work while you play. Use Win with a numpad key or an F-key, such as Win+Num 0: the game can't bind Win, and a key on its own may never
  reach Leafline while the game is in front.
</p>

{#snippet keys(list: ShortcutInfo[])}
  {#each list as shortcut (shortcut.action)}
    <SettingRow>
      {#snippet below()}
        <span>
          {shortcut.label}
          {#if received[shortcut.action] && now - received[shortcut.action] < 3000}
            <span class="received"><Check size={11} />Received</span>
          {/if}
        </span>
      {/snippet}
      <HotkeyButton
        keys={shortcut.keys}
        taken={shortcut.taken}
        label={shortcut.label}
        disabled={!display.hotkeys.enabled}
        onchange={(value) => setKey(shortcut.action, value)}
      />
    </SettingRow>
  {/each}
{/snippet}

<SettingGroup>
  <SettingRow id="set-hotkeys" title="Use hotkeys" help="Click a key to change it, then press the new keys. Esc cancels; Backspace clears it.">
    <Switch id="set-hotkeys" label="Use hotkeys" checked={display.hotkeys.enabled} onchange={(enabled) => setHotkeys({ enabled })} />
  </SettingRow>
</SettingGroup>
{#if hotkeyError}<p class="s-note s-after warn">{hotkeyError}</p>{/if}
{#if taken.length}
  <p class="s-note s-after warn">
    Another program on this PC already uses {taken.map((s) => keyName(s.keys)).join(", ")}, so those hotkeys do nothing. Pick other keys.
  </p>
{/if}
{#if gameModifiers.length}
  <p class="s-note s-after warn">
    The game also sees Ctrl and Alt while you hold them, so {gameModifiers.map((s) => s.label.toLowerCase()).join(", ")} can make your character
    attack or jump if those are your keys. Win with an F-key avoids that.
  </p>
{/if}

<SettingGroup title="Main">
  {@render keys(shortcuts.filter((s) => s.inSetup))}
</SettingGroup>
<SettingGroup title="More">
  {@render keys(shortcuts.filter((s) => !s.inSetup))}
</SettingGroup>
{#if usesNumpad(display.hotkeys.keys)}<p class="s-note s-after">Numpad keys only work while Num Lock is on.</p>{/if}
<p class="s-note s-after">
  To check a hotkey, click into the game and press it there: "Received" shows beside it here. One that only works with this window in front
  won't work while you play.
</p>

<div class="actions">
  {#if asking}
    <span class="s-note warn" role="alert">
      {asking === "clear" ? `This clears all ${set.length} of your hotkeys.` : `This changes or removes ${lost} hotkey${lost === 1 ? "" : "s"} you set.`}
    </span>
    <Button variant="danger" onclick={() => (asking === "clear" ? setHotkeys({ keys: {} }) : useSuggested())}>
      {asking === "clear" ? "Clear them" : "Replace"}
    </Button>
    <Button variant="ghost" onclick={() => (asking = null)}>Keep mine</Button>
  {:else}
    <Button onclick={useSuggested}>Use the suggested keys</Button>
    {#if set.length}<Button onclick={() => (asking = "clear")}>Clear all</Button>{/if}
  {/if}
</div>

<style>
  .intro {
    margin: 0;
    color: var(--muted);
  }

  .received {
    display: inline-flex;
    align-items: center;
    gap: var(--space-0-5);
    margin-left: var(--space-2);
    color: var(--good);
    font-size: var(--text-md);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-4);
  }
</style>
