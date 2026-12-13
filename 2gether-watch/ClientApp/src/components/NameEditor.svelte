<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  let { name, onSave, label = t("name.label"), autofocus = false, placeholder = "", saveLabel = t("name.save") }:
    { name: string; onSave: (n: string) => void; label?: string; autofocus?: boolean; placeholder?: string; saveLabel?: string } = $props();
  // svelte-ignore state_referenced_locally
  let value = $state(name);
</script>

<form class="name" onsubmit={e => { e.preventDefault(); onSave(value); }}>
  <label for="name-input">{label}</label>
  <div class="row">
    <!-- svelte-ignore a11y_autofocus -->
    <input id="name-input" class="field" bind:value maxlength="32" autocomplete="nickname" {placeholder} {autofocus} data-testid="name-input" />
    <button class="btn raised" type="submit" data-testid="name-save">{saveLabel}</button>
  </div>
</form>

<style>
  .name { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--muted); }
  .row { display: flex; gap: 8px; }
  .row .field { flex-grow: 1; font-size: 16px; }
</style>
