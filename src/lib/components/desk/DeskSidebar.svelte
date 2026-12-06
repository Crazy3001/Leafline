<script lang="ts">
  import { websiteDesk } from "$lib/website/desk.svelte";
  import { tip } from "$lib/tip.svelte";
  import {
    Backpack,
    ChartLine,
    Download,
    House,
    LayoutGrid,
    ListChecks,
    Map as MapIcon,
    PanelLeftClose,
    PanelLeftOpen,
    Moon,
    Search,
    Settings,
    Shapes,
    Sun,
    Type,
    UserRound,
    CircleUserRound,
    CloudCheck,
  } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import CharacterSwitch from "./CharacterSwitch.svelte";
  import ShareButton from "./ShareButton.svelte";
  import MapleMark from "./MapleMark.svelte";
  import Logo from "$lib/components/Logo.svelte";
  import { DESK_TOOL_PAGES, ZOOMS, type DeskView } from "$lib/desk";
  import { can, isWeb } from "$lib/platform";
  import { noteRecordsSaved, recordsSavedAt } from "$lib/recordsfile";
  import { live } from "$lib/readings.svelte";
  import { account, accountLine } from "$lib/accountBackup.svelte";
  import { community } from "$lib/communityShare.svelte";
  import AccountDialog from "./AccountDialog.svelte";
  import { changeSettings } from "$lib/settings.svelte";
  import { darkLook, lightSwitch } from "$lib/ui/theme.svelte";

  const webDesk = $derived(websiteDesk());

  /** What the ban risk is, in the README's FAQ. */
  const RISK_URL = "https://github.com/Crazy3001/Leafline#is-it-allowed-can-i-get-banned";

  let {
    view,
    onview,
    folded,
    onfold,
    zoom,
    onzoom,
  }: {
    view: DeskView;
    onview: (view: DeskView) => void;
    folded: boolean;
    onfold: () => void;
    zoom: number;
    onzoom: (zoom: number) => void;
  } = $props();

  const VIEWS: { id: DeskView; title: string; icon: typeof House }[] = [
    { id: "now", title: "Now", icon: House },
    { id: "train", title: "Train", icon: ChartLine },
    { id: "quests", title: "Quests", icon: ListChecks },
    // On the website the player's map opens in Look up instead.
    ...(isWeb ? [] : [{ id: "map" as const, title: "Map", icon: MapIcon }]),
    { id: "me", title: "Me", icon: UserRound },
  ];
  const MORE: { id: DeskView; title: string; icon: typeof House }[] = [
    { id: "lookup", title: "Look up", icon: Search },
    { id: "tools", title: "Tools", icon: Shapes },
    { id: "layout", title: "My layout", icon: LayoutGrid },
  ];

  /** A tool's page or the build planner is under Tools. */
  const current = $derived<DeskView>(view === "planner" || (DESK_TOOL_PAGES as string[]).includes(view) ? "tools" : view);

  const dark = $derived(darkLook());
  const flip = $derived(lightSwitch());

  // The website keeps the records in this browser, which can clear them: saving a records file is
  // one click away, and goes quiet once one was saved in the last two weeks.
  let savedAt = $state(isWeb ? recordsSavedAt() : null);
  const saveDue = $derived(isWeb && (savedAt == null || Date.now() - savedAt > 14 * 86400_000));
  const saveTip = $derived(
    savedAt
      ? `Your records live in this browser. Last saved to a file on ${new Date(savedAt).toLocaleDateString()}.`
      : "Your records live in this browser, which can clear them. Save a copy to keep them safe.",
  );
  async function saveFile() {
    try {
      if (await backend.saveRecords()) {
        noteRecordsSaved();
        savedAt = recordsSavedAt();
      }
    } catch {
      // Settings → Data says what went wrong when tried there.
    }
  }

  let accountOpen = $state(false);
  const signedIn = $derived(!!community.token);
  const needsYou = $derived(signedIn && (account.phase === "off" || account.phase === "locked" || account.phase === "behind"));

  /** The next text size, round and round. */
  const nextZoom = $derived(ZOOMS[(ZOOMS.indexOf(zoom) + 1) % ZOOMS.length]);

</script>

{#snippet item(entry: { id: DeskView; title: string; icon: typeof House }, count?: string | null, key?: string)}
  {@const Icon = entry.icon}
  <button
    class="nav"
    class:on={current === entry.id}
    aria-current={current === entry.id ? "page" : undefined}
    aria-label={folded ? entry.title : undefined}
    use:tip={folded ? entry.title : undefined}
    onclick={() => onview(entry.id)}
  >
    <Icon size={16} />
    {#if !folded}<span class="label">{entry.title}</span>{#if count}<span class="count num">{count}</span>{/if}{#if key}<kbd class="key" aria-hidden="true">{key}</kbd>{/if}{/if}
  </button>
{/snippet}

<aside class:folded aria-label="Desk view">
  <div class="brand">
    {#if !folded}{#if webDesk}<MapleMark size={27} />{:else}<Logo size={18} />{/if}<span class="word">Leafline</span>{/if}
    {#if !webDesk}
    <button class="icon-btn sm look" aria-label={flip.label} use:tip={flip.label} onclick={() => void changeSettings({ theme: flip.to })}>
      {#if dark}<Sun size={16} />{:else}<Moon size={16} />{/if}
    </button>
    {/if}
    <button class="icon-btn sm fold" aria-label={folded ? "Show the sidebar" : "Fold the sidebar"} use:tip={folded ? "Show the sidebar" : "Fold the sidebar"} onclick={onfold}>
      {#if folded}<PanelLeftOpen size={16} />{:else}<PanelLeftClose size={16} />{/if}
    </button>
  </div>

  {#if !webDesk}
    {#if can.readWindow}<div class="share-slot"><ShareButton {folded} /></div>{/if}
    <CharacterSwitch {folded} onunfold={onfold} />
  {/if}
  <nav aria-label="Views">
    {#each VIEWS as v, i (v.id)}
      {@render item(v, v.id === "quests" ? String((live.analysis?.quest?.quests ?? []).length || "") || null : null, String(i + 1))}
    {/each}
    {#if isWeb}{@render item({ id: "inventory", title: "Inventory", icon: Backpack }, null, String(VIEWS.length + 1))}{/if}
    <span class="rule"></span>
    {#each MORE as v (v.id)}
      {@render item(v)}
    {/each}
  </nav>

  {#if webDesk && !folded}<div class="scenery" aria-hidden="true"></div>{/if}
  <div class="foot">
    {#if webDesk}<button class="nav" aria-label={flip.label} use:tip={flip.label} onclick={() => void changeSettings({ theme: flip.to })}>
      {#if dark}<Sun size={16} />{:else}<Moon size={16} />{/if}
      {#if !folded}<span class="label">{dark ? "Light theme" : "Dark theme"}</span>{/if}
    </button>{/if}
    {#if isWeb}
      <button class="nav" class:due={needsYou} aria-label={folded ? accountLine() : undefined} use:tip={signedIn ? `${accountLine()}. Your account keeps an encrypted copy of your records.` : "Sign in to keep a copy of your records on your account"} onclick={() => (accountOpen = true)}>
        {#if signedIn}<CloudCheck size={16} />{:else}<CircleUserRound size={16} />{/if}{#if !folded}<span class="label">{accountLine()}</span>{/if}
      </button>
      <button class="nav" class:due={saveDue} aria-label={folded ? "Save records file" : undefined} use:tip={saveTip} onclick={saveFile}>
        <Download size={16} />{#if !folded}<span class="label">Save records file</span>{/if}
      </button>
    {/if}
    <div class="foot-row">
      <button class="nav" aria-label={folded ? "Settings" : undefined} use:tip={folded ? "Settings" : undefined} onclick={() => backend.showSettings()}>
        <Settings size={16} />{#if !folded}<span class="label">Settings</span>{/if}
      </button>
      {#if !folded}
        <button class="icon-btn sm size" use:tip={`Text size ${Math.round(zoom * 100)}%. Click for ${Math.round(nextZoom * 100)}%`} aria-label="Text size {Math.round(zoom * 100)}%" onclick={() => onzoom(nextZoom)}>
          <Type size={14} /><span class="num">{Math.round(zoom * 100)}</span>
        </button>
      {/if}
    </div>
    <!-- The ban-risk line, kept in view on every page (see README's FAQ). -->
    {#if !folded}<p class="credits">
        Unofficial, and Nexon hasn't approved overlays. Use at your own risk.
        <button class="risk" onclick={() => backend.openLink(RISK_URL)}>Details</button>
      </p>{/if}
  </div>
</aside>

{#if accountOpen}<AccountDialog onclose={() => (accountOpen = false)} />{/if}

<style>
  aside {
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
    width: 216px;
    flex: none;
    min-height: 0;
    padding: var(--space-3) var(--space-3);
    overflow-y: auto;
    border-right: var(--line-w) solid var(--border);
    background: color-mix(in srgb, var(--surface) 35%, var(--bg));
  }

  :global(:where(html[data-theme^="website-"])) aside {
    width: 196px;
    background: var(--sidebar-bg);
  }

  aside.folded {
    width: 60px;
    align-items: center;
    padding: var(--space-3) var(--space-2);
  }

  .brand {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-0-5) var(--space-1) var(--space-2) var(--space-2);
  }

  .folded .brand {
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-0-5) 0 var(--space-2);
  }

  .word {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
  }

  :global(:where(html[data-theme^="website-"])) .word {
    font-family: Georgia, serif;
    font-size: 23px;
    letter-spacing: -.045em;
  }

  :global(:where(html:not([data-theme^="website-"]))) .look {
    margin-left: auto;
  }

  :global(:where(html:not([data-theme^="website-"]))) .share-slot {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    margin-bottom: var(--space-2);
  }

  :global(:where(html:not([data-theme^="website-"]))) .folded .look {
    margin: 0;
  }

  :global(:where(html[data-theme^="website-"])) .fold {
    margin-left: auto;
  }

  :global(:where(html[data-theme^="website-"])) .brand > :global(svg) {
    flex: none;
  }

  :global(:where(html[data-theme^="website-"])) .folded .fold {
    margin: 0;
  }

  .num {
    font-family: var(--font-display);
    font-variant-numeric: tabular-nums;
  }

  nav {
    display: flex;
    flex-direction: column;
    gap: 1px;
    width: 100%;
  }

  :global(:where(html[data-theme^="website-"])) nav {
    gap: 3px;
  }

  .rule {
    display: block;
    margin: var(--space-2) var(--space-1-5);
    border-top: 1px solid var(--border);
  }

  .nav {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    height: 34px;
    padding: 0 var(--space-3);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: var(--text-md);
    font-weight: var(--weight-body);
    text-align: left;
    cursor: pointer;
  }

  :global(:where(html[data-theme^="website-"])) .nav {
    height: 39px;
  }

  .folded .nav {
    justify-content: center;
    width: 40px;
    padding: 0;
  }

  .nav:hover {
    background: var(--hover);
    color: var(--text);
  }

  .nav.due {
    color: var(--accent-text-strong);
  }

  .nav.on {
    background: var(--accent-soft);
    color: var(--accent-text-strong);
  }

  :global(:where(html[data-theme^="website-"])) .nav.on {
    background: linear-gradient(100deg, color-mix(in srgb, var(--accent) 31%, var(--sidebar-bg)), var(--accent-soft));
    font-weight: var(--weight-strong);
  }

  .nav:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count {
    color: var(--faint);
    font-size: var(--text-xs);
  }

  .nav.on .count {
    color: inherit;
  }

  :global(:where(html[data-theme^="website-"])) .scenery {
    margin: auto -12px -2px;
    min-height: 0;
    height: clamp(0px, calc(100vh - 575px), 158px);
    background: url("../../website/cloudberry-heights.webp") 9% bottom / auto 100% no-repeat;
    mask-image: linear-gradient(transparent, black 60%, transparent);
    opacity: var(--scenery-opacity);
    pointer-events: none;
  }

  .foot {
    display: grid;
    gap: var(--space-1);
    width: 100%;
    margin-top: auto;
    padding-top: var(--space-2);
  }

  :global(:where(html[data-theme^="website-"])) .foot {
    margin-top: 0;
  }

  .key {
    margin-left: auto;
    min-width: 20px;
    padding: 0 var(--space-1);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    color: var(--faint);
    font-family: var(--font-sans);
    font-size: var(--text-2xs);
    line-height: 18px;
    text-align: center;
  }

  .count + .key {
    margin-left: var(--space-1-5);
  }

  :global(:where(html[data-theme^="website-"])) .folded .foot {
    margin-top: auto;
  }

  .foot-row {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }

  .foot-row .nav {
    flex: 1;
  }

  .size {
    width: auto;
    gap: var(--space-1);
    padding: 0 var(--space-1-5);
    color: var(--faint);
    font-size: var(--text-2xs);
  }

  :global(:where(html[data-theme^="website-"])) .size {
    display: inline-flex;
    align-items: center;
  }

  .risk {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--muted);
    font: inherit;
    text-decoration: underline;
    text-decoration-color: var(--border-strong);
    cursor: pointer;
  }

  .risk:hover {
    color: var(--text);
  }

  .credits {
    margin: var(--space-1-5) 0 0;
    padding: var(--space-2) var(--space-3) 0;
    border-top: 1px solid var(--border);
    color: var(--faint);
    font-size: var(--text-2xs);
    line-height: 15px;
  }
</style>
