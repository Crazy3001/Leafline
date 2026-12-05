<script lang="ts">
  // Reading the game: whether it is on, what is read, how often, and how well it is going. The
  // program reads the game window itself; the website reads a window the player shares.
  import { Play, RefreshCw, Square } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { backend } from "$lib/api";
  import ReaderStatus from "$lib/components/ReaderStatus.svelte";
  import ReadWindowCard from "$lib/components/ReadWindowCard.svelte";
  import { anyLook, forgetLooks, watchLooks } from "$lib/looks.svelte";
  import { can } from "$lib/platform";
  import { live, watchLive } from "$lib/readings.svelte";
  import { changeSettings, display, hotkey, keyHint } from "$lib/settings.svelte";
  import { tip } from "$lib/tip.svelte";
  import type { GameWindow, LiveChoice } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import Switch from "$lib/ui/Switch.svelte";

  import SettingGroup from "./SettingGroup.svelte";
  import SettingRow from "./SettingRow.svelte";

  const program = can.liveReading;
  const INTERVALS = [1, 2, 3, 5].map((id) => ({ id, label: `${id} s` }));
  const PAUSE_AFTER = [10, 15, 30, 60, 120].map((id) => ({ id, label: `${id} s` }));

  let windows = $state<GameWindow[]>([]);
  let liveError = $state<string | null>(null);

  watchLooks();
  let forgetting = $state(false);
  async function forgetLook() {
    forgetting = true;
    try {
      await forgetLooks();
    } finally {
      forgetting = false;
    }
  }

  function setLive(change: Partial<LiveChoice>) {
    changeSettings({ live: { ...display.live, ...change } });
  }

  async function loadWindows() {
    windows = await backend.liveWindows();
  }

  onMount(() => {
    watchLive();
    if (program) loadWindows();
  });

  /** "" is automatic, "saved" a picked window that isn't open, otherwise an index into `windows`. */
  const pickedWindow = $derived.by(() => {
    const w = display.live.window;
    if (!w) return "";
    const i = windows.findIndex((c) => c.title === w.title && c.class === w.class);
    return i >= 0 ? String(i) : "saved";
  });
  const autoWindow = $derived(windows.filter((w) => w.likelyGame));

  function pickWindow(value: string) {
    if (value === "saved") return;
    const w = value === "" ? null : windows[Number(value)];
    setLive({ window: w ? { title: w.title, class: w.class } : null });
  }

  const windowHelp = $derived(
    display.live.window
      ? "Your pick is remembered, even after the game restarts."
      : autoWindow.length === 1
        ? `Found: ${autoWindow[0].title}, ${autoWindow[0].width}×${autoWindow[0].height}.`
        : autoWindow.length > 1
          ? "More than one window looks like the game. Pick one."
          : "The game isn't running, or its window has an unusual name. Pick it once it's open.",
  );

  const status = $derived(live.liveStatus);
  const running = $derived(status.state === "reading" || status.state === "waiting");
  const statusHelp = $derived.by(() => {
    switch (status.state) {
      case "reading":
        return `${status.window}, ${status.width}×${status.height}. ${status.frames} reading${status.frames === 1 ? "" : "s"}, the last in ${Math.round(status.readMs)} ms.`;
      case "waiting":
        return status.reason;
      case "failed":
        return `Stopped by an error: ${status.message}`;
      default: {
        const key = hotkey("ToggleLive");
        return `Starting begins a new session.${key ? ` ${key} starts and stops it from the game.` : ""} It starts by itself with Leafline.`;
      }
    }
  });

  async function toggleLive() {
    liveError = null;
    try {
      if (running) await backend.stopLive();
      else await backend.startLive();
    } catch (e) {
      liveError = String(e);
    }
  }

  /** The program's way to read one on demand, said where automatic reading can be turned off. */
  const byHotkey = (action: string, what: string) => (program ? ` Off, only the hotkey${keyHint(action)} ${what}.` : "");
</script>

{#if program}
  <p class="intro">Leafline reads the game window the way OBS or Discord capture it. It only looks: no keys, clicks, memory, files or network traffic.</p>
  <SettingGroup>
    <SettingRow id="set-live" title="Live reading" help="Leafline is unofficial and Nexon hasn't approved overlays, so use it at your own risk.">
      <Switch id="set-live" label="Live reading" checked={display.live.enabled} onchange={(enabled) => setLive({ enabled })} />
    </SettingRow>
    <fieldset class="s-set" disabled={!display.live.enabled}>
      <legend class="s-sr">Game window</legend>
      <SettingRow title="Game window" help={windowHelp}>
        <select aria-label="Game window" value={pickedWindow} onchange={(e) => pickWindow(e.currentTarget.value)}>
          <option value="">Find it automatically</option>
          {#if pickedWindow === "saved" && display.live.window}
            <option value="saved">{display.live.window.title} (not open)</option>
          {/if}
          {#each windows as w, i (w.id)}
            <option value={String(i)}>{w.title} · {w.width}×{w.height}</option>
          {/each}
        </select>
        <button class="btn" use:tip={"Look for windows again"} aria-label="Look for windows again" onclick={loadWindows}>
          <RefreshCw size={13} />
        </button>
      </SettingRow>
      <SettingRow help={statusHelp}>
        {#snippet below()}
          <span class="state" class:on={status.state === "reading"} class:waiting={status.state === "waiting"}>
            {status.state === "reading" ? "Reading" : status.state === "waiting" ? "Waiting" : "Stopped"}
          </span>
        {/snippet}
        <Button onclick={toggleLive}>{#if running}<Square size={13} />Stop{:else}<Play size={13} />Start{/if}</Button>
      </SettingRow>
    </fieldset>
  </SettingGroup>
  {#if liveError}<p class="s-note s-after warn">{liveError}</p>{/if}
  {#if status.state === "reading" && status.smoothedUi}
    <p class="s-note s-after">
      The game's UI Size is Default Ratio, which smooths its text: some readings, such as loot names, may be missed. UI Size: Ideal Ratio, in
      the game's Graphics options, reads best.
    </p>
  {/if}
  {#if status.state === "reading" && status.hdr}
    <p class="s-note s-after warn">
      Windows HDR is on for the game's display, which washes the picture out and spoils readings. Turn HDR off in Windows display settings,
      then restart the game.
    </p>
  {/if}
  <p class="s-note s-after">Works windowed and in Full Screen. Pictures stay in memory unless you save one{keyHint("SaveFrame")}.</p>
{:else}
  <p class="intro">What Leafline reads from the game window you share with this page. It only looks at the picture, which stays on this computer.</p>
  <div class="share"><ReadWindowCard /></div>
{/if}

<fieldset class="plain" disabled={program && !display.live.enabled}>
  <legend class="s-sr">What is read</legend>
  <SettingGroup title="While you play">
    <SettingRow
      id="set-loot"
      title="Count loot"
      help="Counts what you pick up, for the Train tab's loot and profit."
      detail="Reads the lines at the bottom right four times a second. Off uses less CPU."
    >
      <Switch id="set-loot" label="Count loot" checked={display.live.pickupLog} onchange={(pickupLog) => setLive({ pickupLog })} />
    </SettingRow>
    <SettingRow
      id="set-tooltips"
      title="Item cards"
      help="Rest the mouse on an item in game to get its card in Look up."
      detail={program
        ? `Read from the item's tooltip. Off, only the Read item hotkey${keyHint("ReadItem")} reads one.`
        : "Its name and stats are read from the tooltip. A stat that can't be read for sure shows the item's usual value, and an item it can't name for sure shows no card."}
    >
      <Switch id="set-tooltips" label="Item cards" checked={display.live.itemTooltips} onchange={(itemTooltips) => setLive({ itemTooltips })} />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="When you open a window in game">
    <SettingRow
      id="set-windows"
      title="Stats and skills"
      help="Hold your Stat or Skill window still to update your build."
      detail={`Your build in the Character tab moves to what the window shows. A skill whose name can't be read for sure is left as your build had it.${byHotkey("ReadCharacter", "reads them")}`}
    >
      <Switch id="set-windows" label="Stats and skills" checked={display.live.characterWindows} onchange={(characterWindows) => setLive({ characterWindows })} />
    </SettingRow>
    {#if !program}
      <SettingRow
        id="set-worn"
        title="What you wear"
        help="Hold your Equipment window still on the Equip tab to record your gear."
        detail="Leafline names what each slot holds and keeps your build's worn gear in step. Hover a worn item in game to read that copy's own stats."
      >
        <Switch id="set-worn" label="What you wear" checked={display.live.wornGear !== false} onchange={(wornGear) => setLive({ wornGear })} />
      </SettingRow>
    {/if}
    <SettingRow
      id="set-look"
      title="Your character's look"
      help="Hold your own Character Info still to show your picture beside your name. It stays on this PC."
      detail="Only your own: another player's window is never kept. The picture isn't put on share cards."
    >
      {#if anyLook()}<Button size="sm" disabled={forgetting} onclick={forgetLook}>Forget saved look</Button>{/if}
      <Switch id="set-look" label="Your character's look" checked={display.live.characterLook !== false} onchange={(characterLook) => setLive({ characterLook })} />
    </SettingRow>
    <SettingRow
      id="set-bag"
      title="Sell or keep"
      help="Hold your inventory still on a tab to see what to sell and what to keep."
      detail={`Items are named by their pictures, downloaded from OSMS the first time. One it can't name for sure is listed as not recognised.${byHotkey("CheckBag", "checks it")}`}
    >
      <Switch id="set-bag" label="Sell or keep" checked={display.live.bagCheck} onchange={(bagCheck) => setLive({ bagCheck })} />
    </SettingRow>
    <SettingRow
      id="set-quests"
      title="Quest log"
      help="Scroll through your Quest window and the Quests tab keeps what it lists."
      detail={`Only quests whose titles match the quest data are kept.${program ? "" : " The detail pane on the right isn't read."}`}
    >
      <Switch id="set-quests" label="Quest log" checked={display.live.questWindow} onchange={(questWindow) => setLive({ questWindow })} />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Timing">
    <SettingRow title="Read every" help="Shorter catches quick changes; longer uses less CPU.">
      <Segmented label="Read every" value={display.live.interval} options={INTERVALS} onchange={(interval) => setLive({ interval })} />
    </SettingRow>
    <SettingRow title="Pause tracking after" help="How long without EXP before the clock stops, so breaks don't lower your rates.">
      <Segmented label="Pause tracking after" value={display.live.pauseAfter} options={PAUSE_AFTER} onchange={(pauseAfter) => setLive({ pauseAfter })} />
    </SettingRow>
  </SettingGroup>
</fieldset>

<SettingGroup title="What Leafline sees" id="sees">
  <div class="s-pad"><ReaderStatus /></div>
</SettingGroup>

<style>
  .intro {
    margin: 0;
    color: var(--muted);
  }

  .share {
    margin-top: var(--space-4);
  }

  .plain {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .plain:disabled {
    opacity: 0.45;
  }

  select {
    width: 240px;
    max-width: 100%;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
  }

  select:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .state {
    order: -1;
    justify-self: start;
    padding: 0 var(--space-2);
    border-radius: var(--radius-sm);
    background: var(--hover);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }

  .state.on {
    background: var(--good-soft);
    color: var(--good);
  }

  .state.waiting {
    background: var(--warn-soft);
    color: var(--warn);
  }
</style>
