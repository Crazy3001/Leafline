<script lang="ts">
  // Privacy: what Leafline keeps, the switch for community drop sharing, and what it sends and stores.
  // Keep this in step with backend/drops/README.md, "What is stored, and what is not".
  import { ExternalLink, LogOut } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import { DROPS_ATTRIBUTION } from "$lib/communityDrops";
  import { community, setSharing, signIn, signOut } from "$lib/communityShare.svelte";
  import { LICENCE_TEXT, TURN_OFF_TEXT, WHO_SEES } from "$lib/communityWording";
  import SharingLists from "$lib/components/community/SharingLists.svelte";
  import { formatTimeOfDay } from "$lib/format";
  import { isWeb } from "$lib/platform";
  import Switch from "$lib/ui/Switch.svelte";

  import SettingGroup from "./SettingGroup.svelte";
  import SettingRow from "./SettingRow.svelte";

  const providerName = $derived(community.provider === "google" ? "Google" : community.provider === "discord" ? "Discord" : "an account");
  const sentLine = $derived(
    community.queued
      ? `${community.queued} ${community.queued === 1 ? "session waits" : "sessions wait"} to be sent${community.sendError ? `: ${community.sendError}` : "."}`
      : community.lastSent
        ? `Last session sent at ${formatTimeOfDay(community.lastSent / 1000)}.`
        : null,
  );

  const stored = [
    "Each shared session, as listed above, with the day it arrived. Sessions that don't add up (more pickups than the kills could drop, or more EXP than the map's monsters give) are kept as thrown out, without their items or rates.",
    "Monster reports you make while signed in: which monster dropped which item, and on which map if you say. You can take any of them back.",
    "For a signed-in account: whether you used Discord or Google, and that service's ID number for you. Never your name, email address or picture.",
    "To stop floods of reports, a scrambled form of your IP address that changes every day. It is deleted after 3 days, and the address itself is never kept.",
  ];
</script>

<p class="intro">
  {isWeb
    ? "The website keeps your settings and records in this browser on this computer. Nothing it reads is sent anywhere, unless you turn on the account backup below."
    : "Leafline keeps your settings and records on this PC. Nothing it reads is sent anywhere."}
</p>

<SettingGroup title="Community drop lists">
  <SettingRow
    id="set-drop-sharing"
    title="Share my drops"
    help="When a play session of 10 minutes or more ends, send what dropped and how fast you trained, map by map. Off unless you turn it on."
  >
    <Switch id="set-drop-sharing" label="Share my drops" checked={community.sharing} onchange={setSharing} />
  </SettingRow>
  <div class="s-pad"><SharingLists /></div>
  {#if community.sharing && sentLine}<p class="s-note s-pad">{sentLine}</p>{/if}
  <SettingRow
    title={community.token ? `Signed in with ${providerName}` : "Sign in"}
    help={community.token
      ? "Your shared sessions count for more, and you can report which monster dropped an item."
      : "Optional. Lets you report which monster dropped an item, and makes your sessions count for more."}
  >
    {#if community.token}
      <button class="btn" onclick={() => void signOut()}><LogOut size={13} />Sign out</button>
    {:else}
      <span class="sign-in">
        <button class="btn" disabled={community.signingIn} onclick={() => void signIn("discord")}>Discord</button>
        <button class="btn" disabled={community.signingIn} onclick={() => void signIn("google")}>Google</button>
      </span>
    {/if}
  </SettingRow>
  {#if community.signingIn && !isWeb}<p class="s-note s-pad">Finish signing in in your browser.</p>{/if}
  {#if community.signInError}<p class="s-note s-pad error">{community.signInError}</p>{/if}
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

{#if isWeb}
  <SettingGroup title="Account backup (website)" bare>
    <p>
      If you sign in and turn it on, the website keeps a copy of your whole records file on your account, so clearing this browser's storage
      doesn't lose everything. That file holds your characters and their names, bags, sessions, builds and notes.
    </p>
    <p>
      The file is squashed and locked in this browser with a passphrase you choose, before anything is sent. The server only holds the locked
      bytes, can't read them, and can't reset your passphrase: if you forget it, the copy can't be opened. It is never published, and only you
      can fetch it. You can delete it at any time from the account button in the sidebar. The records in your browser stay either way.
    </p>
  </SettingGroup>
{/if}

<SettingGroup title="Who can see it" bare>
  <p>{WHO_SEES}</p>
  <p>
    Every hour the server publishes totals for each map and monster: how often an item drops, about one per how many kills, and per 5-level
    band the middle and range of EXP, kills and mesos an hour. A band shows only once 3 or more players have shared it.
  </p>
  <p>{LICENCE_TEXT}</p>
  <p class="licence">
    {DROPS_ATTRIBUTION}.
    <button class="s-link" onclick={() => backend.openLink("https://creativecommons.org/licenses/by-sa/4.0/")}>
      About the licence<ExternalLink size={11} />
    </button>
  </p>
</SettingGroup>

<SettingGroup title="Turning it off" bare>
  <p>{TURN_OFF_TEXT}</p>
  <p>To have reports from your install or account removed, or to ask anything about this page, open a report on GitHub from Help &amp; about.</p>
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

  ul {
    display: grid;
    gap: var(--space-1-5);
    margin: 0 0 var(--space-3);
    padding-left: var(--space-5);
    color: var(--muted);
  }

  .sign-in {
    display: inline-flex;
    gap: var(--space-1-5);
  }

  .error {
    color: var(--bad, var(--text));
  }

  .licence {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
    color: var(--text);
  }
</style>
