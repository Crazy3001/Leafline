<script lang="ts">
  // Adding another player's build from a code or a share link. The plan is shown first, as the
  // backend reads it, and added only when the player says so: as a new build, marked imported
  // and untested. Nothing in it is trusted: the backend checks and clamps every field, and the
  // name is shown as plain text.
  import { ClipboardPaste } from "@lucide/svelte";
  import { onMount, untrack } from "svelte";

  import { backend } from "$lib/api";
  import { statLabel } from "$lib/builds.svelte";
  import { tip } from "$lib/tip.svelte";
  import type { BuildCatalog, BuildPlan } from "$lib/types";

  let {
    catalog,
    character,
    initial = "",
    onCreated,
    onCancel,
  }: {
    catalog: BuildCatalog;
    character: string | null;
    /** A code from a link the player opened: previewed straight away. */
    initial?: string;
    onCreated: (plan: BuildPlan) => void;
    onCancel: () => void;
  } = $props();

  // The parent remounts this when a new link comes in, so only the first value matters.
  let code = $state(untrack(() => initial));
  let preview = $state<BuildPlan | null>(null);
  let error = $state<string | null>(null);
  let busy = $state(false);

  /** The most skill goals listed before "and N more". */
  const SKILLS_SHOWN = 8;

  const plan = $derived(preview?.build.plan ?? null);
  const jobName = $derived(plan ? (catalog.jobs.find((j) => j.id === plan.job)?.name ?? (plan.job ? "A job Leafline doesn't know" : "No job yet")) : "");
  const skillName = (id: number) => catalog.skills.find((s) => s.id === id)?.name ?? `Skill ${id}`;
  const warnings = $derived(preview?.expansion.problems.filter((p) => p.severity === "warning") ?? []);

  async function look() {
    if (!code.trim()) return;
    busy = true;
    error = null;
    try {
      preview = await backend.previewBuildCode(code);
    } catch (e) {
      preview = null;
      error = String(e);
    } finally {
      busy = false;
    }
  }

  async function add() {
    busy = true;
    try {
      onCreated(await backend.importBuild(code, character));
    } catch (e) {
      error = String(e);
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    if (initial.trim()) void look();
  });
</script>

<section class="import" aria-label="Import a build">
  {#if !preview}
    <p class="help">Paste a build code or a share link another player sent you. You'll see the plan before it's added.</p>
    <textarea rows="3" placeholder="LEAFLINE-BUILD-2:… or a share link" aria-label="Build code or link" bind:value={code} oninput={() => (error = null)}></textarea>
    <div class="row">
      <button class="btn primary" disabled={!code.trim() || busy} onclick={look}><ClipboardPaste size={13} />Show the plan</button>
      <button class="btn ghost" onclick={onCancel}>Cancel</button>
    </div>
  {:else if plan}
    <div class="card">
      <span class="head">
        <span class="name">{preview.build.name}</span>
        <span class="badge travel" use:tip={"From another player's code or link"}>Imported</span>
        <span class="badge warn" use:tip={"Nobody has checked this plan: a place to start, to change as you go"}>Untested</span>
      </span>
      <span class="line"><span class="label">Job</span><span>{jobName} · plans to Lv {plan.planTo}</span></span>
      {#if plan.skills.length}
        <span class="line">
          <span class="label">Skills</span>
          <span>
            {plan.skills.slice(0, SKILLS_SHOWN).map((s) => `${skillName(s.skillId)} → ${s.level}`).join(" · ")}{#if plan.skills.length > SKILLS_SHOWN}
              <span class="faint"> and {plan.skills.length - SKILLS_SHOWN} more</span>{/if}
          </span>
        </span>
      {/if}
      {#if plan.stats.length}
        <span class="line">
          <span class="label">Stats</span>
          <span>
            {plan.stats
              .map((s) => `${statLabel(s.stat)} ${s.target == null ? "with the AP left" : `to ${s.target}`}${s.fromLevel ? ` from Lv ${s.fromLevel}` : ""}`)
              .join(" · ")}
          </span>
        </span>
      {/if}
      <span class="line"><span class="label">Gear</span><span>{plan.gear.length ? `${plan.gear.length} item${plan.gear.length === 1 ? "" : "s"} to aim for` : "No gear goals"}</span></span>
      {#if warnings.length}
        <ul class="warnings">
          {#each warnings.slice(0, 3) as w (w.message)}<li>{w.message}</li>{/each}
        </ul>
      {/if}
    </div>
    <p class="help">
      It's added as a new build{character ? ` for ${character}` : ""}, with your own starting point to fill in. Only the plan comes in: no character,
      stats or links.
    </p>
    <div class="row">
      <button class="btn primary" disabled={busy} onclick={add}>Add this build</button>
      <button class="btn ghost" onclick={() => (preview = null)}>Back</button>
      <button class="btn ghost" onclick={onCancel}>Cancel</button>
    </div>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
  .import {
    display: grid;
    gap: var(--space-2);
  }

  textarea {
    width: 100%;
    min-height: 4.5em;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--text);
    resize: vertical;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    word-break: break-all;
  }

  textarea:focus-visible {
    border-color: var(--accent);
    outline: none;
  }

  textarea::placeholder {
    color: var(--faint);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .card {
    display: grid;
    gap: var(--space-1-5);
    padding: var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .name {
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
  }

  .line {
    display: grid;
    grid-template-columns: 4.5em 1fr;
    gap: var(--space-2);
    font-size: var(--text-sm);
  }

  .label {
    color: var(--faint);
  }

  .warnings {
    margin: 0;
    padding-left: var(--space-4);
    color: var(--warn);
    font-size: var(--text-xs);
  }

  .help {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }

  .faint {
    color: var(--faint);
  }

  .error {
    margin: 0;
    color: var(--bad);
  }
</style>
