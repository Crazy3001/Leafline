<script lang="ts">
  // A link card in a window of its own, to put anywhere on the screen. The header drags the
  // window. Links in the card open the next card here, with a back arrow. In the live card window
  // the pin keeps this card in a window that stays, so the next link opens a new one beside it.
  import { ArrowLeft, Box, Map as MapIcon, Maximize2, Pin, ScrollText, Skull, Sparkles, UserRound, X } from "@lucide/svelte";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount, setContext } from "svelte";

  import { page } from "$app/state";
  import { backend } from "$lib/api";
  import CardContent from "$lib/components/peek/CardContent.svelte";
  import { SECTION_SCOPE, cardWindow, openFull, peek, peekBack, type PeekKind, type PeekTarget } from "$lib/peek.svelte";
  import { display, watchSettings } from "$lib/settings.svelte";
  import Button from "$lib/ui/Button.svelte";
  import IconButton from "$lib/ui/IconButton.svelte";

  const LABEL: Record<PeekKind, string> = { item: "Item", mob: "Monster", npc: "NPC", map: "Map", quest: "Quest", skill: "Skill" };
  const ICON = { item: Box, mob: Skull, npc: UserRound, map: MapIcon, quest: ScrollText, skill: Sparkles } satisfies Record<PeekKind, unknown>;
  const TAB: Record<PeekKind, string> = { item: "Lookup", mob: "Lookup", npc: "Lookup", map: "Lookup", quest: "Quests", skill: "Lookup" };

  watchSettings();
  // Sections start folded, as in every card, and links page through this window.
  setContext(SECTION_SCOPE, "card");
  cardWindow.active = true;

  /** A card's page path back to what it shows. */
  function parse(path: string): PeekTarget | null {
    const [, kind, key] = path.replace(/^\//, "").split("/");
    if (!kind || !key) return null;
    if (key.startsWith("n-")) return { kind: kind as PeekKind, id: null, name: decodeURIComponent(key.slice(2)) };
    const id = Number(key);
    return Number.isFinite(id) ? { kind: kind as PeekKind, id, name: null } : null;
  }

  const first = parse(`card/${page.params.kind}/${page.params.key}`);
  peek.stack = first ? [first] : [];

  const top = $derived(peek.stack.at(-1) ?? null);
  let live = $state(false);
  let body = $state<HTMLElement | null>(null);

  /** This window, or null in the dev preview, where a card is a plain browser tab. */
  function thisWindow() {
    try {
      return getCurrentWindow();
    } catch {
      return null;
    }
  }

  onMount(() => {
    const win = thisWindow();
    backend.cardIsLive().then((yes) => (live = yes));
    // The live window shows whichever card a link asks for next.
    const stop = win?.listen<string>("card-show", (e) => {
      const next = parse(e.payload);
      if (next) peek.stack = [next];
    });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", key);
    return () => {
      stop?.then((f) => f());
      window.removeEventListener("keydown", key);
    };
  });

  // A new card starts at its top.
  $effect(() => {
    void peek.stack.length;
    void top;
    if (body) body.scrollTop = 0;
  });

  function close() {
    const win = thisWindow();
    if (win) win.close().catch(() => window.close());
    else window.close();
  }

  /** Keeps this window where it is, like a pinned panel; the next link opens a new one. */
  async function pin() {
    await backend.pinCard();
    live = false;
  }

  function full() {
    if (!top) return;
    openFull(top);
    close();
  }
</script>

<svelte:head><title>Leafline · {top ? LABEL[top.kind] : "Card"}</title></svelte:head>

<div class="frame ref-{top?.kind ?? 'item'}" class:pinned={!live} style:opacity={display.opacity}>
  <header data-tauri-drag-region>
    {#if peek.stack.length > 1}
      <IconButton label="Back" size="sm" onclick={peekBack}><ArrowLeft size={14} /></IconButton>
    {/if}
    {#if top}
      {@const Icon = ICON[top.kind]}
      <span class="kind" data-tauri-drag-region>
        <span class="glyph" data-tauri-drag-region><Icon size={12} /></span>{LABEL[top.kind]}
      </span>
    {/if}
    <span class="spacer" data-tauri-drag-region></span>
    {#if top}
      <Button variant="ghost" size="sm" title={`In the ${TAB[top.kind]} tab`} onclick={full}><Maximize2 size={12} />Full view</Button>
    {/if}
    {#if live}
      <IconButton label="Pin this card" title="Pin: keep this card, and open the next one beside it" size="sm" onclick={pin}><Pin size={13} /></IconButton>
    {:else}
      <span class="kept" title="Pinned: the next card opens beside it"><Pin size={12} /></span>
    {/if}
    <IconButton label="Close" title="Close (Esc)" size="sm" onclick={close}><X size={14} /></IconButton>
  </header>
  <div class="body" data-peek bind:this={body}>
    {#if top}
      {#key peek.stack.length + ":" + top.kind + ":" + (top.id ?? top.name)}
        <CardContent target={top} />
      {/key}
    {/if}
  </div>
</div>

<style>
  :global(html),
  :global(body) {
    background: transparent;
  }

  .frame {
    display: flex;
    flex-direction: column;
    height: calc(100vh / var(--page-zoom, 1));
    overflow: hidden;
    border: var(--line-w, 1px) solid var(--window-line, var(--border-strong));
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
  }

  .frame.ref-quest {
    --ref: var(--accent);
  }

  /* A pinned card keeps an edge in its kind's colour, as it stays on screen. */
  .frame.pinned {
    border-color: color-mix(in srgb, var(--ref) 55%, var(--border-strong));
  }

  header {
    position: relative;
    isolation: isolate;
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    height: 38px;
    padding: 0 var(--space-1) 0 var(--space-2);
    border-bottom: 1px solid var(--border);
    background: var(--header-bg, var(--surface-2));
    cursor: grab;
    user-select: none;
  }

  /* The kind's colour washed in from the left, as the region is in a pinned panel. */
  header::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    background: radial-gradient(70% 220% at 0% 0%, color-mix(in srgb, var(--ref) 22%, transparent), transparent 75%);
    pointer-events: none;
  }

  .kind {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    color: var(--ref);
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .glyph {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--ref) 16%, transparent);
  }

  .spacer {
    flex: 1;
    align-self: stretch;
  }

  .kept {
    display: inline-grid;
    place-items: center;
    width: 28px;
    color: var(--ref);
  }

  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-3) var(--space-4) var(--space-3);
    overscroll-behavior: contain;
  }
</style>
