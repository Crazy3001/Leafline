<script lang="ts">
  // Each of the program's windows opens its own route; the root matters on the website, where it
  // picks the desk view on a computer and the overlay's tabs at phone width, and on the dev server.
  import { goto } from "$app/navigation";
  import { base } from "$lib/base";
  import { onMount } from "svelte";

  import { incomingBuild } from "$lib/buildShare.svelte";
  import { isWeb } from "$lib/platform";

  // A build share link opens the planner, which only the desk view has.
  const desk = () => isWeb && (window.innerWidth >= 760 || incomingBuild.code != null);
  onMount(() => goto(desk() ? `${base}/desk` : `${base}/overlay`, { replaceState: true }));
</script>
