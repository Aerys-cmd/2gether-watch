<script lang="ts">
  let { name, onSave }: { name: string; onSave: (n: string) => void } = $props();
  // svelte-ignore state_referenced_locally
  let value = $state(name);
</script>

<form class="name" onsubmit={e => { e.preventDefault(); onSave(value); }}>
  <label for="name-input">Your name</label>
  <div class="row">
    <input id="name-input" class="field" bind:value maxlength="32" autocomplete="nickname" data-testid="name-input" />
    <button class="btn raised" type="submit">Save</button>
  </div>
</form>

<style>
  .name { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--muted); }
  .row { display: flex; gap: 8px; }
  .row .field { flex-grow: 1; font-size: 16px; }
</style>
