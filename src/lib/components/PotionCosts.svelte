<script lang="ts">
  // Potions for one session: how many of each went, what that cost, and mesos per hour once it is
  // taken out. The player names the slots and sets prices. A potion put on a quick slot is
  // counted from the number the game shows there; any other is typed, start and now.
  import { ChevronRight, Plus, X } from "@lucide/svelte";

  import { backend } from "$lib/api";
  import { formatCompact, formatNumber } from "$lib/format";
  import { MAX_SLOTS, netMesosPerHour, QUICK_SLOTS } from "$lib/potions.svelte";
  import type { PotionSlot, QuickSlotUse, SessionPotion } from "$lib/types";
  import Button from "$lib/ui/Button.svelte";

  let {
    startedAt,
    activeSeconds,
    mesosPerHour,
    character = null,
    collapsible = true,
    quickSlots = null,
    lootPerHour = null,
  }: {
    /** The session's start, which its counts are kept by. */
    startedAt: number | null;
    activeSeconds: number;
    mesosPerHour: number | null;
    /** Whose potions these are: slots are kept per character. */
    character?: string | null;
    /** Folds behind a one-line summary, as on the Train tab. */
    collapsible?: boolean;
    /** The running session's quick-slot counts, newer than what was last saved. */
    quickSlots?: QuickSlotUse[] | null;
    /** What the loot picked up is worth an hour, added in before potions come off. */
    lootPerHour?: number | null;
  } = $props();

  const OPEN_KEY = "leafline.train.potionsOpen";

  let slots = $state<PotionSlot[]>([]);
  /** The slots have been asked for and came back, so none means none set up. */
  let loaded = $state(false);
  let counts = $state<SessionPotion[]>([]);
  let opened = $state(stored(OPEN_KEY) === "true");
  const open = $derived(!collapsible || opened);
  let editing = $state(false);
  let draft = $state<{ slot: number; name: string; price: string; quickSlot: string }[]>([]);
  let problem = $state<string | null>(null);

  function stored(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function load() {
    const at = startedAt;
    if (at == null) {
      counts = [];
      return;
    }
    backend
      .sessionPotions(at)
      .then((rows) => {
        if (startedAt === at) counts = rows;
      })
      .catch(() => {});
  }

  function loadSlots() {
    const who = character;
    backend
      .potionSlots(who)
      .then((rows) => {
        if (character !== who) return;
        slots = rows;
        loaded = true;
      })
      .catch(() => {});
  }

  $effect(() => {
    void startedAt;
    load();
  });

  $effect(() => {
    void character;
    loadSlots();
  });

  $effect(() => {
    const stop = backend.onPotions(() => {
      load();
      loadSlots();
    });
    return () => {
      stop.then((unlisten) => unlisten());
    };
  });

  interface Row {
    slot: number;
    name: string;
    price: number;
    quickSlot: number | null;
    typed: SessionPotion | null;
    gone: boolean;
    /** The count on its quick slot now, while a session reads it. */
    reading: number | null;
    /** How many went, counted from the quick slot; null when nothing was read. */
    read: number | null;
    /** What counts: read, else typed. */
    used: number | null;
    /** The quick slot it was read on, set up there or found there by its picture. */
    readOn: number | null;
  }

  const sameName = (a: string | null | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase();

  /** The running session's reading for a slot, as the records count it
   *  (crates/leafline-core/src/userdata/potions.rs `read_for`): the quick slots its potion was seen
   *  on by name, else the quick slot it was set up on unless another potion was seen there. */
  function liveFor(s: { name: string; quickSlot?: number | null }): { used: number; count: number | null; on: number } | null {
    const named = (quickSlots ?? []).filter((q) => sameName(q.name, s.name));
    if (named.length) {
      const count = named.every((q) => q.count == null) ? null : named.reduce((a, q) => a + (q.count ?? 0), 0);
      return { used: named.reduce((a, q) => a + q.used, 0), count, on: named[0].slot };
    }
    const quick = s.quickSlot ?? null;
    const there = quick != null ? quickSlots?.find((q) => q.slot === quick) : null;
    if (!there || (there.name && slots.some((o) => sameName(there.name, o.name)))) return null;
    return { used: there.used, count: there.count, on: there.slot };
  }

  /** Every slot set up now, plus counts kept under a slot since removed. */
  const rows = $derived.by(() => {
    const row = (s: { slot: number; name: string; price: number; quickSlot?: number | null }, typed: SessionPotion | null, gone: boolean): Row => {
      const quick = s.quickSlot ?? null;
      const live = gone ? null : liveFor(s);
      const read = live?.used ?? typed?.read ?? null;
      const typedUsed = typed && typed.start != null && typed.now != null ? typed.used : null;
      return {
        slot: s.slot,
        name: s.name,
        price: s.price,
        quickSlot: quick,
        typed,
        gone,
        reading: live?.count ?? null,
        read,
        used: read ?? typedUsed,
        readOn: live?.on ?? quick,
      };
    };
    const out = slots.map((s) => row(s, counts.find((c) => c.slot === s.slot) ?? null, false));
    for (const c of counts) if (!slots.some((s) => s.slot === c.slot)) out.push(row(c, c, true));
    return out.sort((a, b) => a.slot - b.slot);
  });
  const cost = $derived(rows.reduce((a, r) => a + (r.used ?? 0) * (r.typed?.price ?? r.price), 0));
  const net = $derived(netMesosPerHour(mesosPerHour, cost, activeSeconds, lootPerHour));
  const anyUsed = $derived(rows.some((r) => r.used != null));
  const anyRead = $derived(slots.some((s) => s.quickSlot != null) || !!quickSlots?.some((q) => q.name));
  const drunk = $derived(rows.reduce((a, r) => a + (r.used ?? 0), 0));
  /** Quick slots drunk from whose item no picture named and no potion set up there covers: the
   *  player says what it is. */
  const unknown = $derived(
    (quickSlots ?? []).filter(
      (q) => q.used > 0 && !rows.some((r) => !r.gone && r.read != null && r.readOn === q.slot) && !slots.some((s) => sameName(q.name, s.name)),
    ),
  );
  /** Mesos and loot picked up, less potions, over the session so far. */
  const profit = $derived(
    mesosPerHour != null && activeSeconds > 0 ? Math.round(((mesosPerHour + (lootPerHour ?? 0)) * activeSeconds) / 3600 - cost) : null,
  );

  /** Opens the editor with a row for the unknown item on quick slot `quick`. */
  function nameUnknown(quick: number, name: string | null | undefined, price: number | null | undefined) {
    startEditing();
    const row = { slot: 0, name: name ?? "", price: price != null ? String(price) : "", quickSlot: String(quick) };
    draft = draft.length === 1 && !draft[0].name && !draft[0].price ? [row] : [...draft, row];
  }

  function toggle() {
    opened = !opened;
    try {
      localStorage.setItem(OPEN_KEY, String(opened));
    } catch {
      // A convenience only.
    }
  }

  /** Folded with nothing set up: the row says what it gives, with the way in. */
  const unset = $derived(loaded && !open && !slots.length && !counts.length);

  function setUp() {
    toggle();
    startEditing();
  }

  const count = (value: string) => {
    const n = Math.round(Number(value));
    return value.trim() === "" || !Number.isFinite(n) || n < 0 ? null : n;
  };

  async function setCount(slot: number, which: "start" | "now", value: string) {
    if (startedAt == null) return;
    const typed = counts.find((c) => c.slot === slot);
    const start = which === "start" ? count(value) : (typed?.start ?? null);
    const now = which === "now" ? count(value) : (typed?.now ?? null);
    problem = null;
    try {
      counts = await backend.setSessionPotion(character, startedAt, slot, start, now);
    } catch (e) {
      problem = String(e);
    }
  }

  function startEditing() {
    draft = slots.map((s) => ({ slot: s.slot, name: s.name, price: String(s.price), quickSlot: s.quickSlot != null ? String(s.quickSlot) : "" }));
    if (!draft.length) draft = [{ slot: 0, name: "", price: "", quickSlot: "" }];
    problem = null;
    editing = true;
  }

  async function saveSlots() {
    const next: PotionSlot[] = draft
      .filter((d) => d.name.trim() || d.price.trim())
      .map((d) => ({
        slot: d.slot,
        name: d.name.trim(),
        price: Math.round(Number(d.price)),
        quickSlot: d.quickSlot === "" ? null : Number(d.quickSlot),
      }));
    const doubled = next.find((s, i) => s.quickSlot != null && next.findIndex((o) => o.quickSlot === s.quickSlot) !== i);
    if (doubled) {
      problem = `Two potions are on ${QUICK_SLOTS[doubled.quickSlot!]}.`;
      return;
    }
    const bad = next.find((s) => !s.name || !Number.isFinite(s.price) || s.price < 0);
    if (bad) {
      problem = bad.name ? `${bad.name}: set a price of 0 or more.` : "Each potion needs a name.";
      return;
    }
    try {
      slots = await backend.setPotionSlots(character, next);
      editing = false;
      problem = null;
    } catch (e) {
      problem = String(e);
    }
  }
</script>

<div class="potions">
  {#if collapsible}
    <div class="head-row">
    <button class="head" aria-expanded={open} onclick={toggle}>
      <span class="chevron" class:open><ChevronRight size={12} /></span>
      <span class="title">Potions</span>
      <span class="grow"></span>
      {#if anyUsed && net != null}
        <span class="sum tabular"
          ><span class="muted">{lootPerHour != null ? "with loot, after potions" : "after potions"}</span>
          {formatCompact(net)} mesos / hr</span
        >
      {:else if unset}
        <span class="muted">See mesos / hr after potion costs</span>
      {/if}
    </button>
    {#if unset}<Button size="sm" onclick={setUp}>Set up</Button>{/if}
    </div>
  {/if}

  {#if open}
    <div class="body">
      {#if editing}
        <p class="muted">
          Name each potion, what one costs you and its quick slot. Leafline counts what you drink from that slot.
        </p>
        <div class="edit">
          {#each draft as d, i (i)}
            <div class="edit-row">
              <input class="name" placeholder="Potion" aria-label="Potion name" bind:value={d.name} />
              <input class="price" placeholder="Price" inputmode="numeric" aria-label="Price in mesos" bind:value={d.price} />
              <select class="where" aria-label="Quick slot for {d.name || 'this potion'}" bind:value={d.quickSlot}>
                <option value="">Type counts</option>
                {#each QUICK_SLOTS as label, q (q)}<option value={String(q)}>{label}</option>{/each}
              </select>
              <button class="icon-btn xs icon" aria-label="Remove {d.name || 'this potion'}" onclick={() => (draft = draft.filter((_, j) => j !== i))}>
                <X size={12} />
              </button>
            </div>
          {/each}
        </div>
        <div class="actions">
          {#if draft.length < MAX_SLOTS}
            <Button variant="ghost" size="sm" onclick={() => (draft = [...draft, { slot: 0, name: "", price: "", quickSlot: "" }])}>
              <Plus size={12} />Add potion
            </Button>
          {/if}
          <span class="grow"></span>
          <Button variant="ghost" size="sm" onclick={() => (editing = false)}>Cancel</Button>
          <Button size="sm" onclick={saveSlots}>Save</Button>
        </div>
      {:else if !slots.length && !counts.length}
        <p class="muted">Name the potions you hunt with and set their prices to see your mesos per hour after potions.</p>
        <div class="actions"><Button size="sm" onclick={startEditing}>Set up potions</Button></div>
      {:else}
        {#if startedAt == null}
          <p class="muted">Counts are kept per session; they open once a session starts.</p>
        {:else}
          <table>
            <thead><tr><th>Potion</th><th>Start</th><th>Now</th><th>Used</th><th>Cost</th></tr></thead>
            <tbody>
              {#each rows as row (row.slot)}
                <tr class:gone={row.gone}>
                  <td>
                    <span class="pname">{row.name}</span>
                    <span class="muted tabular">{formatNumber(row.price)}</span>
                  </td>
                  {#if row.read != null}
                    <td class="read muted" colspan="2">
                      {row.readOn != null ? QUICK_SLOTS[row.readOn].split(" · ")[1] : "Quick slot"}{row.reading != null
                        ? `, ${formatNumber(row.reading)} left`
                        : ""}
                    </td>
                  {:else}
                    <td>
                      <input
                        class="count"
                        inputmode="numeric"
                        aria-label="{row.name} at the start"
                        placeholder={row.quickSlot != null ? "read" : ""}
                        value={row.typed?.start ?? ""}
                        onchange={(e) => setCount(row.slot, "start", e.currentTarget.value)}
                      />
                    </td>
                    <td>
                      <input
                        class="count"
                        inputmode="numeric"
                        aria-label="{row.name} now"
                        placeholder={row.quickSlot != null ? "read" : ""}
                        value={row.typed?.now ?? ""}
                        onchange={(e) => setCount(row.slot, "now", e.currentTarget.value)}
                      />
                    </td>
                  {/if}
                  <td class="tabular">{row.used != null ? formatNumber(row.used) : "—"}</td>
                  <td class="tabular">{row.used ? formatNumber(row.used * (row.typed?.price ?? row.price)) : "—"}</td>
                </tr>
              {/each}
              {#each unknown as q (q.slot)}
                <tr class="unknown">
                  <td>
                    <span class="pname">{q.name ?? "Unknown item"}</span>
                    <span class="muted">{QUICK_SLOTS[q.slot]?.split(" · ")[1] ?? `Quick slot ${q.slot + 1}`}</span>
                  </td>
                  <td colspan="2">
                    <Button variant="ghost" size="sm" onclick={() => nameUnknown(q.slot, q.name, q.price)}>What is it?</Button>
                  </td>
                  <td class="tabular">{formatNumber(q.used)}</td>
                  <td class="tabular">—</td>
                </tr>
              {/each}
            </tbody>
          </table>
          <div class="totals tabular">
            <span><span class="muted">Used</span> {formatNumber(drunk)}</span>
            <span><span class="muted">Potions</span> {cost ? `−${formatNumber(cost)}` : "0"}</span>
            <span>
              <span class="muted">{lootPerHour != null ? "Profit with loot" : "Profit"}</span>
              <strong>{profit != null ? formatNumber(profit) : "—"}</strong>
            </span>
            <span>
              <span class="muted">Mesos / hr after potions</span>
              <strong>{net != null ? formatCompact(net) : "—"}</strong>
            </span>
          </div>
          <p class="muted small">
            {#if anyRead}Potions on the quick slots are found by their pictures, priced at the cheapest shop (edit to change),
              and counted as you drink them; buying more doesn't count as drunk. Keep the quick-slot bar in view. For the
              rest, type{:else}Type{/if} your count when you start and again when you check. Bought more
            while hunting? Add them to Start.
          </p>
        {/if}
        <div class="actions"><Button variant="ghost" size="sm" onclick={startEditing}>Edit potions</Button></div>
      {/if}
      {#if problem}<p class="warn">{problem}</p>{/if}
    </div>
  {/if}
</div>

<style>
  .potions {
    display: flex;
    flex-direction: column;
    gap: var(--space-1-5);
  }

  .head-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .head {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
    width: 100%;
    padding: var(--space-1) 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-md);
    text-align: left;
    cursor: pointer;
  }

  .head:hover .title {
    color: var(--accent-text-strong);
  }

  .title {
    font-weight: var(--weight-strong);
  }

  .chevron {
    display: inline-grid;
    color: var(--faint);
    transition: transform 0.12s ease;
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  .grow {
    flex: 1;
  }

  .totals strong {
    font-weight: var(--weight-strong);
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .muted {
    color: var(--muted);
  }

  p {
    margin: 0;
    font-size: var(--text-md);
  }

  p.small {
    font-size: var(--text-xs);
  }

  .warn {
    color: var(--warn);
  }

  .read {
    font-size: var(--text-xs);
  }

  select.where {
    height: var(--control-h);
    padding: 0 var(--space-1);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    font-size: var(--text-xs);
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-md);
  }

  th {
    padding: 0 0 var(--space-1);
    font-size: var(--text-xs);
    font-weight: var(--weight-body);
    color: var(--faint);
    text-align: right;
  }

  td {
    padding: var(--space-0-5) 0;
    border-top: 1px solid var(--border);
    text-align: right;
  }

  th:first-child,
  td:first-child {
    text-align: left;
  }

  td:first-child {
    display: flex;
    flex-direction: column;
  }

  td:first-child .muted {
    font-size: var(--text-xs);
  }

  tr.gone .pname {
    color: var(--muted);
    text-decoration: line-through;
  }

  input {
    height: 22px;
    padding: 0 var(--space-1);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--text-md);
  }

  input.count {
    width: 52px;
    text-align: right;
  }

  .totals {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--text-md);
  }

  .edit {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .edit-row {
    display: flex;
    gap: var(--space-1);
  }

  .edit-row .name {
    flex: 1;
    min-width: 0;
  }

  .edit-row .price {
    width: 70px;
    text-align: right;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-1-5);
  }

  @media (prefers-reduced-motion: reduce) {
    .chevron {
      transition: none;
    }
  }
</style>
