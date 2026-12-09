<script lang="ts">
  let { size = 18 }: { size?: number } = $props();
</script>

<!-- Leafline's mark, drawn for this project: the leaf that dots the i in its name (Wordmark.svelte).
     static/favicon.svg is the same drawing. -->
<svg width={size} height={size} viewBox="-1 -30.5 34 34" aria-hidden="true">
  <path d="M0 0C0-18 13-28 32-27C32-8 19 2 0 0Z" fill="#4fbf73" />
</svg>
