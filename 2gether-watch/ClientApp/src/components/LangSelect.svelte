<script lang="ts">
  import Icon from "./Icon.svelte";
  import { currentLang, isLang, LANG_NAMES, LANGS, setLang, t } from "../lib/i18n/index.svelte";
  import { track } from "../lib/room/analytics";

  /** Room UI language. A native select: keyboard, screen readers and phones handle it well. */
  let { wide = false }: { wide?: boolean } = $props();

  function change(e: Event) {
    const v = (e.currentTarget as HTMLSelectElement).value;
    if (!isLang(v) || v === currentLang()) return;
    const from = currentLang();
    setLang(v);
    track("language_changed", { from, to: v, where: "room" });
  }
</script>

<label class="lang" class:wide title={t("language")}>
  <Icon name="globe" size={16} />
  <span class="sr-only">{t("language")}</span>
  <select value={currentLang()} onchange={change} data-testid="lang-select">
    {#each LANGS as l (l)}
      <option value={l} lang={l}>{wide ? LANG_NAMES[l] : l.toUpperCase()}</option>
    {/each}
  </select>
</label>

<style>
  .lang { position: relative; display: inline-flex; align-items: center; gap: 6px; height: 40px; padding: 0 10px; border-radius: 10px; color: var(--text-2); border: 1px solid transparent; cursor: pointer; }
  .lang:hover, .lang:focus-within { color: var(--text); border-color: var(--line); }
  select { appearance: none; border: 0; background: transparent; color: inherit; font: inherit; font-size: 13px; font-weight: 600; letter-spacing: .02em; cursor: pointer; padding: 0; }
  select:focus-visible { outline: none; }
  .lang:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
  option { color: #111; }
  .wide { width: 100%; height: 48px; border-color: var(--line); background: var(--raise); border-color: var(--line-2); }
  .wide select { flex: 1; font-size: 15px; font-weight: 500; }
</style>
