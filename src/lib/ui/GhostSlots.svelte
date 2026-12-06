<script lang="ts">
  // Empty, greyed slots where a game window hasn't been read yet, so it looks plainly unfilled.
  let { count = 16, columns = 4 }: { count?: number; columns?: number } = $props();
</script>

<div class="ghosts" style:--columns={columns} aria-hidden="true">
  {#each { length: count } as _, i (i)}<span></span>{/each}
</div>

<style>
  .ghosts {
    display: grid;
    grid-template-columns: repeat(var(--columns), minmax(0, 44px));
    gap: var(--space-1-5);
    justify-content: center;
    margin: var(--space-2) 0;
  }

  span {
    aspect-ratio: 1;
    border: 1.5px dashed var(--border-strong);
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--muted) 7%, transparent);
  }
</style>
