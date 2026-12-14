<script lang="ts">
  // Your records: saving and opening them as one file, the CSV export, and in the program the
  // backups and folders. Opening a file shows what it holds before anything changes; the records
  // it replaces are kept aside. Every window reloads once they're replaced (see the root layout).
  import { Download, FolderOpen, History, RotateCcw, Upload } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { backend } from "$lib/api";
  import BackupRestore from "$lib/components/BackupRestore.svelte";
  import RecordsCompare from "$lib/components/RecordsCompare.svelte";
  import { can, isWeb } from "$lib/platform";
  import { RECORDS_NOTE, recordsSavedAt } from "$lib/recordsfile";
  import { changeSettings, display } from "$lib/settings.svelte";
  import { tip } from "$lib/tip.svelte";
  import type { RecordsSummary } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";
  import AccountDialog from "$lib/components/desk/AccountDialog.svelte";
  import { accountLine } from "$lib/accountBackup.svelte";
  import { community } from "$lib/communityShare.svelte";

  import SettingGroup from "./SettingGroup.svelte";
  import SettingRow from "./SettingRow.svelte";

  let framesFolder = $state("");
  let exported = $state<string | null>(null);
  let recordsNote = $state<string | null>(null);
  let recordsWarn = $state(false);
  let pickedRecords = $state<RecordsSummary | null>(null);
  /** The records as they are now, beside a file or backup picked. */
  let currentRecords = $state<RecordsSummary | null>(null);
  let recordsBusy = $state(false);
  let showBackups = $state(false);
  /** When this browser last saved a records file (the website keeps its records in the browser). */
  let accountOpen = $state(false);
  let savedAt = $state(isWeb ? recordsSavedAt() : null);
  /** Whether the browser has promised not to clear the site's storage on its own. */
  let persisted = $state<boolean | null>(null);

  onMount(() => {
    // A restore reloads every window; what it did is said once the page is back.
    const note = sessionStorage.getItem(RECORDS_NOTE);
    if (note) {
      sessionStorage.removeItem(RECORDS_NOTE);
      recordsNote = note;
    }
    if (isWeb) void navigator.storage?.persisted?.().then((p) => (persisted = p)).catch(() => {});
  });

  function describeRecords(s: RecordsSummary): string {
    const parts = [
      [s.sessions, "session"],
      [s.drops, "drop"],
      [s.builds, "build"],
      [s.notes, "note"],
      [s.spots, "saved spot"],
      [s.prices, "price"],
    ] as const;
    const said = parts.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}${n === 1 ? "" : "s"}`);
    return said.length ? said.join(", ") : "no records yet";
  }

  async function recordsWork(work: () => Promise<void>) {
    recordsBusy = true;
    recordsNote = null;
    recordsWarn = false;
    try {
      await work();
    } catch (err) {
      recordsNote = err instanceof Error ? err.message : String(err);
      recordsWarn = true;
    } finally {
      recordsBusy = false;
    }
  }

  const saveRecords = () =>
    recordsWork(async () => {
      const saved = await backend.saveRecords();
      if (saved) recordsNote = `Saved your records (${describeRecords(saved)})${isWeb ? " to your downloads" : ""}.`;
      if (isWeb) savedAt = recordsSavedAt();
    });
  const pickRecords = () =>
    recordsWork(async () => {
      pickedRecords = await backend.pickRecords();
      currentRecords = pickedRecords ? await backend.recordsSummary().catch(() => null) : null;
    });
  const useRecords = () =>
    recordsWork(async () => {
      sessionStorage.setItem(RECORDS_NOTE, "Now using the records from that file. The ones you had are kept aside" + (isWeb ? "." : ": Backups lists them as Before your last restore or import."));
      await backend.useRecords();
      pickedRecords = null;
    });

  async function exportSessions() {
    try {
      const rows = await backend.exportCsv("sessions");
      if (rows != null) exported = `Saved ${rows} row${rows === 1 ? "" : "s"}.`;
    } catch (e) {
      exported = `Couldn't export: ${e}`;
    }
  }

  // The folder follows the setting, including a change made in setup.
  $effect(() => {
    void display.framesFolder;
    if (can.dataFolder) backend.framesFolder().then((f) => (framesFolder = f));
  });

  async function pickFramesFolder() {
    const picked = await backend.pickFolder();
    if (picked) changeSettings({ framesFolder: picked });
  }

  /** OneDrive, Dropbox and Google Drive folders sync what is put in them off this PC. */
  const framesSync = $derived(/[\\/](OneDrive|Dropbox|Google Drive)[^\\/]*([\\/]|$)/i.test(framesFolder));
</script>

{#if isWeb}
  <div class="keep">
    <p>
      <strong>This site keeps your records in this browser, which can clear them</strong> (clearing browsing data or site data does). Save a
      records file now and then and keep it somewhere safe.
    </p>
    <p class="when">
      {savedAt ? `Last saved from this browser on ${new Date(savedAt).toLocaleDateString()}.` : "Not saved from this browser yet."}
      {#if persisted === false}This browser hasn't promised to keep them.{/if}
    </p>
  </div>
{/if}

{#if accountOpen}<AccountDialog onclose={() => (accountOpen = false)} />{/if}

<SettingGroup title="Leafline account">
  <SettingRow
    title={community.token ? accountLine() : "Account backup"}
    help={`Keeps an encrypted copy of your records on your account, to pick up on the ${isWeb ? "Windows program" : "website"} or another computer.`}
    detail="Sign in with Discord or Google, then choose a passphrase only you know. Nobody can read the copy or reset the passphrase. Backs up every few minutes."
  >
    <Button variant={community.token ? "secondary" : "primary"} onclick={() => (accountOpen = true)}>{community.token ? "Account" : "Sign in"}</Button>
  </SettingRow>
</SettingGroup>

<SettingGroup title="Records file">
  <SettingRow
    title="Everything you recorded, in one file"
    help={`Keep it as a backup, or open it in the ${isWeb ? "Windows program" : "website"} or on another computer.`}
    detail="It holds sessions, drops, builds, notes, spots and prices. Map data isn't in it."
  >
    <Button variant={isWeb ? "primary" : "secondary"} onclick={saveRecords} disabled={recordsBusy}><Download size={13} />Save</Button>
    <Button onclick={pickRecords} disabled={recordsBusy}><Upload size={13} />Open…</Button>
  </SettingRow>
  <SettingRow title="Sessions as a spreadsheet" help="Your saved sessions, as CSV.">
    <Button onclick={exportSessions}><Download size={13} />Export</Button>
  </SettingRow>
</SettingGroup>
{#if pickedRecords}
  <div class="s-after">
    <RecordsCompare title="That file" incoming={pickedRecords} current={currentRecords} busy={recordsBusy} onuse={useRecords} oncancel={() => (pickedRecords = null)} />
  </div>
{/if}
{#if recordsNote}<p class="s-note s-after" class:warn={recordsWarn} role="status">{recordsNote}</p>{/if}
{#if exported}<p class="s-note s-after" role="status">{exported}</p>{/if}

{#if can.dataFolder}
  <SettingGroup title="On this PC">
    <SettingRow
      title="Backups"
      help="A copy of your records each day Leafline opens, the last 7."
      detail="Look at one beside your records now, and restore it if something went wrong: the records you have are kept aside first."
    >
      <Button onclick={() => (showBackups = !showBackups)}><History size={13} />{showBackups ? "Hide" : "Show"}</Button>
    </SettingRow>
    {#if showBackups}<div class="s-pad"><BackupRestore onrestored={(m) => (recordsNote = m)} /></div>{/if}
    <SettingRow title="Data folder" help="Your records, settings and the daily backups.">
      <Button onclick={() => backend.openDataFolder()}><FolderOpen size={13} />Open</Button>
    </SettingRow>
    <SettingRow title="Saved pictures" help={`Where Save frame puts pictures of the game${display.framesFolder ? "" : ", a folder on this PC that doesn't sync"}.`}>
      {#snippet below()}<span class="path">{framesFolder}</span>{/snippet}
      <Button onclick={() => backend.openFramesFolder()}><FolderOpen size={13} />Open</Button>
      <Button onclick={pickFramesFolder}>Change…</Button>
      {#if display.framesFolder}
        <button class="btn" use:tip={"Back to the local folder"} aria-label="Back to the local folder" onclick={() => changeSettings({ framesFolder: null })}>
          <RotateCcw size={13} />
        </button>
      {/if}
    </SettingRow>
  </SettingGroup>
  {#if framesSync}<p class="s-note s-after warn">This folder looks like it syncs to the cloud, so saved pictures of your game would leave this PC.</p>{/if}
{/if}

<style>
  .keep {
    margin-top: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border: var(--line-w) solid color-mix(in srgb, var(--warn) 35%, transparent);
    border-radius: var(--radius-lg);
    background: var(--warn-soft);
  }

  .keep p {
    margin: 0;
  }

  .keep strong {
    font-weight: var(--weight-strong);
  }

  .keep .when {
    margin-top: var(--space-1);
    color: var(--muted);
    font-size: var(--text-md);
  }

  .path {
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    word-break: break-all;
  }
</style>
