<script lang="ts">
  // Updates, feedback, what Leafline does and never does, and whose work it stands on.
  import { Check, ClipboardCopy, ExternalLink, ShieldCheck, X } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import { IDEA_URL, reportUrl } from "$lib/feedback";
  import { DROPS_URL, OSMS_URL, WIKI_URL } from "$lib/mapdata.svelte";
  import { MAPLEFM_HOME } from "$lib/maplefm";
  import { can, isWeb } from "$lib/platform";
  import { changeSettings, display } from "$lib/settings.svelte";
  import type { UpdateStatus } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";
  import Switch from "$lib/ui/Switch.svelte";

  import SettingGroup from "./SettingGroup.svelte";
  import SettingRow from "./SettingRow.svelte";

  let { version, update = $bindable() }: { version: string; update: UpdateStatus } = $props();

  let updateError = $state<string | null>(null);
  let copiedReport = $state<string | null>(null);

  async function checkNow() {
    updateError = null;
    try {
      update = await backend.checkForUpdate();
    } catch (e) {
      updateError = String(e);
    }
  }

  /** One quiet line on where the update check stands, or null when there's nothing to say. */
  const updateLine = $derived.by(() => {
    switch (update.state) {
      case "checking":
        return "Checking GitHub…";
      case "upToDate":
        return `Up to date: ${update.latest} is the latest release.`;
      case "unavailable":
        return update.reason;
      case "failed":
        return `Couldn't check: ${update.message} It tries again at the next start.`;
      default:
        return null;
    }
  });

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(await backend.diagnostics());
      copiedReport = "Copied. It holds no names, chat or file paths; paste it into your bug report.";
    } catch (e) {
      copiedReport = `Couldn't copy: ${e}`;
    }
  }

  const does = [
    "Reads what the game window shows, with text readers on this PC. Live reading can be turned off under Live reading.",
    "While live reading is on, also reads item tooltips you rest the mouse on, and your Stat, Skill, inventory, Quest and Character Info windows when you open them. Each has a switch.",
    "Shows map, monster, quest, skill and equipment facts from community data.",
    "Downloads the drop table from Leafline's data repository on GitHub when first needed and checks it daily, and who takes each quest in from mapleclassic.wiki along with the map data. Both are looked up on this PC.",
    "Keeps your settings, sessions, notes, drop log, builds and your character's picture on this PC.",
    "Asks GitHub for the latest version number at startup and every few hours, unless you turn the update check off. That request carries nothing about the game or you.",
  ];
  const doesNot = [
    "Read or change the game's memory or files.",
    "Read, block or change the game's network traffic.",
    "Inject into the game or draw inside it. The overlay is a separate window.",
    "Press keys or click for you. Nothing is automated: no botting, macros or auto-potions.",
    "Save pictures of your game, apart from your own character's picture and the ones you save yourself.",
    "Upload screenshots, readings or records anywhere.",
  ];
  // The website's own lists: it reads only a window the player shares, in the browser.
  const webDoes = [
    "Reads your name, level, EXP, mesos, map, Quest Helper and Pickup Log from the game window, only after you share it and only until you stop. The picture is read in this browser and never leaves this computer.",
    "While shared, also reads item tooltips you rest the mouse on, and your Stat, Skill, Equipment, inventory, Quest and Character Info windows when you open them. Each has a switch under Reading.",
    "Downloads a text-reading model (about 10 MB, from this site, kept by your browser) the first time you share the game, to read the map's name and the Quest Helper's titles.",
    "Shows map, monster, quest, skill and equipment facts from community data, downloaded to this browser.",
    "Keeps your settings, sessions, notes, drop log, builds and your character's picture in this browser on this computer.",
  ];
  const webDoesNot = [
    "Read or change the game's memory, files or network traffic.",
    "Press keys or click for you. Nothing is automated: no botting, macros or auto-potions.",
    "Keep pictures of your game, apart from your own character's picture and the ones you save yourself.",
    "Send anything it reads, or your records, anywhere. No accounts, no analytics.",
  ];

  const credits = [
    { what: "Map, monster, NPC, quest, skill and equipment data", who: "OSMS Data Explorer", licence: "CC BY 4.0", url: OSMS_URL },
    { what: "Monster drops", who: "StrategyWiki contributors", licence: "CC BY-SA 4.0", url: DROPS_URL },
    { what: "Community drop lists, once they are shown", who: "Leafline community drop reports", licence: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" },
    { what: "Taxi routes and return scrolls", who: "mapleclassic.wiki contributors", licence: "CC BY-NC-SA 4.0", url: WIKI_URL },
    { what: "Free Market price links; the prices stay on their site", who: "Club FM, maplefm.gg", licence: "Linked with permission", url: MAPLEFM_HOME },
    { what: "Icons", who: "Lucide", licence: "ISC", url: "https://lucide.dev" },
    { what: "App framework", who: "Tauri", licence: "MIT / Apache-2.0", url: "https://tauri.app" },
    { what: "Interface", who: "Svelte", licence: "MIT", url: "https://svelte.dev" },
    // The website reads the minimap title with ocrs; the program uses Windows' own OCR.
    ...(isWeb
      ? [{ what: "Reading the map's name (website)", who: "ocrs by Robert Knight, model trained on HierText", licence: "MIT / Apache-2.0; model data CC BY-SA 4.0", url: "https://github.com/robertknight/ocrs" }]
      : []),
  ];
</script>

<p class="intro">A free, unofficial {isWeb ? "companion" : "overlay"} for MapleStory Classic{version ? `, version ${version}` : ""}. It is not made, endorsed or supported by Nexon.</p>

{#if !isWeb}
  <SettingGroup title="Updates and setup">
    <SettingRow
      id="set-updates"
      title="Check for updates"
      help="At startup and every few hours, asks GitHub for the latest release number."
      detail="Nothing about the game or you is sent. An update is downloaded and installed only when you press Update, and Leafline starts again after."
    >
      {#snippet below()}
        {#if display.updateCheck && updateLine}<span class="s-note">{updateLine}</span>{/if}
        {#if updateError}<span class="s-note warn">{updateError}</span>{/if}
      {/snippet}
      {#if display.updateCheck}<Button size="sm" onclick={checkNow} disabled={update.state === "checking"}>Check now</Button>{/if}
      <Switch id="set-updates" label="Check for updates" checked={display.updateCheck} onchange={(updateCheck) => changeSettings({ updateCheck })} />
    </SettingRow>
    <SettingRow title="First-launch setup" help="Hotkeys, game settings that help Leafline read, and the map data.">
      <Button onclick={() => backend.showSetup()}>Run setup again</Button>
    </SettingRow>
  </SettingGroup>
{/if}

<SettingGroup title="Feedback" lead="Reports of what Leafline reads wrong make it better. The forms are on GitHub and need a free account.">
  <SettingRow
    title="Report a problem"
    help="A misread, a crash, or something that doesn't do what it says."
    detail={`For a misread, attach a picture: use This misread under ${isWeb ? "Reading" : "Live reading, or the camera button on the overlay"}. It shows your game, so crop out names and chat.`}
  >
    <Button onclick={() => backend.openLink(reportUrl(version))}>Open the form<ExternalLink size={11} /></Button>
  </SettingRow>
  <SettingRow title="Bug report details" help="Copies how Leafline is doing, to paste into the form. No names, chat or file paths.">
    <Button onclick={copyReport}><ClipboardCopy size={13} />Copy</Button>
  </SettingRow>
  <SettingRow title="Suggest an idea" help="Something you'd like Leafline to do.">
    <Button onclick={() => backend.openLink(IDEA_URL)}>Open the form<ExternalLink size={11} /></Button>
  </SettingRow>
  {#if can.liveReading && import.meta.env.DEV}
    <SettingRow title="Capture test" help="For developers, in dev builds only: the website's screen-reading check.">
      <Button onclick={() => import("$lib/capture/program").then((p) => p.openCaptureTest())}>Open</Button>
    </SettingRow>
  {/if}
</SettingGroup>
{#if copiedReport}<p class="s-note s-after" role="status">{copiedReport}</p>{/if}

<SettingGroup title="What Leafline does" bare>
  <div class="policy">
    <ShieldCheck size={16} />
    <p>
      {#if isWeb}
        <strong>Reads only a window you share.</strong> Otherwise you type what it needs. Nothing read and none of your records are ever sent
        anywhere. Leafline is unofficial and Nexon hasn't approved it; use it at your own risk.
      {:else}
        <strong>Read-only.</strong> Leafline reads the game window while live reading is on, and nothing else of the game. Nexon hasn't said
        whether read-only overlays are allowed; use Leafline at your own risk.
      {/if}
    </p>
  </div>
  <div class="lists">
    <div>
      <h4>It does</h4>
      <ul>
        {#each isWeb ? webDoes : does as item}<li><span class="mark good"><Check size={12} /></span>{item}</li>{/each}
      </ul>
    </div>
    <div>
      <h4>It never does</h4>
      <ul>
        {#each isWeb ? webDoesNot : doesNot as item}<li><span class="mark bad"><X size={12} /></span>{item}</li>{/each}
      </ul>
    </div>
  </div>
</SettingGroup>

<SettingGroup title="Credits and licences">
  {#each credits as credit (credit.who)}
    <div class="credit">
      <span class="what">{credit.what}</span>
      <button class="s-link" onclick={() => backend.openLink(credit.url)}>{credit.who}<ExternalLink size={11} /></button>
      <span class="licence">{credit.licence}</span>
    </div>
  {/each}
</SettingGroup>
<p class="s-note s-after">
  Monster drop rates are what players logged, not the game's own tables. Game numbers can differ in Classic; trust the game's own tooltips
  when they disagree. MapleStory is a trademark of Nexon.
</p>

<style>
  .intro {
    margin: 0;
    color: var(--muted);
  }

  .policy {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid color-mix(in srgb, var(--good) 30%, transparent);
    border-radius: var(--radius-lg);
    background: var(--good-soft);
    color: var(--muted);
  }

  .policy :global(svg) {
    flex: none;
    margin-top: var(--space-0-5);
    color: var(--good);
  }

  .policy p {
    margin: 0;
  }

  .policy strong {
    color: var(--good);
  }

  .lists {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: var(--space-4);
    margin-top: var(--space-3);
  }

  h4 {
    margin: 0 0 var(--space-2);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
  }

  ul {
    display: grid;
    align-content: start;
    gap: var(--space-1-5);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    gap: var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .mark {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: var(--radius-sm);
  }

  .mark.good {
    color: var(--good);
    background: var(--good-soft);
  }

  .mark.bad {
    color: var(--bad);
    background: color-mix(in srgb, var(--bad) 13%, transparent);
  }

  .credit {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-0-5) var(--space-3);
    padding: var(--space-2) var(--space-4);
    font-size: var(--text-md);
  }

  .what {
    flex: 1 1 220px;
    color: var(--muted);
  }

  .licence {
    margin-left: auto;
    color: var(--faint);
  }
</style>
