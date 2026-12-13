<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  let { open = $bindable(false), others, onLeave }: { open?: boolean; others: string[]; onLeave: () => void } = $props();
  let dialog: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  const keepWatching = $derived(
    others.length === 0 ? "" : others.length === 1 ? t("leaveDialog.one", { name: others[0]! }) : t("leaveDialog.many", { n: others.length }),
  );
</script>

<dialog bind:this={dialog} onclose={() => (open = false)} aria-labelledby="leave-title">
  <h2 id="leave-title">{t("leaveDialog.title")}</h2>
  <p>{keepWatching}{t("leaveDialog.back")}</p>
  <div class="actions">
    <!-- svelte-ignore a11y_autofocus -->
    <button class="btn" onclick={() => (open = false)} autofocus>{t("leaveDialog.stay")}</button>
    <button class="btn leave" onclick={onLeave} data-testid="confirm-leave">{t("leave")}</button>
  </div>
</dialog>

<style>
  dialog {
    width: min(340px, calc(100vw - 32px)); padding: 20px; border-radius: 14px; background: var(--raise);
    border: 1px solid var(--line-2); color: var(--text); display: none; flex-direction: column; gap: 12px;
  }
  dialog[open] { display: flex; }
  dialog::backdrop { background: rgba(0, 0, 0, 0.6); }
  dialog[open] { animation: card-in 0.24s var(--ease-out); }
  dialog[open]::backdrop { animation: fade-in 0.2s ease-out; }
  @keyframes card-in { from { opacity: 0; transform: translateY(8px) scale(0.96); } }
  h2 { margin: 0; font-size: 17px; font-weight: 600; }
  p { margin: 0; font-size: 14px; line-height: 1.45; color: var(--text-2); }
  .actions { display: flex; gap: 8px; justify-content: flex-end; }
  .leave { border: 0; background: #5a1f1a; color: #ffd9d2; font-weight: 600; }
  .leave:hover { background: #6e2620; }
</style>
