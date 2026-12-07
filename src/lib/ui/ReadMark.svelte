<script lang="ts">
  // The website's mark on anything read from the game: whether it is being read right now, was just
  // read, when it was last read, or never has been. A card opts in by putting one in its header.
  // The program shows nothing here: it says this its own way.
  import { Check } from "@lucide/svelte";

  import { formatAgo } from "$lib/format";
  import { isHudPart, lastRead, partHint, partName, readState, type Part } from "$lib/gameReads.svelte";
  import { isWeb } from "$lib/platform";
  import { profile } from "$lib/profile.svelte";
  import { viewOf } from "$lib/readNotes.svelte";
  import { sight, watchSight } from "$lib/sight.svelte";
  import { tip } from "$lib/tip.svelte";

  let {
    part,
    at = null,
    busy = false,
    hint = false,
    compact = false,
  }: {
    part: Part;
    /** When the records say it was read, for what was read before Leafline noted it. Unix seconds. */
    at?: number | null;
    /** A reading of it is being worked through. */
    busy?: boolean;
    /** Where it was never read, say what to open. */
    hint?: boolean;
    /** Only the dot or spinner, the words in a tooltip. */
    compact?: boolean;
  } = $props();

  if (isWeb) watchSight();

  const last = $derived.by(() => {
    // The status bar and the like are only ever the character on screen's.
    const noted = isHudPart(part) && !profile.live ? null : lastRead(part);
    return noted == null ? at : at == null ? noted : Math.max(noted, at);
  });
  const state = $derived(busy || (profile.live && viewOf(part) === "reading") ? "now" : readState(part, last));
  const words = $derived(
    state === "now"
      ? "Reading"
      : state === "just"
        ? "Just read"
        : state === "never"
          ? "Not read yet"
          : `Read ${formatAgo(sight.now - last!)}`,
  );
  const about = $derived(state === "never" ? partHint(part) : `${words}: ${partName(part)}`);
</script>

{#if isWeb}
  <span class="mark {state}" class:compact use:tip={compact || (state === "never" && !hint) ? about : null}>
    <span class="dot" aria-hidden="true">{#if state === "just"}<Check size={9} strokeWidth={4} />{/if}</span>
    <span class="words" class:hidden={compact}>{words}{#if hint && state === "never" && !compact}<span class="how">{" · "}{partHint(part)}</span>{/if}</span>
  </span>
{/if}

<style>
  .mark {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1-5);
    min-width: 0;
    color: var(--muted);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    font-weight: var(--weight-body);
    letter-spacing: 0;
  }

  .mark:not(.compact) {
    padding: 2px var(--space-2) 2px var(--space-1-5);
    border: var(--line-w) solid var(--control-line);
    border-radius: var(--radius-pill);
    background: var(--surface);
  }

  .dot {
    display: grid;
    flex: none;
    place-items: center;
    box-sizing: border-box;
    width: 12px;
    height: 12px;
    border-radius: 50%;
  }

  .before .dot {
    width: 8px;
    height: 8px;
    margin: 2px;
    background: var(--muted);
    opacity: 0.6;
  }

  .never {
    color: var(--faint);
  }

  .mark.never:not(.compact) {
    border-style: dashed;
    background: transparent;
  }

  .never .dot {
    border: 1.5px dashed var(--faint);
  }

  .now {
    color: var(--accent-text);
    font-weight: var(--weight-strong);
  }

  .mark.now:not(.compact) {
    border-color: color-mix(in srgb, var(--accent) 55%, transparent);
    background: var(--accent-soft);
  }

  /* A ring with a bright quarter, going round. */
  .now .dot {
    border: 2px solid color-mix(in srgb, var(--accent) 25%, transparent);
    border-top-color: var(--accent);
    border-right-color: var(--accent);
    animation: turn 0.9s linear infinite;
  }

  .just {
    color: var(--good);
    font-weight: var(--weight-strong);
  }

  .mark.just:not(.compact) {
    border-color: color-mix(in srgb, var(--good) 55%, transparent);
    background: color-mix(in srgb, var(--good) 14%, var(--surface));
  }

  .just .dot {
    background: var(--good);
    color: var(--surface);
    animation: pop 0.35s var(--ease);
  }

  .words {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .how {
    font-weight: var(--weight-body);
  }

  .hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
  }

  @keyframes turn {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes pop {
    from {
      transform: scale(0.4);
    }
    60% {
      transform: scale(1.35);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .now .dot {
      border-color: var(--accent);
      background: color-mix(in srgb, var(--accent) 45%, transparent);
      animation: none;
    }

    .just .dot {
      animation: none;
    }
  }
</style>
