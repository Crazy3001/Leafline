<script lang="ts">
  // One quiet note at the foot of the page when a game window is read. A newer one replaces it.
  import { Check } from "@lucide/svelte";

  import { readToast } from "$lib/readNotes.svelte";
</script>

<div class="host" role="status" aria-live="polite">
  {#if readToast.text}
    {#key readToast.id}
      <p class="toast"><span class="ok" aria-hidden="true"><Check size={11} strokeWidth={3.5} /></span>{readToast.text}</p>
    {/key}
  {/if}
</div>

<style>
  .host {
    position: fixed;
    right: var(--space-4);
    bottom: var(--space-4);
    z-index: 60;
    max-width: calc(100vw - 2 * var(--space-4));
    pointer-events: none;
  }

  .toast {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    padding: var(--space-2) var(--space-4) var(--space-2) var(--space-3);
    border: var(--line-w) solid color-mix(in srgb, var(--good) 45%, var(--control-line));
    border-radius: var(--radius-pill);
    background: var(--surface-raised);
    box-shadow: var(--shadow-lg);
    color: var(--text);
    font-size: var(--text-md);
    animation: rise 0.25s var(--ease);
  }

  .ok {
    display: grid;
    flex: none;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--good);
    color: var(--surface);
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .toast {
      animation: none;
    }
  }
</style>
