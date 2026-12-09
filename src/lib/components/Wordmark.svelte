<!-- The name as Leafline's logo writes it: a small leaf in place of the dot of the i. Screen readers
     and search get the plain word. -->
<span class="wordmark">
  <span class="plain">Leafline</span>
  <span aria-hidden="true"
    >Leafl<span class="i"
      >ı<svg viewBox="0 -29 33 30"><path d="M0 0C0-18 13-28 32-27C32-8 19 2 0 0Z" fill="#4fbf73" /></svg></span
    >ne</span
  >
</span>

<style>
  .wordmark {
    font-family: "Fredoka", var(--font-display);
    font-weight: 600;
    line-height: 1.1;
    white-space: nowrap;
  }

  .plain {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  .i {
    position: relative;
    display: inline-block;
  }

  svg {
    position: absolute;
    left: 0;
    top: 0.04em;
    width: 0.31em;
    height: 0.28em;
  }
</style>
