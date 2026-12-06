<script lang="ts">
  // Moderation for community drops: only shown to accounts the Worker lists as admins, and every
  // endpoint checks again on the server. Every change asks first.
  import { onMount } from "svelte";

  import { backend } from "$lib/api";
  import { DropsApiError, moderate, type RejectedList, type ReporterInfo, type ReviewEntry } from "$lib/communityDrops";
  import { community } from "$lib/communityShare.svelte";
  import SettingGroup from "./SettingGroup.svelte";

  let queue = $state<ReviewEntry[] | null>(null);
  let queueStatus = $state<ReviewEntry["status"]>("open");
  let rejected = $state<RejectedList | null>(null);
  let who = $state("");
  let reporter = $state<ReporterInfo | null>(null);
  let error = $state<string | null>(null);
  let busy = $state(false);
  let done = $state<string | null>(null);
  let names = $state<Record<string, string>>({});
  /** Lookups already started; not state, so asking while drawing changes nothing drawn. */
  const asked = new Set<string>();

  const token = () => community.token ?? "";
  const message = (err: unknown) => (err instanceof DropsApiError || err instanceof Error ? err.message : String(err));
  const date = (s: number) => new Date(s * 1000).toLocaleString();
  const short = (key: string) => (key.startsWith("i:") ? `install ${key.slice(2, 12)}…` : `account ${key.slice(2)}`);

  /** Item, map and monster names, looked up once each; the ID shows until then. */
  function name(kind: "item" | "map" | "mob", id: number): string {
    const key = `${kind}:${id}`;
    if (!asked.has(key)) {
      asked.add(key);
      const look =
        kind === "item"
          ? backend.itemRecord(id).then((r) => r?.name)
          : kind === "map"
            ? backend.mapCard(id).then((m) => m && (m.map.street ? `${m.map.street}: ${m.map.name}` : m.map.name))
            : backend.monsterSheet(id, null, null, null, []).then((m) => m?.sheet.name);
      look.then((n) => n && (names[key] = `${n} (${id})`)).catch(() => {});
    }
    return names[key] ?? `#${id}`;
  }

  async function run<T>(work: () => Promise<T>): Promise<T | undefined> {
    busy = true;
    error = null;
    try {
      return await work();
    } catch (err) {
      error = message(err);
    } finally {
      busy = false;
    }
  }

  const loadQueue = () => run(async () => (queue = await moderate.review(token(), queueStatus)));
  const loadRejected = () => run(async () => (rejected = await moderate.rejected(token(), 7)));

  async function lookUp(key = who.trim()) {
    if (!key) return;
    who = key;
    reporter = (await run(() => moderate.reporter(token(), key))) ?? null;
  }

  async function decide(entry: ReviewEntry, decision: "approved" | "rejected" | "open") {
    const what = `${name("item", entry.itemId)} on ${entry.kind === "map_item" ? name("map", entry.placeId) : name("mob", entry.placeId)}`;
    const verb = decision === "approved" ? "Approve" : decision === "rejected" ? "Reject" : "Put back in the queue";
    const effect =
      decision === "approved"
        ? "It can show on the site once it has enough reports."
        : decision === "rejected"
          ? "It stays off the site, however many report it."
          : "It waits for a decision again.";
    const note = prompt(`${verb}: ${what}?\n${effect}\n\nNote (optional):`, entry.note ?? "");
    if (note === null) return;
    const ok = await run(() => moderate.decide(token(), entry.id, decision, note));
    if (ok) {
      done = `${verb}: ${what}. The site shows it after the next rebuild.`;
      await loadQueue();
    }
  }

  async function ban(info: ReporterInfo, on: boolean) {
    const label = short(info.key);
    const reason = prompt(
      on
        ? `Ban ${label}?\nTheir reports stop counting at the next rebuild${info.kind === "account" ? ", and they are signed out" : ""}.\n\nReason:`
        : `Unban ${label}?\nTheir reports count again at the next rebuild.\n\nReason:`,
    );
    if (reason === null) return;
    if (!reason.trim()) {
      error = "A reason is needed.";
      return;
    }
    const ok = await run(() => (on ? moderate.ban : moderate.unban)(token(), info.kind, info.subject, reason.trim()));
    if (ok) {
      done = `${on ? "Banned" : "Unbanned"} ${label}.`;
      await lookUp(info.key);
    }
  }

  async function rebuild() {
    if (!confirm("Rebuild the published totals now?\nThe hourly job does this anyway; this makes decisions and bans show at once.")) return;
    const ok = await run(() => moderate.rebuild(token()));
    if (ok) done = "Totals rebuilt.";
  }

  onMount(() => {
    void loadQueue();
    void loadRejected();
  });
</script>

{#if error}<p class="s-note warn" role="alert">{error}</p>{/if}
{#if done}<p class="s-note good" role="status">{done}</p>{/if}

<SettingGroup title="Review queue" lead="Items reported where no drop table has them, and monster reports. Approve lets one show; reject keeps it out.">
  <div class="s-pad bar">
    <select bind:value={queueStatus} onchange={loadQueue} aria-label="Which entries">
      <option value="open">Waiting</option>
      <option value="approved">Approved</option>
      <option value="rejected">Rejected</option>
    </select>
    <button class="btn sm" onclick={loadQueue} disabled={busy}>Refresh</button>
  </div>
  {#if queue === null}
    <p class="s-pad s-note">Loading…</p>
  {:else if queue.length === 0}
    <p class="s-pad s-note">Nothing here.</p>
  {:else}
    {#each queue as entry (entry.id)}
      <div class="s-pad entry">
        <div class="head">
          <strong>{name("item", entry.itemId)}</strong>
          <span class="muted">on {entry.kind === "map_item" ? name("map", entry.placeId) : `monster ${name("mob", entry.placeId)}`}</span>
          {#if entry.known}<span class="badge good">on its drop table</span>
          {:else if entry.knownAnywhere}<span class="badge warn">dropped elsewhere</span>
          {:else}<span class="badge bad">on no drop table</span>{/if}
        </div>
        <div class="facts">
          {entry.reporterList.length} reporters, weighing {entry.weightedReporters} · {entry.days} day{entry.days === 1 ? "" : "s"}
          {#if entry.firstDay}({entry.firstDay}{entry.lastDay !== entry.firstDay ? ` to ${entry.lastDay}` : ""}){/if}
          {#if entry.note}· note: {entry.note}{/if}
        </div>
        <ul class="who">
          {#each entry.reporterList as r (r.reporter)}
            <li>
              <button class="s-link" onclick={() => lookUp(r.reporter)}>{short(r.reporter)}</button>
              <span class="muted">weight {r.weight} · {r.sessions} session{r.sessions === 1 ? "" : "s"}{r.quantity != null ? ` · ${r.quantity} picked up` : ""} · {r.days.join(", ")}</span>
            </li>
          {/each}
        </ul>
        <div class="actions">
          {#if entry.status !== "approved"}<button class="btn sm primary" disabled={busy} onclick={() => decide(entry, "approved")}>Approve</button>{/if}
          {#if entry.status !== "rejected"}<button class="btn sm danger" disabled={busy} onclick={() => decide(entry, "rejected")}>Reject</button>{/if}
          {#if entry.status !== "open"}<button class="btn sm" disabled={busy} onclick={() => decide(entry, "open")}>Back to waiting</button>{/if}
        </div>
      </div>
    {/each}
  {/if}
</SettingGroup>

<SettingGroup title="Reporter" lead="An install ID (or its first 8+ characters), i:… / a:… key, or account number.">
  <form class="s-pad bar" onsubmit={(e) => (e.preventDefault(), lookUp())}>
    <input bind:value={who} placeholder="install ID or account" aria-label="Reporter" />
    <button class="btn sm" disabled={busy || !who.trim()}>Look up</button>
  </form>
  {#if reporter}
    {@const r = reporter}
    <div class="s-pad entry">
      <div class="head">
        <strong>{short(r.key)}</strong>
        {#if r.seen?.provider}<span class="muted">{r.seen.provider}</span>{/if}
        {#if r.banned}<span class="badge bad">banned{r.banned.reason ? `: ${r.banned.reason}` : ""}</span>{/if}
      </div>
      <div class="facts">
        {#if r.record}
          {r.record.ok} kept, {r.record.rejected} thrown out ({r.record.rejectedPercent}%) · weight {r.weight}
          · {date(r.record.firstAt)} to {date(r.record.lastAt)}
        {:else}No sessions sent · weight {r.weight ?? "–"}{/if}
      </div>
      {#if r.sessions.length}
        <ul class="who">
          {#each r.sessions as s (s.id)}
            <li class:off={s.status === "rejected"}>
              {s.day} · {name("map", s.mapId)} · {s.kills} kills
              {#if s.status === "rejected"}<span class="badge bad">{s.rejectReason}</span>
              {:else}<span class="muted">· {s.items.map((i) => `${i.count}× ${name("item", i.itemId)}`).join(", ") || "no items"}</span>{/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if r.monsterReports.length}
        <ul class="who">
          {#each r.monsterReports as m (`${m.monsterId}:${m.itemId}`)}
            <li>{m.day} · {name("item", m.itemId)} from {name("mob", m.monsterId)}</li>
          {/each}
        </ul>
      {/if}
      <div class="actions">
        {#if r.banned}<button class="btn sm" disabled={busy} onclick={() => ban(r, false)}>Unban…</button>
        {:else}<button class="btn sm danger" disabled={busy} onclick={() => ban(r, true)}>Ban…</button>{/if}
      </div>
    </div>
  {/if}
</SettingGroup>

<SettingGroup title="Thrown-out sessions" lead="The last 7 days, and why each was thrown out.">
  {#if rejected === null}
    <p class="s-pad s-note">Loading…</p>
  {:else if rejected.sessions.length === 0}
    <p class="s-pad s-note">None.</p>
  {:else}
    <div class="s-pad facts">
      {#each rejected.reasons as reason (reason.reason)}<div>{reason.sessions} × {reason.reason} ({reason.reporters} reporter{reason.reporters === 1 ? "" : "s"})</div>{/each}
    </div>
    <ul class="s-pad who">
      {#each rejected.sessions as s (s.id)}
        <li>
          {s.day} · <button class="s-link" onclick={() => lookUp(s.reporter)}>{short(s.reporter)}</button>
          · {name("map", s.mapId)} · {s.kills} kills <span class="muted">· {s.rejectReason}</span>
        </li>
      {/each}
    </ul>
  {/if}
</SettingGroup>

<SettingGroup title="Published totals" lead="Rebuilt every hour. Rebuild now to make a decision or ban show at once.">
  <div class="s-pad"><button class="btn sm" disabled={busy} onclick={rebuild}>Rebuild totals…</button></div>
</SettingGroup>

<style>
  .bar {
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }

  .bar input {
    flex: 1;
  }

  .entry {
    display: flex;
    flex-direction: column;
    gap: var(--space-1-5);
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: baseline;
  }

  .facts,
  .muted {
    color: var(--muted);
  }

  .who {
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-md);
  }

  .who li {
    padding: var(--space-0-5) 0;
  }

  .who li.off {
    color: var(--muted);
  }

  .actions {
    display: flex;
    gap: var(--space-2);
  }

  .s-note.good {
    color: var(--good);
  }
</style>
