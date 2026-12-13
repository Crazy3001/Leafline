<script lang="ts">
  // Settings, one page at a time. The page shown follows the address's #, so links to a page
  // (and the older section names) land on it.
  import { onMount, tick } from "svelte";

  import { goto } from "$app/navigation";

  import { backend } from "$lib/api";
  import { base } from "$lib/base";
  import Logo from "$lib/components/Logo.svelte";
  import AboutPage from "$lib/components/settings/AboutPage.svelte";
  import AppearancePage from "$lib/components/settings/AppearancePage.svelte";
  import DataPage from "$lib/components/settings/DataPage.svelte";
  import GetStarted from "$lib/components/desk/GetStarted.svelte";
  import { saveView } from "$lib/desk";
  import HotkeysPage from "$lib/components/settings/HotkeysPage.svelte";
  import ModeratePage from "$lib/components/settings/ModeratePage.svelte";
  import PrivacyPage from "$lib/components/settings/PrivacyPage.svelte";
  import ReadingPage from "$lib/components/settings/ReadingPage.svelte";
  import RecordsPage from "$lib/components/settings/RecordsPage.svelte";
  import UpdateNotice from "$lib/components/settings/UpdateNotice.svelte";
  import "$lib/components/settings/settings.css";
  import { whoAmI } from "$lib/communityDrops";
  import { community } from "$lib/communityShare.svelte";
  import { can, isWeb } from "$lib/platform";
  import { RECORDS_NOTE } from "$lib/recordsfile";
  import { watchSettings } from "$lib/settings.svelte";
  import type { UpdateStatus } from "$lib/types";
  import { watchTyping } from "$lib/typing";

  const PAGES = [
    // The program reads the game itself; the website reads a window the player shares.
    { id: "reading", title: can.liveReading ? "Live reading" : "Reading", also: ["live", "sees"], shown: can.liveReading || can.readWindow },
    { id: "start", title: "Get started", also: [], shown: !isWeb || can.readWindow },
    { id: "look", title: "Appearance", also: ["overlay"], shown: true },
    { id: "hotkeys", title: "Hotkeys", also: [], shown: can.hotkeys },
    { id: "data", title: "Game data", also: ["routes"], shown: true },
    { id: "records", title: "Your records", also: [], shown: true },
    { id: "privacy", title: "Privacy", also: ["drops"], shown: true },
    { id: "about", title: "Help & about", also: ["feedback"], shown: true },
  ].filter((page) => page.shown);

  /** Moderation: reached only at #moderate, never listed, and only for an account the server calls admin. */
  const MODERATE = { id: "moderate", title: "Moderate drops", also: [] as string[], shown: true };
  let admin = $state(false);

  let current = $state(PAGES[0].id);
  const title = $derived([...PAGES, MODERATE].find((page) => page.id === current)?.title);

  /** The website's address, as the way back goes: the dev mock keeps its `?web` switches. */
  const home = () => (import.meta.env.DEV && !__LEAFLINE_WEB__ ? `${base}/desk${location.search}` : `${base}/`);

  function openPlanner() {
    saveView("planner");
    void goto(home());
  }

  let version = $state("");
  let update = $state<UpdateStatus>({ state: "off" });
  let main = $state<HTMLElement>();

  /** Shows the page the address names. */
  async function open() {
    const hash = location.hash.slice(1);
    if (hash === MODERATE.id && !admin && community.token) {
      admin = Boolean((await whoAmI(community.token).catch(() => null))?.admin);
    }
    const pages = admin ? [...PAGES, MODERATE] : PAGES;
    const next = pages.find((p) => p.id === hash || p.also.includes(hash))?.id ?? PAGES[0].id;
    const changed = next !== current;
    current = next;
    await tick();
    if (hash === "sees") document.getElementById("sees")?.scrollIntoView();
    else if (changed) {
      main?.scrollTo({ top: 0 });
      window.scrollTo({ top: 0 });
    }
  }

  // Clicks leave the game focused; typing in a box takes focus while it lasts.
  onMount(() => watchTyping());

  onMount(() => {
    watchSettings();
    // Back from a restore: its note is on the records page.
    if (!location.hash && sessionStorage.getItem(RECORDS_NOTE)) current = "records";
    else void open();
    window.addEventListener("hashchange", open);
    window.addEventListener("popstate", open);
    backend.version().then((v) => (version = v));
    backend.updateStatus().then((s) => (update = s));
    const stopUpdate = backend.onUpdateStatus((s) => (update = s));
    return () => {
      window.removeEventListener("hashchange", open);
      window.removeEventListener("popstate", open);
      stopUpdate.then((stop) => stop());
    };
  });
</script>

<svelte:head><title>Leafline — Settings</title></svelte:head>

<div class="page">
  <nav class="nav" aria-label="Settings pages">
    <div class="brand"><Logo size={18} /><span>Settings</span></div>
    {#if isWeb}<a class="back" href={home()}>← Back to Leafline</a>{/if}
    <div class="pages">
      {#each PAGES as page (page.id)}
        <a href="#{page.id}" class:on={current === page.id} aria-current={current === page.id ? "page" : undefined}>{page.title}</a>
      {/each}
    </div>
  </nav>

  <main bind:this={main}>
    <div class="column">
      <UpdateNotice {update} />
      <h2>{title}</h2>
      {#if current === "reading"}<ReadingPage />
      {:else if current === "start"}<GetStarted settings onplanner={openPlanner} />
      {:else if current === "look"}<AppearancePage />
      {:else if current === "hotkeys"}<HotkeysPage />
      {:else if current === "data"}<DataPage />
      {:else if current === "records"}<RecordsPage />
      {:else if current === "privacy"}<PrivacyPage />
      {:else if current === "moderate" && admin}<ModeratePage />
      {:else}<AboutPage {version} bind:update />{/if}
    </div>
  </main>
</div>

<style>
  :global(body) {
    background: var(--bg);
  }

  .page {
    display: grid;
    grid-template-columns: 170px 1fr;
    height: calc(100vh / var(--page-zoom, 1));
  }

  /* The menu in the windows' header colours, as setup's steps are. */
  .nav {
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
    padding: var(--space-4) var(--space-3);
    border-right: 1px solid var(--border);
    background: var(--header-bg);
    color: var(--header-text);
  }

  .brand {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0 var(--space-2) var(--space-3);
    font-family: var(--font-display);
    font-weight: var(--weight-strong);
  }

  .pages {
    display: flex;
    flex-direction: column;
    gap: var(--space-0-5);
  }

  .nav a {
    padding: var(--space-1-5) var(--space-3);
    border-radius: var(--radius-pill);
    color: var(--header-muted);
    text-decoration: none;
    white-space: nowrap;
  }

  .nav .back {
    margin-bottom: var(--space-2);
  }

  .nav a:hover,
  .nav a:focus-visible {
    background: var(--header-hover);
    color: var(--header-text);
    outline: none;
  }

  .nav a:focus-visible {
    box-shadow: 0 0 0 2px var(--accent);
  }

  .nav a.on {
    background: var(--accent);
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
  }

  main {
    overflow-y: auto;
    padding: var(--space-5) var(--space-6) var(--space-10);
  }

  .column {
    max-width: 720px;
    margin: 0 auto;
  }

  h2 {
    margin: 0 0 var(--space-2);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
  }

  /* A phone: the pages become one row of tabs that stays at the top. */
  @media (max-width: 600px) {
    .page {
      display: block;
      height: auto;
    }

    .nav {
      position: sticky;
      top: 0;
      z-index: 5;
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      padding: var(--space-2);
      border-right: 0;
      border-bottom: 1px solid var(--border);
    }

    .brand {
      margin: 0 var(--space-2);
    }

    .nav .back {
      margin: 0;
    }

    .pages {
      flex-direction: row;
      width: 100%;
      overflow-x: auto;
    }

    main {
      overflow: visible;
      padding: var(--space-4) var(--space-3) var(--space-8);
    }
  }
</style>
