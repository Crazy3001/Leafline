<script lang="ts">
  // Your Leafline account, on the website and in the program: sign in or out, and the encrypted copy of your records
  // kept on the account, so clearing the browser's storage doesn't lose everything. The records are
  // sealed in this browser with a passphrase only you know (see accountCrypto.ts); the server
  // can't read them, and nobody can reset the passphrase.
  import { LogOut, X } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { isWeb } from "$lib/platform";

  import {
    MIN_PASSPHRASE,
    account,
    backUpNow,
    cancelPreview,
    keepThisBrowsersCopy,
    previewBackup,
    refresh,
    setUp,
    turnOff,
    useBackup,
  } from "$lib/accountBackup.svelte";
  import { community, signIn, signOut } from "$lib/communityShare.svelte";
  import RecordsCompare from "$lib/components/RecordsCompare.svelte";

  let { onclose }: { onclose: () => void } = $props();

  let pass = $state("");
  let again = $state("");
  let confirming = $state<"delete" | "replace" | null>(null);

  onMount(() => void refresh());

  const provider = $derived(community.provider === "google" ? "Google" : community.provider === "discord" ? "Discord" : "your account");
  const when = (seconds: number | null) => (seconds ? new Date(seconds * 1000).toLocaleString() : "");
  const asked = $derived(!!account.error?.includes("passphrase"));
  const setUpProblem = $derived(
    pass && pass.length < MIN_PASSPHRASE ? `Use at least ${MIN_PASSPHRASE} characters.` : again && again !== pass ? "The two don't match." : null,
  );

  async function start() {
    if (await setUp(pass)) pass = again = "";
  }
  async function open() {
    if (await previewBackup(pass || undefined)) pass = "";
  }
  async function replace() {
    if (await keepThisBrowsersCopy(pass || undefined)) {
      pass = "";
      confirming = null;
    }
  }
  async function remove() {
    if (await turnOff()) confirming = null;
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && !account.preview) onclose();
  }

  /** Where the records are sealed and kept. */
  const here = isWeb ? "this browser" : "this PC";
</script>

<svelte:window {onkeydown} />

<div class="scrim" role="presentation" onclick={onclose}></div>
<div class="dialog" role="dialog" aria-modal="true" aria-label="Your account">
  <header>
    <h2>{community.token ? `Signed in with ${provider}` : "Sign in"}</h2>
    <button class="icon-btn sm" aria-label="Close" onclick={onclose}><X size={16} /></button>
  </header>

  {#if !community.token}
    <p>
      {#if isWeb}
        Signing in is optional. It lets you keep a safe copy of your records on your Leafline account, so clearing this
        browser's storage, or switching browser or computer, doesn't lose them.
      {:else}
        Signing in is optional. It lets you keep a safe copy of your records on your Leafline account, so a new PC, or
        the website, can bring them back. Sign-in opens in your web browser.
      {/if}
    </p>
    <div class="row">
      <button class="btn" disabled={community.signingIn} onclick={() => void signIn("discord")}>Discord</button>
      <button class="btn" disabled={community.signingIn} onclick={() => void signIn("google")}>Google</button>
    </div>
    <p class="note">Leafline keeps only the sign-in ID, never your name, email or picture.</p>
    {#if community.signingIn && !isWeb}<p class="note">Finish signing in in your web browser, then come back here.</p>{/if}
    {#if community.signInError}<p class="warn">{community.signInError}</p>{/if}
  {:else if account.preview}
    <RecordsCompare
      title="Your account backup"
      incoming={account.preview.summary}
      current={account.preview.current}
      busy={account.busy}
      onuse={() => void useBackup()}
      oncancel={cancelPreview}
    />
  {:else if account.phase === "checking"}
    <p>Checking your account…</p>
  {:else if account.phase === "off"}
    <p>
      Keep a copy of your records on your account. Choose a passphrase: your records are sealed with it on {here}
      before they are sent, so only you can open the copy. It saves again by itself whenever your records change.
    </p>
    <label>Passphrase<input type="password" bind:value={pass} autocomplete="new-password" /></label>
    <label>Again<input type="password" bind:value={again} autocomplete="new-password" /></label>
    {#if setUpProblem}<p class="note">{setUpProblem}</p>{/if}
    <p class="warn-soft">
      Leafline can't read the copy and can't reset the passphrase. If you forget it, the copy can't be opened. Write it
      down somewhere safe.
    </p>
    <div class="row">
      <button class="btn primary" disabled={account.busy || !!setUpProblem || !pass || !again} onclick={() => void start()}>
        {account.busy ? "Saving…" : "Back up my records"}
      </button>
    </div>
  {:else if account.phase === "locked"}
    <p>
      Your account has a backup{account.serverUpdatedAt ? ` from ${when(account.serverUpdatedAt)}` : ""}. Enter your
      passphrase to look at it beside your records here. Nothing changes until you choose to use it.
    </p>
    <label>Passphrase<input type="password" bind:value={pass} autocomplete="current-password" /></label>
    <div class="row">
      <button class="btn primary" disabled={account.busy || !pass} onclick={() => void open()}>
        {account.busy ? "Opening…" : "Open backup"}
      </button>
    </div>
  {:else if account.phase === "behind"}
    <p>
      {isWeb ? "Another browser or computer" : "The website or another PC"} saved a newer backup{account.serverUpdatedAt ? ` on ${when(account.serverUpdatedAt)}` : ""}.
      Backups here are paused until you choose which copy to keep. Nothing is merged.
    </p>
    {#if asked}<label>Passphrase<input type="password" bind:value={pass} autocomplete="current-password" /></label>{/if}
    {#if confirming === "replace"}
      <p class="warn-soft">This replaces the account's copy with the records on {here}. The account's copy can't be brought back.</p>
      <div class="row">
        <button class="btn danger" disabled={account.busy} onclick={() => void replace()}>Replace it</button>
        <button class="btn" onclick={() => (confirming = null)}>Cancel</button>
      </div>
    {:else}
      <div class="row">
        <button class="btn primary" disabled={account.busy} onclick={() => void open()}>Look at the account's copy</button>
        <button class="btn" disabled={account.busy} onclick={() => (confirming = "replace")}>Keep {isWeb ? "this browser's" : "this PC's"} records</button>
      </div>
    {/if}
  {:else}
    <p>
      Your records are backed up to your account and saved again by itself when they change.
      {#if account.lastBackupAt}Last saved {new Date(account.lastBackupAt).toLocaleString()}.{/if}
    </p>
    {#if confirming === "delete"}
      <p class="warn-soft">This deletes the copy on your account. The records on {here} stay.</p>
      <div class="row">
        <button class="btn danger" disabled={account.busy} onclick={() => void remove()}>Delete the copy</button>
        <button class="btn" onclick={() => (confirming = null)}>Cancel</button>
      </div>
    {:else}
      <div class="row">
        <button class="btn primary" disabled={account.busy} onclick={() => void backUpNow()}>{account.busy ? "Saving…" : "Back up now"}</button>
        <button class="btn" disabled={account.busy} onclick={() => void open()}>Look at the account's copy</button>
        <button class="btn" disabled={account.busy} onclick={() => (confirming = "delete")}>Delete the copy</button>
      </div>
    {/if}
  {/if}

  {#if account.error}<p class="warn">{account.error}</p>{/if}

  {#if community.token && !account.preview}
    <p class="note">
      What is saved: your whole records file, including characters and their names, bags, sessions, builds and notes. It
      is sealed on {here} first, so the server only holds scrambled bytes.
    </p>
    <div class="row end">
      <button class="btn" onclick={() => void signOut().then(onclose)}><LogOut size={13} />Sign out</button>
    </div>
  {/if}
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 1100;
    background: var(--scrim);
  }

  .dialog {
    position: fixed;
    z-index: 1101;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(460px, calc(100vw - 32px));
    max-height: calc(100vh - 32px);
    overflow: auto;
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4);
    border-radius: 12px;
    border: var(--line-w) solid var(--line);
    background: var(--surface-raised);
    color: var(--text);
    box-shadow: 0 12px 40px rgb(0 0 0 / 0.35);
    font-size: var(--text-sm);
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  h2 {
    margin: 0;
    font-size: 1rem;
  }

  p {
    margin: 0;
    line-height: 1.45;
  }

  label {
    display: grid;
    gap: 4px;
    color: var(--muted);
  }

  input {
    padding: 6px 8px;
    border-radius: 8px;
    border: var(--line-w) solid var(--control-line);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .row.end {
    justify-content: flex-end;
  }

  .note {
    color: var(--muted);
  }

  .warn {
    color: var(--bad);
  }

  .warn-soft {
    padding: var(--space-2) var(--space-3);
    border-radius: 8px;
    background: var(--well);
  }
</style>
