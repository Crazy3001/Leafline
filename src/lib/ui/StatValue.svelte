<script lang="ts">
  // A stat's number. Where something changed it (a scroll, a roll, gear, a buff), what it started
  // from and the change follow in brackets: `56 (52 +4)`, the change green up and red down.
  import { formatNumber, formatSigned } from "$lib/format";

  let {
    value,
    base = null,
    signed = false,
    suffix = "",
  }: {
    value: number;
    /** What it was before the change; null when that isn't known. */
    base?: number | null;
    /** The value is written as something added, as gear's stats are: `+56 (52 +4)`. */
    signed?: boolean;
    suffix?: string;
  } = $props();

  const changed = $derived(base != null && base !== value);
</script>

<span class="stat-value"
  >{signed ? formatSigned(value) : formatNumber(value)}{suffix}{#if changed}{" "}<span class="from"
      >({formatNumber(base!)}{suffix} <span class={value > base! ? "up" : "down"}>{formatSigned(value - base!)}{suffix}</span>)</span
    >{/if}</span
>

<style>
  .stat-value {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .from {
    color: var(--muted);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    font-weight: var(--weight-body);
  }

  .up {
    color: var(--good);
  }

  .down {
    color: var(--bad);
  }
</style>
