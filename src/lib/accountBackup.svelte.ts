// The website's account backup: the records file, sealed in this browser with a passphrase and kept
// on the player's Leafline account, so clearing the browser's storage doesn't lose everything.
//
// Website only. The server holds sealed bytes it can't read (see accountCrypto.ts). The key made
// from the passphrase stays in this browser (IndexedDB, not readable back out) so backups carry on
// by themselves; signing out forgets it, and the passphrase is asked for again.
//
// Nothing is merged and nothing is replaced behind the player's back: when another device saved a
// newer backup, this one stops and asks which copy to keep.

import {
  DropsApiError,
  backupMeta,
  deleteBackup,
  downloadBackup,
  uploadBackup,
  whoAmI,
} from "$lib/communityDrops";
import { community, signOutHooks } from "$lib/communityShare.svelte";
import { KDF_ITERATIONS, MIN_PASSPHRASE, WrongKeyError, deriveKey, fingerprint, open, randomSalt, readHeader, seal, type KeyInfo } from "$lib/accountCrypto";
import { isTauri } from "@tauri-apps/api/core";
import { isWeb } from "$lib/platform";

/** The dev preview's pretend program has no account to back up to. */
const isMock = !isWeb && !isTauri();
import type { RecordsSummary } from "$lib/types";

export { MIN_PASSPHRASE };

type Phase =
  | "out" // not signed in
  | "checking"
  | "off" // signed in, no backup yet
  | "locked" // a backup exists, but this browser doesn't have its key
  | "ready" // backing up by itself
  | "behind"; // another device saved a newer backup

export const account = $state({
  phase: "out" as Phase,
  busy: false,
  error: null as string | null,
  /** The backup on the server. */
  serverVersion: 0,
  serverUpdatedAt: null as number | null,
  /** When this browser last saved or took in a backup, in ms. */
  lastBackupAt: null as number | null,
  /** A backup opened and waiting for the player to choose it over their records now. */
  preview: null as { summary: RecordsSummary; current: RecordsSummary | null; version: number } | null,
});

// Website only: the program must not carry the browser storage worker.
/** The records as a file's bytes, in and out: the website's worker, or the program's own commands
 *  (the same file "Save records file" writes, kept on this PC until sealed). */
interface RecordsBytes {
  storage: { state: string };
  exportRecords(): Promise<Uint8Array>;
  checkRecords(bytes: Uint8Array): Promise<RecordsSummary>;
  importRecords(): Promise<RecordsSummary>;
  recordsSummary(): Promise<RecordsSummary>;
}

const programRecords = async (): Promise<RecordsBytes> => {
  const { invoke } = await import("@tauri-apps/api/core");
  return {
    storage: { state: "open" },
    exportRecords: async () => new Uint8Array(await invoke<ArrayBuffer>("records_bytes")),
    checkRecords: (bytes) => invoke("check_records_bytes", bytes),
    importRecords: () => invoke("import_records"),
    recordsSummary: () => invoke("records_summary"),
  };
};

const storageApi = (): Promise<RecordsBytes> => (__LEAFLINE_WEB__ ? import("$lib/platform/storage.svelte") : programRecords());

// --- What this browser remembers about the backup, per account ---

let accountId: string | null = null;
const mem = (name: string) => `leafline.account.${name}.${accountId}`;
const remember = (name: string, value: string | null) => {
  try {
    if (value == null) localStorage.removeItem(mem(name));
    else localStorage.setItem(mem(name), value);
  } catch {
    // Not kept: the next check asks the server again.
  }
};
const recall = (name: string) => {
  try {
    return localStorage.getItem(mem(name));
  } catch {
    return null;
  }
};

// The key lives in IndexedDB as a CryptoKey that can't be read back out.
function keyStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("leafline-account", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("keys");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function loadKey(): Promise<KeyInfo | null> {
  try {
    const db = await keyStore();
    return await new Promise((resolve) => {
      const req = db.transaction("keys").objectStore("keys").get(accountId!);
      req.onsuccess = () => resolve((req.result as KeyInfo | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
async function saveKey(info: KeyInfo | null, id: string | null = accountId): Promise<void> {
  if (!id) return;
  try {
    const db = await keyStore();
    await new Promise<void>((resolve) => {
      const store = db.transaction("keys", "readwrite").objectStore("keys");
      const req = info ? store.put(info, id) : store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  } catch {
    // The key lasts this visit only; the passphrase is asked for again next time.
  }
}

let key: KeyInfo | null = null;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const isLocalOpen = async () => (await storageApi()).storage.state === "open";

// --- Checking where things stand ---

/** Looks at the account and the server, and sets the phase. Safe to call as often as needed. */
export async function refresh(): Promise<void> {
  if (isMock) return;
  const token = community.token;
  if (!token) {
    account.phase = "out";
    key = null;
    accountId = null;
    return;
  }
  if (account.busy) return;
  if (account.phase === "out") account.phase = "checking";
  try {
    const me = await whoAmI(token);
    accountId = me.id;
    const meta = await backupMeta(token);
    key = await loadKey();
    account.serverVersion = meta.version;
    account.serverUpdatedAt = meta.updatedAt;
    account.lastBackupAt = Number(recall("lastBackupAt")) || null;
    account.error = null;
    if (!meta.exists) {
      // The backup was deleted somewhere else: a key for it is no use.
      if (key) await saveKey(null);
      key = null;
      account.phase = "off";
    } else if (!key) account.phase = "locked";
    else account.phase = Number(recall("version")) === meta.version ? "ready" : "behind";
  } catch (err) {
    if (err instanceof DropsApiError && err.status === 401) {
      account.phase = "out";
      account.error = "Sign in again to use your account backup.";
    } else {
      // Offline or the server is down: keep what is known, say so.
      if (account.phase === "checking") account.phase = "out";
      account.error = `Couldn't reach the account backup (${message(err)}).`;
    }
  }
}

// --- Backing up ---

async function records(): Promise<Uint8Array> {
  return (await storageApi()).exportRecords();
}

async function send(base: number, info: KeyInfo, bytes?: Uint8Array): Promise<void> {
  const plain = bytes ?? (await records());
  const sealed = await seal(plain, info);
  const sent = await uploadBackup(community.token!, base, sealed);
  account.serverVersion = sent.version;
  account.serverUpdatedAt = sent.updatedAt;
  account.lastBackupAt = Date.now();
  remember("version", String(sent.version));
  remember("hash", await fingerprint(plain));
  remember("lastBackupAt", String(account.lastBackupAt));
  account.phase = "ready";
}

/** Runs one action with the busy flag and error handling; a stale copy (409) puts the phase to "behind". */
async function guarded(action: () => Promise<void>): Promise<boolean> {
  if (account.busy) return false;
  account.busy = true;
  account.error = null;
  try {
    await action();
    return true;
  } catch (err) {
    if (err instanceof DropsApiError && err.status === 409) {
      account.phase = "behind";
      account.error = "Another device saved a newer backup. Choose which copy to keep.";
    } else if (err instanceof DropsApiError && err.status === 401) {
      account.error = "Sign in again to use your account backup.";
    } else {
      account.error = message(err);
    }
    return false;
  } finally {
    account.busy = false;
  }
}

/** First time: pick a passphrase and save the first backup. */
export function setUp(passphrase: string): Promise<boolean> {
  return guarded(async () => {
    if (passphrase.length < MIN_PASSPHRASE) throw new Error(`Use at least ${MIN_PASSPHRASE} characters.`);
    if (!accountId) await refresh();
    const salt = randomSalt();
    const info: KeyInfo = { key: await deriveKey(passphrase, salt), salt, iterations: KDF_ITERATIONS };
    await send(0, info);
    key = info;
    await saveKey(info);
  });
}

/** Saves now (the automatic check calls this too; it does nothing if nothing changed). */
export function backUpNow(force = true): Promise<boolean> {
  return guarded(async () => {
    if (!key || account.phase !== "ready") return;
    const plain = await records();
    if (!force && (await fingerprint(plain)) === recall("hash")) return;
    await send(Number(recall("version")), key, plain);
  });
}

/** After a clash: this browser's records replace the account's copy. */
export function keepThisBrowsersCopy(passphrase?: string): Promise<boolean> {
  return guarded(async () => {
    let info = key;
    if (!info) {
      if (!passphrase) throw new Error("Enter your passphrase.");
      const blob = (await downloadBackup(community.token!)).bytes;
      const head = readHeader(blob);
      if (!head) throw new Error("The stored backup isn't readable.");
      info = { key: await deriveKey(passphrase, head.salt, head.iterations), salt: head.salt, iterations: head.iterations };
      await open(blob, info.key);
    }
    const meta = await backupMeta(community.token!);
    await send(meta.version, info);
    key = info;
    await saveKey(info);
  });
}

// --- Restoring ---

/** Opens the account's backup (with the passphrase if this browser has no key) and lines it up
 *  beside the records now. Nothing changes until `useBackup`. */
export function previewBackup(passphrase?: string): Promise<boolean> {
  return guarded(async () => {
    const downloaded = await downloadBackup(community.token!);
    const head = readHeader(downloaded.bytes);
    if (!head) throw new Error("The stored backup isn't readable.");
    let info = key;
    if (!info || !sameSalt(info.salt, head.salt)) {
      if (!passphrase) throw new Error("Enter your passphrase.");
      info = { key: await deriveKey(passphrase, head.salt, head.iterations), salt: head.salt, iterations: head.iterations };
    }
    let plain: Uint8Array;
    try {
      plain = await open(downloaded.bytes, info.key);
    } catch (err) {
      if (err instanceof WrongKeyError && key && !passphrase) throw new Error("Enter your passphrase.");
      throw err;
    }
    key = info;
    await saveKey(info);
    const store = await storageApi();
    const summary = await store.checkRecords(plain);
    const current = await store.recordsSummary().catch(() => null);
    account.preview = { summary, current, version: downloaded.version };
  });
}

const sameSalt = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Replaces the records with the backup `previewBackup` opened. The records now are kept aside
 *  first (by the same step as restoring a records file), and every window reloads. */
export function useBackup(): Promise<boolean> {
  return guarded(async () => {
    const p = account.preview;
    if (!p) return;
    const { RECORDS_NOTE } = await import("$lib/recordsfile");
    sessionStorage.setItem(RECORDS_NOTE, `Restored your account backup. The records you had are kept as "Before your last restore or import".`);
    remember("version", String(p.version));
    await (await storageApi()).importRecords();
    // The records now are the backup's: note that, so it isn't saved straight back as "changed".
    remember("hash", await fingerprint(await records()));
    remember("lastBackupAt", String(Date.now()));
    account.preview = null;
    account.phase = "ready";
  });
}

export const cancelPreview = () => {
  account.preview = null;
};

// --- Turning it off ---

/** Deletes the stored backup and forgets the key here. The records in this browser stay. */
export function turnOff(): Promise<boolean> {
  return guarded(async () => {
    await deleteBackup(community.token!);
    await saveKey(null);
    key = null;
    for (const n of ["version", "hash", "lastBackupAt"]) remember(n, null);
    account.serverVersion = 0;
    account.serverUpdatedAt = null;
    account.lastBackupAt = null;
    account.phase = "off";
  });
}

/** Signing out: this browser forgets the key, so the next person here can't open the backup. */
signOutHooks.push(() => {
  void saveKey(null, accountId);
  account.phase = "out";
  account.preview = null;
  account.error = null;
  key = null;
  accountId = null;
});

// --- Keeping it up to date ---

const EVERY = 5 * 60_000;

/** Starts the automatic backups: soon after opening, every few minutes, and when the tab is left. */
export function watchAccountBackup(): () => void {
  if (isMock || typeof document === "undefined") return () => {};
  const tick = async () => {
    if (!community.token) {
      if (account.phase !== "out") account.phase = "out";
      return;
    }
    if (account.phase === "out" || account.phase === "checking") await refresh();
    if (account.phase !== "ready" || account.preview || !(await isLocalOpen())) return;
    await backUpNow(false);
  };
  const first = setTimeout(() => void tick(), 1500);
  const timer = setInterval(() => void tick(), EVERY);
  const leave = () => {
    if (document.visibilityState === "hidden") void tick();
  };
  document.addEventListener("visibilitychange", leave);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
    document.removeEventListener("visibilitychange", leave);
  };
}

/** A few words for the sidebar. */
export function accountLine(): string {
  switch (account.phase) {
    case "out":
      return community.token ? "Signed in" : "Sign in";
    case "checking":
      return "Checking…";
    case "off":
      return "Signed in · not backed up";
    case "locked":
      return "Signed in · enter passphrase";
    case "behind":
      return "Signed in · choose a copy";
    case "ready":
      return account.lastBackupAt ? "Signed in · backed up" : "Signed in";
  }
}
