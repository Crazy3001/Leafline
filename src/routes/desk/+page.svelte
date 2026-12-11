<script lang="ts">
  import { websiteDesk } from "$lib/website/desk.svelte";
  // The desk view: Leafline laid out for a wide window, often on a second screen but just as well
  // beside a windowed game. A sidebar picks one view at a time: the overlay's five tabs, each
  // laid out for the width, Look up, the build planner, a tool, or the player's own columns.
  // It reads what the overlay reads and follows the overlay's "Go here" trip. A link opens its
  // view here, with a Back button that retraces the links followed.
  import { tip } from "$lib/tip.svelte";
  import { ArrowLeft, CircleUserRound, CloudCheck, PictureInPicture2, Pin, PinOff } from "@lucide/svelte";
  import { onMount, tick, untrack } from "svelte";

  import { backend } from "$lib/api";
  import Compass from "$lib/components/desk/Compass.svelte";
  import DeskBoard from "$lib/components/desk/DeskBoard.svelte";
  import type { BoardLinks } from "$lib/components/desk/cards";
  import { showCard } from "$lib/board.svelte";
  import DeskReading from "$lib/components/desk/DeskReading.svelte";
  import SightChip from "$lib/components/desk/SightChip.svelte";
  import DeskPickups from "$lib/components/desk/DeskPickups.svelte";
  import DeskToday from "$lib/components/desk/DeskToday.svelte";
  import SessionTurnNotice from "$lib/components/desk/SessionTurnNotice.svelte";
  import DeskBar from "$lib/components/desk/DeskBar.svelte";
  import AccountDialog from "$lib/components/desk/AccountDialog.svelte";
  import { account, accountLine } from "$lib/accountBackup.svelte";
  import { community } from "$lib/communityShare.svelte";
  import DeskSidebar from "$lib/components/desk/DeskSidebar.svelte";
  import DeskTools from "$lib/components/desk/DeskTools.svelte";
  import DeskMap from "$lib/components/desk/DeskMap.svelte";
  import DeskSearch from "$lib/components/desk/DeskSearch.svelte";
  import { followDeskTrail } from "$lib/deskTrail.svelte";
  import { openResult, showKind, showSearch } from "$lib/lookupNav.svelte";
  import type { FoundKind } from "$lib/search";
  import ShareBanner from "$lib/components/desk/ShareBanner.svelte";
  import GetStarted from "$lib/components/desk/GetStarted.svelte";
  import { runFor, started, watchNewCharacters } from "$lib/getStarted.svelte";
  import ReadToast from "$lib/ui/ReadToast.svelte";
  import DeskQuests from "$lib/components/desk/DeskQuests.svelte";
  import NextUp from "$lib/components/desk/NextUp.svelte";
  import DropLogView from "$lib/components/DropLogView.svelte";
  import BagCheck from "$lib/components/item/BagCheck.svelte";
  import InventoryPanel from "$lib/components/item/InventoryPanel.svelte";
  import LastReadItem from "$lib/components/item/LastReadItem.svelte";
  import CraftingPanel from "$lib/components/item/CraftingPanel.svelte";
  import TrackedItems from "$lib/components/item/TrackedItems.svelte";
  import PanelView from "$lib/components/PanelView.svelte";
  import TimersCard from "$lib/components/TimersCard.svelte";
  import FightPage from "$lib/components/tools/FightPage.svelte";
  import LevellingPage from "$lib/components/tools/LevellingPage.svelte";
  import ScrollsPage from "$lib/components/tools/ScrollsPage.svelte";
  import { timers } from "$lib/timers.svelte";
  import TrainingLog from "$lib/components/TrainingLog.svelte";
  import TrainPanel from "$lib/components/TrainPanel.svelte";
  import TrainTabs from "$lib/components/desk/TrainTabs.svelte";
  import BuildPlanner from "$lib/components/planner/BuildPlanner.svelte";
  import PotionPage from "$lib/shell/PotionPage.svelte";
  import RoutePage from "$lib/shell/RoutePage.svelte";
  import SearchSheet from "$lib/shell/SearchSheet.svelte";
  import SharePage from "$lib/shell/SharePage.svelte";
  import { TOOLS, toolPageTitle, type ToolInfo } from "$lib/shell/tabs";
  import {
    DESK_TOOL_PAGES,
    loadFolded,
    loadTrain,
    loadView,
    loadZoom,
    saveFolded,
    saveTrain,
    saveView,
    saveZoom,
    viewOfPanel,
    type DeskTrain,
    type DeskView,
  } from "$lib/desk";
  import { characters } from "$lib/characters.svelte";
  import type { CardId } from "$lib/board";
  import { blankQuery, gearView, itemView, lookup, showItemRead, watchItems } from "$lib/items.svelte";
  import { monsterView, watchMonsters } from "$lib/monsters.svelte";
  import { mapView, npcView, showHereMap, showMapsIn } from "$lib/places.svelte";
  import { deskWindow, logRequest, plannerRequest, tabRequest } from "$lib/nav.svelte";
  import { incomingBuild } from "$lib/buildShare.svelte";
  import { placeLinks, watchPlaces } from "$lib/places.svelte";
  import { questLog, watchQuestHelper, watchQuestLog } from "$lib/questlog.svelte";
  import { questView, watchQuests } from "$lib/quests.svelte";
  import { bag, watchBag } from "$lib/bag.svelte";
  import { live, watchLive } from "$lib/readings.svelte";
  import { watchCommunityShare } from "$lib/communityShare.svelte";
  import { watchSettings } from "$lib/settings.svelte";
  import { watchTyping } from "$lib/typing";
  import { followTrip, startWayfinder, trip } from "$lib/wayfinder.svelte";
  import { nav } from "$lib/destination.svelte";
  import { profile } from "$lib/profile.svelte";
  import type { ItemTooltip, Panel, PinStatus } from "$lib/types";
  import { can, isWeb } from "$lib/platform";
  import { shownCharacter, watchProfile } from "$lib/profile.svelte";
  import TitledCard from "$lib/ui/TitledCard.svelte";
  import { Sparkles } from "@lucide/svelte";

  const webDesk = $derived(websiteDesk());

  // Links to the training log and the planner open here, not in windows of their own.
  deskWindow.active = true;

  let zoom = $state(loadZoom());
  let view = $state<DeskView>(loadView(isWeb));
  // The website's account: sign in, and the encrypted copy of the records (see AccountDialog).
  let accountOpen = $state(false);
  const signedIn = $derived(!!community.token);
  const accountNeedsYou = $derived(signedIn && (account.phase === "off" || account.phase === "locked" || account.phase === "behind"));
  /** Which page of Train shows. */
  let trainPage = $state<DeskTrain>(loadTrain());
  function pickTrain(page: DeskTrain) {
    trainPage = page;
    saveTrain(page);
  }
  /** The training log, asked for by a link or a window. */
  function openLog() {
    pickTrain("log");
    go("train");
  }
  let folded = $state(loadFolded());
  let width = $state(0);
  let smallExpanded = $state(false);
  const small = $derived(webDesk && width > 0 && width < 760);
  const rail = $derived(small ? !smallExpanded : folded);
  function toggleRail() {
    if (small) smallExpanded = !smallExpanded;
    else {
      folded = !folded;
      saveFolded(folded);
    }
  }
  /** The views links took you from, oldest first, for the Back button. */
  let history = $state<DeskView[]>([]);
  const from = $derived(history.at(-1) ?? null);
  let onTop = $state(false);
  let pins = $state<PinStatus>({ pinned: [], hidden: false });
  /** Counts up to put the cursor in Look up's box. */
  let searchFocus = $state(0);
  if (isWeb)
    followDeskTrail(
      () => view,
      (to) => {
        history = [];
        view = to;
        saveView(to);
      },
    );
  let deskTooltips = $state<ItemTooltip[]>([]);
  watchProfile();
  watchQuestLog();
  /** The website with nothing read and nothing remembered: Now says so once, not in six empty cards. */
  const idle = $derived(isWeb && !live.analysis && !live.session && !deskTooltips.length && !shownCharacter().lastMap && !questLog.log?.quests.length && !timers.list.length);

  $effect(() => {
    if (isWeb && live.analysis?.tooltips.length) deskTooltips = live.analysis.tooltips;
  });

  /** The website's first-time checklist, on Now until it is put away. */
  const guiding = $derived(isWeb && (!started.dismissed || runFor(characters.active) != null));
  if (isWeb) watchNewCharacters();

  const NAMES: Record<string, string> = {
    now: "Now",
    quests: "Quests",
    map: "Map",
    train: "Train",
    me: "Me",
    inventory: "Inventory",
    lookup: "Look up",
    tools: "Tools",
    planner: "Build planner",
    layout: "My layout",
  };
  const viewName = (v: DeskView) => NAMES[v] ?? toolPageTitle(v as never);

  // Clicks leave the game focused; typing in a box takes focus while it lasts.
  onMount(() => watchTyping());

  onMount(() => {
    watchLive();
    watchSettings();
    watchItems();
    watchMonsters();
    watchPlaces();
    watchQuests();
    watchQuestHelper();
    // In the program the overlay window follows the trip and this one shows it; the website has
    // no overlay beside the desk, so the desk follows it itself.
    if (isWeb) startWayfinder();
    else followTrip();
    // The program's main window sends shared sessions; the website has only this page.
    if (isWeb) watchCommunityShare();
    backend.deskStatus().then((s) => (onTop = s.onTop));
    backend.pinStatus().then((s) => (pins = s));
    const unpins = backend.onPins((s) => (pins = s));
    // Opened from a link to the training log or the build planner: show that view.
    backend.deskTakeTab().then((name) => name && openTab(name));
    const stop = backend.onDeskTab(openTab);
    return () => {
      void stop.then((unlisten) => unlisten());
      void unpins.then((unlisten) => unlisten());
    };
  });

  $effect(() => {
    void backend.setPageZoom(zoom);
  });

  /** Shows a view picked in the sidebar. */
  function pick(next: DeskView) {
    smallExpanded = false;
    history = [];
    view = next;
    saveView(next);
  }

  /** Shows a view a link asked for, remembering where you were. */
  function go(next: DeskView) {
    // The website has no Map view: links to it open the player's map in Look up.
    if (isWeb && next === "map") return openHereMap();
    untrack(() => {
      if (next === view) return;
      history = [...history.slice(-9), view];
      view = next;
      saveView(next);
    });
  }

  function back() {
    if (!from) return;
    const to = from;
    history = history.slice(0, -1);
    view = to;
    saveView(to);
  }

  async function toggleOnTop() {
    onTop = (await backend.setDeskOnTop(!onTop)).onTop;
  }

  const poppedOut = $derived(pins.pinned.includes("now"));

  async function togglePopOut() {
    pins = poppedOut ? await backend.unpinPanel("now") : await backend.pinPanel("now");
  }

  async function openSearch() {
    if (view !== "lookup") go("lookup");
    await tick();
    searchFocus += 1;
    document.querySelector<HTMLInputElement>(".lookup-view input")?.focus();
  }

  let deskSearch = $state<DeskSearch>();
  /** A match picked in the top row's search: its page in Look up, a quest on Quests, or a tool. */
  function openFound(kind: FoundKind, id: number, words: string) {
    if (kind === "quests") {
      questView.id = id;
      go("quests");
    } else if (kind === "tools") openTool(TOOLS[id]);
    else {
      openResult(kind, id, words);
      go("lookup");
    }
  }

  /** On Quests the top row's search filters the page's list: one search box, not two. */
  const questFilter = $derived({
    text: questView.search.text,
    placeholder: "Search quests, people, monsters…",
    label: "Search quests",
    onchange: (text: string) => {
      questView.search = { ...questView.search, text, offset: 0 };
    },
  });

  async function searchWords(words: string) {
    showSearch(words);
    await openSearch();
  }

  /** A tool picked in Look up's results. */
  function openTool(tool: ToolInfo) {
    const action = tool.action;
    if ("page" in action) {
      if (isWeb && action.page === "sell") go("inventory");
      else if ((DESK_TOOL_PAGES as string[]).includes(action.page)) go(action.page);
    } else if ("tab" in action) go(action.tab);
    else if ("window" in action) {
      if (action.window === "build") go("planner");
      else openLog();
    }
    else if (action.search === "gear") {
      itemView.id = null;
      itemView.query = { ...blankQuery(), kind: "equip" };
      gearView.forMe = true;
      lookup.mode = "items";
      land();
    }
  }

  /** A view the backend asked for when it opened or brought forward this window. */
  function openTab(name: string) {
    if (name === "log") openLog();
    else if (name === "planner") go("planner");
  }

  /**
   * On My layout, a link whose card is on the board shows it there instead of leaving. False
   * anywhere else, or when the board has none of these.
   */
  function stays(...cards: CardId[]): boolean {
    return untrack(() => view === "layout" && showCard(...cards));
  }

  /** A page opened in Look up from a link, an item check or a bag check. */
  function land() {
    showKind();
    if (!stays("lookup")) go("lookup");
  }

  /** The maps in Look up, to find one when none is being read. */
  function findMap() {
    lookup.mode = "maps";
    mapView.id = null;
    mapView.follow = false;
    land();
  }

  function openQuests() {
    if (!stays("questlist")) go("quests");
  }

  function openMe() {
    if (!stays("character", "build")) go("me");
  }

  function openSession() {
    if (stays("session", "pickups")) return;
    pickTrain("session");
    go("train");
  }

  function openWhere() {
    if (stays("where")) return;
    pickTrain("where");
    go("train");
  }

  function findItem() {
    lookup.mode = "items";
    itemView.id = null;
    land();
  }

  const boardLinks: BoardLinks = {
    me: openMe,
    quests: openQuests,
    map: (id) => (isWeb || view === "layout" ? openHereMap(id) : go("map")),
    maps: openMapsIn,
    findMap,
    session: openSession,
    where: openWhere,
    log: () => {
      if (!stays("log")) openLog();
    },
    item: openLastItem,
    findItem,
  };

  /** The cards that show what each of the overlay's panels does. */
  const PANEL_CARDS: Record<Panel, CardId[]> = {
    now: ["next"],
    character: ["character", "build"],
    map: ["map"],
    train: ["where", "session"],
    quests: ["questlist"],
    item: ["lookup"],
  };

  /** The player's map in Look up; `shown` is the one clicked, for when none is being read. */
  function openHereMap(shown?: number) {
    untrack(() => {
      showHereMap(shown ?? trip.here?.id ?? null);
        land();
    });
  }

  /** Look up's list of the maps on a street or in a region. */
  function openMapsIn(name: string) {
    showMapsIn(name);
    land();
  }

  function openLastItem() {
    showItemRead();
    land();
  }

  // A link to an item, monster, map, NPC or quest, from this window or another, shows here.
  $effect(() => {
    if (itemView.seen || monsterView.seen || placeLinks.seen) untrack(land);
  });

  $effect(() => {
    if (questView.seen) untrack(openQuests);
  });

  // A panel's link to another one, such as the Character panel's line to Train.
  $effect(() => {
    const panel = tabRequest.panel;
    if (tabRequest.seq && panel) untrack(() => stays(...PANEL_CARDS[panel]) || go(viewOfPanel(panel)));
  });

  $effect(() => {
    if (logRequest.seq) untrack(boardLinks.log);
  });

  $effect(() => {
    if (plannerRequest.seq) untrack(() => stays("planner") || go("planner"));
  });

  // A build share link opened on the website: the planner shows its import screen.
  $effect(() => {
    if (incomingBuild.code != null) untrack(() => stays("planner") || go("planner"));
  });

  // Reading the character's windows by hotkey shows its result under Me.
  $effect(() => {
    const read = live.characterRead;
    if (read && !read.problem && !read.automatic) untrack(openMe);
  });

  $effect(() => {
    if (!isWeb && live.itemRead?.found) untrack(land);
  });

  // The web Desk keeps inventory scans in its Inventory tab.
  watchBag(isWeb);
  let bagSeen = bag.seq;
  $effect(() => {
    if (!isWeb && bag.seq !== bagSeen) {
      bagSeen = bag.seq;
      untrack(land);
    }
  });

  /** The tabs by number, in the sidebar's order. */
  const NUMBERED: DeskView[] = isWeb ? ["now", "train", "quests", "me", "inventory"] : ["now", "train", "quests", "map", "me"];

  /**
   * "/" puts the cursor in the search box, and number keys open the sidebar tabs, unless
   * you're typing somewhere. Keys in this window only; the game's never see them.
   */
  function keys(event: KeyboardEvent) {
    const typing = (event.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]");
    if (typing || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === "/") {
      event.preventDefault();
      if (view === "lookup" || !deskSearch) void openSearch();
      else deskSearch.focus();
    } else if (/^[1-5]$/.test(event.key)) {
      event.preventDefault();
      pick(NUMBERED[Number(event.key) - 1]);
    }
  }

  const level = $derived(live.analysis?.hud?.level ?? live.session?.level ?? null);
  /** Train's pages go by the level last seen when none is read now, as the player bar does. */
  const trainLevel = $derived(level ?? shownCharacter().level.value);
  /** Views that are one page wide and read better not stretched across a big screen. */
  const narrowViews: DeskView[] = ["lookup", "tools", "crafting", "drops", "timers", "sell", "tracked", "potions", "route", "share", "scrolls", "fight", "levelling"];
</script>

<svelte:head><title>{isWeb ? "Leafline" : "Leafline — Desk view"}</title></svelte:head>
<svelte:window bind:innerWidth={width} onkeydown={keys} />

{#snippet backButton()}
  {#if from}
    <button class="pill back" onclick={back}><ArrowLeft size={14} />Back to {viewName(from)}</button>
  {/if}
{/snippet}

{#if accountOpen}<AccountDialog onclose={() => (accountOpen = false)} />{/if}

<div class="desk" class:small class:expanded={small && smallExpanded}>
  <DeskSidebar
    {view}
    onview={pick}
    folded={rail}
    onfold={toggleRail}
    {zoom}
    onzoom={(z) => {
      zoom = z;
      saveZoom(z);
    }}
  />

  <div class="main" class:scrolls={view === "layout"}>
    {#if !webDesk}<DeskBar /><ShareBanner />{/if}
    <!-- On the website the row is three columns, so the search stays in the middle. -->
    <div class="top">
      {#if webDesk}
        <div class="lead">
          <h1>{viewName(view)}</h1>
          <DeskReading />
          <SightChip />
        </div>
      {:else}
        {@render backButton()}
      {/if}
      {#if view !== "lookup"}
        <DeskSearch bind:this={deskSearch} onopen={openFound} onwords={searchWords} filter={view === "quests" ? questFilter : null} />
      {/if}
      {#if !webDesk}
        <span class="spacer"></span>
        <div class="compass-slot"><Compass bar onpick={() => go("map")} /></div>
        <span class="spacer"></span>
      {/if}
      <div class="trail">
        {#if isWeb}<button
          class="pill"
          class:due={accountNeedsYou}
          aria-label={accountLine()}
          use:tip={signedIn ? `${accountLine()}. Your account keeps an encrypted copy of your records.` : "Sign in to keep a copy of your records on your account"}
          onclick={() => (accountOpen = true)}
          >{#if signedIn}<CloudCheck size={14} />{:else}<CircleUserRound size={14} />{/if}{signedIn ? "Account" : "Sign in"}</button
        >{/if}
        {#if can.popOut}<button
          class="pill"
          aria-pressed={poppedOut}
          use:tip={poppedOut ? "Close the small Now window" : "A small window of Now's numbers, kept over the game"}
          onclick={togglePopOut}><PictureInPicture2 size={14} />{poppedOut ? "Popped out" : "Pop out"}</button
        >{/if}
        {#if can.onTop}<button
          class="pill icon"
          aria-pressed={onTop}
          aria-label={onTop ? "Stop keeping this window on top" : "Keep this window on top"}
          use:tip={onTop ? "Stop keeping on top" : "Keep this window on top"}
          onclick={toggleOnTop}>{#if onTop}<PinOff size={14} />{:else}<Pin size={14} />{/if}</button
        >{/if}
      </div>
    </div>
    {#if webDesk}
      <DeskBar />
      <!-- The way back sits under the strip, where the page it leads away from begins. -->
      {#if from}<div class="back-row">{@render backButton()}</div>{/if}
      <ShareBanner slim={view === "lookup" || view === "tools" || view === "layout"} invite={!(guiding && view === "now")} />
      <SessionTurnNotice />
      <!-- The strip and the map card already name the map, so the GPS shows only on a trip. -->
      {#if nav.destination || trip.arrived}<div class="compass-slot"><Compass bar onpick={() => go("map")} /></div>{/if}
    {/if}
    <div class="view" class:inset={view === "lookup" || view === "crafting"} class:narrow={narrowViews.includes(view)} class:full={view === "planner"} aria-label={viewName(view)}>
      {#key view}
        {#if view === "now"}
          {#if guiding}<div class="now-start"><GetStarted onplanner={() => go("planner")} /></div>{/if}
          {#if idle}
            {#if !guiding}<div class="now-idle">
              <TitledCard title="Your desk fills in as you play" icon={Sparkles}>
                <p class="idle">
                  Once Leafline is reading, the map you're on, quests ready to hand in, what to do next, this session's rates,
                  pickups and the last item you pointed at show here. Until then, search above, or open {isWeb ? "Look up or Quests" : "Look up, Map or Quests"}.
                </p>
              </TitledCard>
            </div>{/if}
          {:else}
          <!-- What to do on the left; where you are, and what you last picked up or pointed at, on
               the right. -->
          <div class="now">
            <div class="now-left">
              {#if timers.list.length}<div class="now-timers"><TimersCard /></div>{/if}
              <div class="now-next"><NextUp onme={() => go("me")} onquests={() => go("quests")} /></div>
              <div class="now-quests"><DeskQuests ongo={() => go("quests")} /></div>
              {#if !webDesk || (live.session?.activeSeconds ?? 0) > 0}<div class="now-session"><TrainPanel {level} map={live.analysis?.map ?? null} session={live.session} only="chart" /></div>{/if}
            </div>
            <div class="now-right">
              <div class="now-map"><DeskMap ongo={(id) => (isWeb ? openHereMap(id) : go("map"))} onmaps={openMapsIn} /></div>
              <!-- On the website, a card with nothing to show yet stays off the page. -->
              {#if isWeb && (!webDesk || deskTooltips[0])}<div class="now-item"><LastReadItem item={deskTooltips[0] ?? null} onlookup={openLastItem} /></div>{/if}
              {#if !webDesk || (profile.live && live.session?.loot?.watched)}<div class="now-pickups"><DeskPickups ongo={() => { pickTrain("session"); go("train"); }} /></div>{/if}
              {#if webDesk}<div class="now-today"><DeskToday ongo={() => { pickTrain("log"); go("train"); }} /></div>{/if}
            </div>
          </div>
          {/if}
        {:else if view === "quests"}
          <div class="stack"><PanelView panel="quests" analysis={live.analysis} session={live.session} roomy topSearch /></div>
        {:else if view === "map"}
          <div class="flow two map-flow"><PanelView panel="map" analysis={live.analysis} session={live.session} roomy /></div>
        {:else if view === "me"}
          <div class="stack"><PanelView panel="character" analysis={live.analysis} session={live.session} roomy shelled wide inventoryInDesk={isWeb} /></div>
        {:else if isWeb && view === "inventory"}
          <InventoryPanel />
        {:else if view === "train"}
          <div class="train-pages"><TrainTabs value={trainPage} onchange={pickTrain} /></div>
          {#if trainPage === "log"}
            <TrainingLog embedded />
          {:else if trainPage === "where"}
            <div class="stack"><TrainPanel level={trainLevel} map={live.analysis?.map ?? null} session={live.session} only="where" /></div>
          {:else}
            <div class="stack"><TrainPanel level={trainLevel} map={live.analysis?.map ?? null} session={live.session} only="session" onwhere={() => pickTrain("where")} /></div>
          {/if}
        {:else if view === "tools"}
          <DeskTools ontool={openTool} />
        {:else if view === "lookup"}
          <div class="lookup-view">
            {#key searchFocus}<SearchSheet focus={searchFocus > 0} deskTooltips={isWeb ? deskTooltips : undefined} ontool={openTool} />{/key}
          </div>
        {:else if view === "planner"}
          <div class="pane full-pane"><BuildPlanner embedded /></div>
        {:else if view === "layout"}
          <DeskBoard links={boardLinks} item={deskTooltips[0] ?? live.analysis?.tooltips[0] ?? null} />
        {:else if view === "crafting"}
          <CraftingPanel />
        {:else if view === "drops"}
          <DropLogView character={characters.viewing ?? ""} />
        {:else if view === "timers"}
          <TimersCard explain />
        {:else if view === "sell"}
          <BagCheck />
        {:else if view === "tracked"}
          <TrackedItems
            map={live.analysis?.map ?? null}
            explain
            onfind={() => {
              lookup.mode = "items";
              itemView.id = null;
              land();
            }}
          />
        {:else if view === "potions"}
          <PotionPage />
        {:else if view === "route"}
          <RoutePage />
        {:else if view === "share"}
          <SharePage />
        {:else if view === "scrolls"}
          <ScrollsPage />
        {:else if view === "fight"}
          <FightPage />
        {:else if view === "levelling"}
          <LevellingPage />
        {/if}
      {/key}
    </div>
  </div>
</div>
{#if isWeb}<ReadToast />{/if}

<style>
  :global(html),
  :global(body) {
    background: var(--bg);
    overflow: hidden;
  }

  .desk {
    display: flex;
    height: calc(100vh / var(--page-zoom, 1) - var(--notice-h, 0px));
    background: var(--bg);
  }

  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    container: desk-main / inline-size;
  }

  .top {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
  }

  .spacer {
    flex: 1;
  }

  .trail {
    display: contents;
  }

  :global(:where(html[data-theme^="website-"])) .top {
    display: grid;
    grid-template-columns: minmax(max-content, 1fr) minmax(0, 560px) minmax(max-content, 1fr);
    gap: var(--space-3);
    min-height: 62px;
  }

  .lead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  :global(:where(html[data-theme^="website-"])) .top :global(.wrap) {
    grid-column: 2;
    grid-row: 1;
    min-width: 0;
  }

  :global(:where(html[data-theme^="website-"])) .trail {
    display: flex;
    grid-column: 3;
    grid-row: 1;
    justify-self: end;
    gap: var(--space-2);
  }

  :global(:where(html[data-theme^="website-"])) .top h1 {
    font: 700 var(--text-xl)/1 var(--font-display);
    margin: 0 8px 0 0;
    letter-spacing: -.04em;
  }

  :global(:where(html:not([data-theme^="website-"]))) .compass-slot {
    flex: 0 1 420px;
    min-width: 220px;
    display: flex;
    justify-content: center;
  }

  :global(:where(html[data-theme^="website-"])) .compass-slot {
    display: flex;
    justify-content: center;
    margin: var(--space-4) var(--space-4) 0;
  }

  :global(:where(html[data-theme^="website-"])) .main > :global(.banner) {
    margin-top: var(--space-4);
  }

  @container desk-main (max-width: 760px) {
    :global(:where(html:not([data-theme^="website-"]))) .top {
      flex-wrap: wrap;
    }

    :global(:where(html:not([data-theme^="website-"]))) .compass-slot {
      order: 1;
      flex: 1 1 100%;
      min-width: 0;
    }
  }

  :global(:where(html[data-theme^="website-"])) .small .main {
    overflow-y: auto;
    display: block;
  }

  :global(:where(html[data-theme^="website-"])) .small .view {
    overflow: visible;
  }

  :global(:where(html[data-theme^="website-"])) .small.expanded > :global(aside) {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 40;
    box-shadow: var(--shadow-lg);
  }

  :global(:where(html[data-theme^="website-"])) .small.expanded .main {
    margin-left: 60px;
  }

  /* No room for three columns: the search takes a row of its own. */
  @container desk-main (max-width: 860px) {
    :global(:where(html[data-theme^="website-"])) .top {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: var(--space-2);
    }

    :global(:where(html[data-theme^="website-"])) .top :global(.wrap) {
      grid-column: 1 / -1;
      grid-row: 2;
    }

    :global(:where(html[data-theme^="website-"])) .trail {
      grid-column: 2;
    }
  }

  .pill {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-1-5);
    height: var(--control-h);
    padding: 0 var(--space-3);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-pill);
    background: var(--surface);
    color: var(--text);
    font-size: var(--text-md);
    white-space: nowrap;
    cursor: pointer;
  }

  .pill.icon {
    width: var(--control-h);
    justify-content: center;
    padding: 0;
  }

  .pill.due {
    border-color: var(--accent);
  }

  .pill:hover {
    background: var(--surface-2);
  }

  .pill[aria-pressed="true"] {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--accent-ink);
  }

  .pill.back {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent-text);
    font-weight: var(--weight-strong);
  }

  /* In line with the strip's edge, with the same room above it as the cards have between them. */
  .back-row {
    display: flex;
    margin: var(--space-4) var(--space-4) 0;
  }

  /* These pages start with room of their own: right under the way back, less is added. */
  :global(:where(html[data-theme^="website-"])) .back-row + .view.inset {
    padding-top: var(--space-1);
  }

  .pill:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .view {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: 0 var(--space-4) var(--space-4);
    overflow-y: auto;
  }

  .view.narrow > :global(*) {
    width: 100%;
    max-width: 1080px;
  }

  .view.full {
    overflow: hidden;
  }

  /* The same gap under the strip, or under the GPS, as between the cards. */
  :global(:where(html[data-theme^="website-"])) .view {
    padding-top: var(--space-4);
  }

  /* Cards scrolled up fade out in that gap instead of being cut flat under the GPS or the strip. */
  :global(:where(html[data-theme^="website-"])) .desk:not(.small) .view::before {
    content: "";
    position: sticky;
    top: 0;
    z-index: 5;
    flex: none;
    height: var(--space-4);
    margin: calc(-1 * var(--space-4)) 0 calc(-1 * (var(--space-4) + var(--space-3)));
    background: linear-gradient(var(--bg), transparent);
    pointer-events: none;
  }

  .pane {
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--surface) 45%, var(--bg));
    box-shadow: var(--card-shadow);
  }

  .full-pane {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .flow {
    columns: 3 400px;
    column-gap: var(--space-3);
  }

  .flow.two {
    columns: 2 460px;
  }

  .flow :global(.block),
  .flow :global(.card) {
    break-inside: avoid;
  }

  .flow :global(.block) {
    margin: 0 0 var(--space-3);
  }

  .stack :global(.card) {
    margin-left: 0;
    margin-right: 0;
  }

  .now {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
    gap: var(--space-4);
    align-items: start;
  }

  .idle { margin: 0; color: var(--muted); line-height: 1.5; }
  .now-idle, .now-start { max-width: 44rem; }
  /* The checklist keeps its own height in the column. */
  .now-start { flex: none; width: 100%; }

  .now-left, .now-right {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
  }

  .now :global(.card) { margin: 0; }

  :global(:where(html[data-theme^="website-"])) .now-session :global(.strip) {
    flex-wrap: wrap;
    gap: 6px;
    padding: 8px var(--space-4);
    margin: -12px -16px 2px;
    border-bottom: 1px solid var(--border);
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    background: linear-gradient(to right, var(--surface-2), var(--surface));
  }

  :global(:where(html[data-theme^="website-"])) .now-session :global(.grid) {
    stroke: var(--border);
    stroke-dasharray: 4 4;
  }

  :global(:where(html[data-theme^="website-"])) .now-session :global(.band) {
    fill: var(--hover);
  }

  :global(:where(html[data-theme^="website-"])) .now-session :global(.chart svg) {
    overflow: hidden;
  }

  @container desk-main (max-width: 360px) {
    :global(:where(html[data-theme^="website-"])) .now-right {
      grid-template-columns: minmax(0, 1fr);
    }

    :global(:where(html[data-theme^="website-"])) .now :global(.t) {
      flex-wrap: wrap;
    }
  }

  @container desk-main (max-width: 800px) {
    :global(:where(html[data-theme^="website-"])) .now {
      grid-template-columns: minmax(0, 1fr);
    }
    .now-left, .now-right { display: contents; }
    .now-timers { order: 0; }
    .now-next { order: 1; }
    .now-quests { order: 2; }
    .now-map { order: 3; }
    .now-session { order: 4; }
    .now-item { order: 5; }
    .now-pickups { order: 6; }
    .now-today { order: 7; }
  }

  @media (max-height: 640px) {
    :global(:where(html[data-theme^="website-"])) .main {
      overflow-y: auto;
    }

    :global(:where(html[data-theme^="website-"])) .main > * {
      flex-shrink: 0;
    }

    :global(:where(html[data-theme^="website-"])) .view:not(.full) {
      overflow: visible;
      flex: none;
    }
  }

  /* My layout scrolls as one page, the top rows with it, so the cards get the whole height. */
  .main.scrolls {
    overflow-y: auto;
  }

  .main.scrolls > :global(*) {
    flex-shrink: 0;
  }

  .main.scrolls > .view {
    flex: 1 0 auto;
    overflow: visible;
  }

  .train-pages {
    display: flex;
    margin-bottom: var(--space-1);
  }
</style>
