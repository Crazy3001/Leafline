<script lang="ts">
  // The desk view's Tools page: everything that isn't a view of its own, grouped by what the
  // player is trying to do. Timers start right here, and each tile says where it stands: items
  // tracked, drops logged, the route planned. On the website the tools with a home elsewhere
  // (Inventory, Train) are left to search.
  import TimersCard from "$lib/components/TimersCard.svelte";
  import { picks } from "$lib/calcpicks.svelte";
  import { characters } from "$lib/characters.svelte";
  import { DESK_TOOL_PAGES } from "$lib/desk";
  import { drops, watchDrops } from "$lib/drops.svelte";
  import { formatDuration } from "$lib/format";
  import { isWeb } from "$lib/platform";
  import { live } from "$lib/readings.svelte";
  import { routePlan } from "$lib/route.svelte";
  import { TOOL_GROUPS, TOOLS, type ToolInfo } from "$lib/shell/tabs";
  import { trackedItems, watchTracked } from "$lib/tracked.svelte";
  import { websiteDesk } from "$lib/website/desk.svelte";

  let { ontool }: { ontool: (tool: ToolInfo) => void } = $props();

  watchDrops();
  watchTracked();

  const webDesk = $derived(websiteDesk());

  /** The tiles: what the desk view can open. Timers have their own card above them. */
  const shown = TOOLS.filter(
    (t) => t.id !== "timers" && !(isWeb && t.homeOnWeb) && (!("page" in t.action) || (DESK_TOOL_PAGES as string[]).includes(t.action.page)),
  );
  const groups = TOOL_GROUPS.map((g) => ({ ...g, tools: shown.filter((t) => t.group === g.id) })).filter(
    (g) => g.id === "now" || g.tools.length,
  );

  const tracked = $derived(trackedItems().length);
  const logged = $derived((drops.value ?? []).filter((d) => !characters.viewing || d.character === characters.viewing).length);
  const running = $derived(live.session && live.session.activeSeconds > 0 ? live.session : null);

  /** Where a tool stands, when there is something to say; its own line otherwise. */
  function standing(tool: ToolInfo): string | null {
    switch (tool.id) {
      case "potions":
        return running ? `Session running · ${formatDuration(running.activeSeconds)}` : null;
      case "route":
        return routePlan.to ? `${routePlan.from?.name ?? "Where you are"} → ${routePlan.to.name}` : null;
      case "tracked":
        return tracked ? `${tracked} tracked` : null;
      case "drops":
        return logged ? `${logged} drop${logged === 1 ? "" : "s"} logged` : null;
      case "scrolls":
        return picks.scroll ? `Last: ${picks.scroll.name}` : null;
      case "fight":
        return picks.monster ? `Last: ${picks.monster.name}` : null;
      default:
        return null;
    }
  }
</script>

<section class="tools" aria-label="Tools">
  <!-- The website's top row already says Tools. -->
  {#if !webDesk}<h2 class="title">Tools</h2>{/if}
  {#each groups as group (group.id)}
    <div class="group">
      <h3>{group.title}</h3>
      <div class:with-timers={group.id === "now"}>
        {#if group.id === "now"}
          <div class="timers"><TimersCard explain /></div>
        {/if}
        <ul class="grid">
          {#each group.tools as tool (tool.id)}
            {@const Icon = tool.icon}
            {@const state = standing(tool)}
            <li>
              <button class="tile" onclick={() => ontool(tool)}>
                <span class="glyph"><Icon size={18} /></span>
                <span class="words">
                  <span class="name">{tool.title}</span>
                  <span class="line" class:state={!!state}>{state ?? tool.line}</span>
                </span>
              </button>
            </li>
          {/each}
        </ul>
      </div>
    </div>
  {/each}
</section>

<style>
  .tools {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    container-type: inline-size;
  }

  .title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
  }

  h3 {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .with-timers {
    display: grid;
    grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
    gap: var(--space-2);
    align-items: start;
  }

  .timers :global(.card) {
    margin: 0;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .with-timers .grid {
    grid-template-columns: minmax(0, 1fr);
  }

  @container (max-width: 640px) {
    .with-timers {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .tile {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    height: 100%;
    padding: var(--space-3);
    border: var(--line-w) solid var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .tile:hover {
    background: var(--surface-2);
  }

  .tile:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .glyph {
    display: grid;
    flex: none;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    color: var(--accent-text);
  }

  .words {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .name {
    font-weight: var(--weight-strong);
  }

  .line {
    color: var(--muted);
    font-size: var(--text-xs);
    overflow-wrap: anywhere;
  }

  .line.state {
    color: var(--accent-text);
    font-weight: var(--weight-strong);
  }
</style>
