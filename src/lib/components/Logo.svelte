<script lang="ts">
  let { size = 18 }: { size?: number } = $props();
</script>

<!-- Leafline's mark, drawn for this project: a two-tone leaf whose winding split is the line.
     static/favicon.svg is the same drawing. -->
<svg width={size} height={size} viewBox="2 3 44 44" aria-hidden="true">
  <path d="M9 39C7 21 18 8 43 5C31 12 34 21.5 25 24C15 27 20 37 9 39Z" fill="#8fe0a3"/>
  <path d="M43 5C44 28 30 42 9 39C20 37 15 27 25 24C34 21.5 31 12 43 5Z" fill="#37a05c"/>
  <path d="M10 38 4.5 43.5" stroke="#37a05c" stroke-width="4" stroke-linecap="round"/>
</svg>
