<script lang="ts">
  // Under the website's strip: a new session just began, and why. New, a 30-minute break while
  // reading, a return after more than 30 minutes, or another character. Says how long the one
  // before was and whether the Training log kept it (5 active minutes or more). New can be undone
  // for a few seconds; after a break or a late return, the last session can be continued while the
  // new one has gained no EXP (they aren't merged, so the new one's gains would be lost).
  import { History, RotateCcw, X } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import { formatSpan, formatTimeOfDay } from "$lib/format";
  import { live } from "$lib/readings.svelte";
  import type { SessionTurn } from "$lib/types";

  /** How long New can be undone. */
  const UNDO_MS = 10_000;
  /** How long the other notices stay unless put away. */
  const SHOWN_MS = 5 * 60_000;

  let turn = $state<SessionTurn | null>(null);
  $effect(() => {
    let off: (() => void) | null = null;
    let gone = false;
    void backend.onSessionTurn?.((next) => (turn = next))?.then((unlisten) => {
      if (gone) unlisten();
      else off = unlisten;
    });
    return () => {
      gone = true;
      off?.();
    };
  });

  $effect(() => {
    if (!turn) return;
    const timer = setTimeout(() => (turn = null), turn.reason === "new" ? UNDO_MS : SHOWN_MS);
    return () => clearTimeout(timer);
  });

  /** The new session has gained nothing yet, so the last one can come back whole. */
  const fresh = $derived((live.session?.expGained ?? 0) <= 0);
  const canResume = $derived(turn != null && turn.canResume && fresh && backend.resumeSession != null);

  const why = $derived.by(() => {
    switch (turn?.reason) {
      case "new":
        return "New session started";
      case "break":
        return "No EXP for 30 minutes, so a new session started";
      case "away":
        return "Back after more than 30 minutes, so a new session started";
      case "other":
        return "Another character came on, so they have their own session";
      default:
        return "";
    }
  });

  const before = $derived.by(() => {
    if (!turn) return "";
    const { startedAt, activeSeconds } = turn.before;
    const from = startedAt ? `, from ${formatTimeOfDay(startedAt)}` : "";
    const kept = turn.saved ? "It's in the Training log." : "Under 5 active minutes, so the Training log didn't keep it.";
    return `The last one had ${formatSpan(activeSeconds)} of play${from}. ${kept}`;
  });

  async function resume() {
    turn = null;
    await backend.resumeSession?.();
  }
</script>

{#if turn}
  <div class="notice" role="status">
    <span class="icon"><History size={18} /></span>
    <p class="text"><b>{why}.</b> {before}</p>
    <div class="actions">
      {#if canResume}
        <button class="primary" onclick={resume}>
          <RotateCcw size={14} />{turn.reason === "new" ? "Undo" : "Continue last session"}
        </button>
      {/if}
      <button class="quiet" aria-label="Dismiss" onclick={() => (turn = null)}><X size={14} /></button>
    </div>
  </div>
{/if}

<style>
  .notice {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: var(--space-3) var(--space-4) 0;
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
    border: var(--line-w) solid color-mix(in srgb, var(--accent) 40%, transparent);
    border-left-width: 4px;
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--accent) 9%, var(--surface));
  }

  .icon {
    display: inline-grid;
    flex: none;
    place-items: center;
    color: var(--accent);
  }

  .text {
    flex: 1;
    min-width: 0;
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
    line-height: 1.4;
  }

  b {
    color: var(--text);
    font-weight: var(--weight-strong);
  }

  .actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
  }

  button {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    height: var(--control-h);
    padding: 0 var(--space-3);
    border: var(--line-w) solid transparent;
    border-radius: var(--radius-pill);
    font: inherit;
    font-size: var(--text-md);
    white-space: nowrap;
    cursor: pointer;
  }

  .primary {
    background: var(--accent);
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
  }

  .primary:hover {
    background: var(--accent-strong);
  }

  .quiet {
    padding: 0 var(--space-2);
    background: none;
    color: var(--muted);
  }

  .quiet:hover {
    color: var(--text);
  }
</style>
