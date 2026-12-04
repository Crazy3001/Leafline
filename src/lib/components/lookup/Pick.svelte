<script lang="ts">
  // One filter on a FilterLine: its name and the choice, as a pill that opens the list.
  type Option = string | { id: string; label: string };

  let {
    label,
    value,
    options = [],
    groups = [],
    any = "Any",
    quiet = false,
    onchange,
  }: {
    label: string;
    value: string | null;
    options?: Option[];
    /** Further choices under headings of their own. */
    groups?: { label: string; options: Option[] }[];
    /** What no choice is called, or null where one is always made. */
    any?: string | null;
    /** A sort or a view, which is always set and so never lights up. */
    quiet?: boolean;
    onchange: (value: string | null) => void;
  } = $props();

  const id = (o: Option) => (typeof o === "string" ? o : o.id);
  const text = (o: Option) => (typeof o === "string" ? o : o.label);
</script>

<label class="pill" class:set={!quiet && value != null && value !== ""}>
  <span class="what">{label}</span>
  <select aria-label={label} value={value ?? ""} onchange={(e) => onchange(e.currentTarget.value || null)}>
    {#if any != null}<option value="">{any}</option>{/if}
    {#each options as option (id(option))}<option value={id(option)}>{text(option)}</option>{/each}
    {#each groups as group (group.label)}
      {#if group.options.length}
        <optgroup label={group.label}>
          {#each group.options as option (id(option))}<option value={id(option)}>{text(option)}</option>{/each}
        </optgroup>
      {/if}
    {/each}
  </select>
</label>

<style>
  .what {
    color: var(--faint);
  }

  select {
    field-sizing: content;
    max-width: 180px;
    border: 0;
    outline: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: var(--weight-strong);
    cursor: pointer;
  }

  option,
  optgroup {
    background: var(--surface);
    color: var(--text);
    font-weight: var(--weight-body);
  }
</style>
