<script lang="ts">
  // Privacy: what Leafline keeps, and what community drop sharing sends and stores once it exists.
  // Keep this in step with backend/drops/README.md, "What is stored, and what is not".
  import { ExternalLink } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import { DROPS_ATTRIBUTION } from "$lib/communityDrops";
  import { isWeb } from "$lib/platform";

  import SettingGroup from "./SettingGroup.svelte";

  const sent = [
    "The map's ID, how many monsters you defeated there, and the item IDs you picked up with their counts.",
    "How long the session lasted, and Leafline's version number.",
    "Either an anonymous install ID, which is a scrambled form of a random number Leafline makes and keeps on this device, or your Leafline account if you signed in.",
  ];
  const notSent = [
    "Your character's name, level, guild or anything else about your character.",
    "Chat, screenshots, pictures of your game, or anything else Leafline reads.",
    "Your notes, builds, records or settings.",
  ];
  const stored = [
    "Each shared session, as listed above, with the day it arrived. Sessions that don't add up (more pickups than the kills could drop) are kept as thrown out, without their items.",
    "Monster reports you make while signed in: which monster dropped which item, and on which map if you say. You can take any of them back.",
    "For a signed-in account: whether you used Discord or Google, and that service's ID number for you. Never your name, email address or picture.",
    "To stop floods of reports, a scrambled form of your IP address that changes every day. It is deleted after 3 days, and the address itself is never kept.",
  ];
</script>

<p class="intro">
  {isWeb
    ? "The website keeps your settings and records in this browser on this computer. Nothing it reads is sent anywhere."
    : "Leafline keeps your settings and records on this PC. Nothing it reads is sent anywhere."}
</p>

<SettingGroup title="Community drop lists" bare>
  <p>
    Community drop lists will let players share what dropped where, so everyone gets better drop rates. Sharing is
    <strong>off unless you turn it on</strong>; this version of Leafline doesn't send anything yet. This page says what sharing will send
    before it ever does.
  </p>
</SettingGroup>

<SettingGroup title="What sharing sends" bare>
  <p>Once per play session, when it ends:</p>
  <ul>
    {#each sent as item}<li>{item}</li>{/each}
  </ul>
  <p>It never sends:</p>
  <ul>
    {#each notSent as item}<li>{item}</li>{/each}
  </ul>
</SettingGroup>

<SettingGroup title="What the drop list server keeps" bare>
  <ul>
    {#each stored as item}<li>{item}</li>{/each}
  </ul>
  <p>
    The server runs on Cloudflare. Signing in is optional and uses Discord or Google only to tell accounts apart. Signing in makes your reports
    count for more, and it's needed for monster reports.
  </p>
</SettingGroup>

<SettingGroup title="What is published" bare>
  <p>
    Every hour the server publishes totals for each map and monster: how many sessions saw an item, about one per how many kills, and how
    many players reported it. The totals never show who reported what. They are public for anyone to use under the licence below, and sharing a
    report means agreeing to it.
  </p>
  <p class="licence">
    {DROPS_ATTRIBUTION}.
    <button class="s-link" onclick={() => backend.openLink("https://creativecommons.org/licenses/by-sa/4.0/")}>
      About the licence<ExternalLink size={11} />
    </button>
  </p>
</SettingGroup>

<SettingGroup title="Questions and removal" bare>
  <p>
    To have reports from your install or account removed, or to ask anything about this page, open a report on GitHub from Help &amp; about.
    Turning sharing off stops anything more from being sent.
  </p>
</SettingGroup>

<style>
  .intro {
    margin: 0;
    color: var(--muted);
  }

  p {
    margin: 0 0 var(--space-2);
    color: var(--muted);
  }

  strong {
    color: var(--text);
  }

  ul {
    display: grid;
    gap: var(--space-1-5);
    margin: 0 0 var(--space-3);
    padding-left: var(--space-5);
    color: var(--muted);
  }

  .licence {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
    color: var(--text);
  }
</style>
