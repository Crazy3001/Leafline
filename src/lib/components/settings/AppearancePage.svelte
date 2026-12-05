<script lang="ts">
  // The theme, and in the program how the overlay sits over the game.
  import { hudLook, setHudLook } from "$lib/hudlook.svelte";
  import { can } from "$lib/platform";
  import { changeSettings, display } from "$lib/settings.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import Switch from "$lib/ui/Switch.svelte";
  import ThemePicker from "$lib/ui/ThemePicker.svelte";
  import { websiteDesk } from "$lib/website/desk.svelte";

  import SettingGroup from "./SettingGroup.svelte";
  import SettingRow from "./SettingRow.svelte";

  let opacity = $state(100);
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    opacity = Math.round(display.opacity * 100);
  });

  /** The text sizes on offer, as a share of the normal size. */
  const SIZES = [
    { id: 90, label: "Small" },
    { id: 100, label: "Normal" },
    { id: 115, label: "Large" },
    { id: 130, label: "Larger" },
  ];

  /** The offered size closest to the one set, for sizes picked before there were four. */
  function nearestSize(value: number) {
    return SIZES.reduce((best, s) => (Math.abs(s.id - value) < Math.abs(best - value) ? s.id : best), 100);
  }

  /** Saves the slider a moment after it stops moving; every window follows. */
  function slide(value: number) {
    opacity = value;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => changeSettings({ opacity: value / 100 }), 120);
  }
</script>

<SettingGroup title="Theme" lead={websiteDesk() ? "Choose a theme for the website." : "Four looks over the same layout. Every Leafline window changes at once."} bare>
  <ThemePicker />
</SettingGroup>

{#if can.pins}
  <SettingGroup title="Overlay and pinned panels">
    <SettingRow id="set-opacity" title="Opacity" help="Lower it to see more of the game behind the panels.">
      <input id="set-opacity" type="range" min="40" max="100" step="5" value={opacity} oninput={(e) => slide(Number(e.currentTarget.value))} />
      <span class="value tabular">{opacity}%</span>
    </SettingRow>
    <SettingRow title="Text size" help="Text and controls in the overlay and pinned panels.">
      <Segmented label="Text size" value={nearestSize(Math.round(display.scale * 100))} options={SIZES} onchange={(v) => changeSettings({ scale: v / 100 })} />
    </SettingRow>
    <SettingRow title="Compact overlay" help="Focus is a card with EXP, rates, next step and quest. Classic is a one-line strip.">
      <Segmented
        label="Compact overlay look"
        value={hudLook.value}
        options={[
          { id: "focus", label: "Focus" },
          { id: "classic", label: "Classic" },
        ]}
        onchange={(value) => setHudLook(value)}
      />
    </SettingRow>
    <SettingRow id="set-top" title="Always on top" help="Keep the overlay and pinned panels above the game.">
      <Switch id="set-top" label="Always on top" checked={display.alwaysOnTop} onchange={(alwaysOnTop) => changeSettings({ alwaysOnTop })} />
    </SettingRow>
    <SettingRow id="set-focus" title="Keep the game focused" help="Clicking Leafline's windows doesn't take your keys from the game. Typing in a box still works.">
      <Switch id="set-focus" label="Keep the game focused" checked={display.keepGameFocus} onchange={(keepGameFocus) => changeSettings({ keepGameFocus })} />
    </SettingRow>
    <div class="preview s-pad" style:opacity={display.opacity}>
      <span class="eyebrow">Preview</span>
      <span class="sample">Lv 30 · 22.6k EXP / hr</span>
    </div>
  </SettingGroup>
{/if}

<style>
  input[type="range"] {
    width: 180px;
    accent-color: var(--accent);
  }

  .value {
    width: 38px;
    color: var(--muted);
    text-align: right;
  }

  .preview {
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: var(--glass);
  }

  .sample {
    font-weight: var(--weight-strong);
  }
</style>
