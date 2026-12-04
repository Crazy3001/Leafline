<script lang="ts">
  // A level range on a FilterLine: lowest and highest, either left empty.
  let {
    label = "Level",
    min,
    max,
    onmin,
    onmax,
  }: {
    label?: string;
    min: number | null;
    max: number | null;
    onmin: (level: number | null) => void;
    onmax: (level: number | null) => void;
  } = $props();

  const number = (value: string) => (value === "" ? null : Math.max(0, Math.floor(Number(value) || 0)));
</script>

<span class="pill" class:set={min != null || max != null}>
  <span class="what">{label}</span>
  <input class="tabular" type="number" min="0" placeholder="any" aria-label="Lowest {label.toLowerCase()}" value={min ?? ""} oninput={(e) => onmin(number(e.currentTarget.value))} />
  <span class="what">to</span>
  <input class="tabular" type="number" min="0" placeholder="any" aria-label="Highest {label.toLowerCase()}" value={max ?? ""} oninput={(e) => onmax(number(e.currentTarget.value))} />
</span>

<style>
  .what {
    color: var(--faint);
  }

  input {
    width: 34px;
    border: 0;
    outline: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: var(--weight-strong);
    text-align: center;
    appearance: textfield;
  }

  input::-webkit-inner-spin-button {
    display: none;
  }
</style>
