<script lang="ts">
  let { open = $bindable(false), others, onLeave }: { open?: boolean; others: string[]; onLeave: () => void } = $props();
  let dialog: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  const keepWatching = $derived(
    others.length === 0 ? "" : others.length === 1 ? `${others[0]} keeps watching. ` : `${others.length} others keep watching. `,
  );
</script>

<dialog bind:this={dialog} onclose={() => (open = false)} aria-labelledby="leave-title">
  <h2 id="leave-title">Leave the room?</h2>
  <p>{keepWatching}You can come back with the same link.</p>
  <div class="actions">
    <!-- svelte-ignore a11y_autofocus -->
    <button class="btn" onclick={() => (open = false)} autofocus>Stay</button>
    <button class="btn leave" onclick={onLeave} data-testid="confirm-leave">Leave</button>
  </div>
</dialog>

<style>
  dialog {
    width: min(340px, calc(100vw - 32px)); padding: 20px; border-radius: 14px; background: var(--raise);
    border: 1px solid var(--line-2); color: var(--text); display: none; flex-direction: column; gap: 12px;
  }
  dialog[open] { display: flex; }
  dialog::backdrop { background: rgba(0, 0, 0, 0.6); }
  h2 { margin: 0; font-size: 17px; font-weight: 600; }
  p { margin: 0; font-size: 14px; line-height: 1.45; color: var(--text-2); }
  .actions { display: flex; gap: 8px; justify-content: flex-end; }
  .leave { border: 0; background: #5a1f1a; color: #ffd9d2; font-weight: 600; }
  .leave:hover { background: #6e2620; }
</style>
