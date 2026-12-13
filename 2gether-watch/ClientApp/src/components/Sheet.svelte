<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";
  import { reducedMotion } from "../lib/ui/motion";

  let { open = $bindable(false), title, children }: { open?: boolean; title: string; children: Snippet } = $props();
  let dialog: HTMLDialogElement | undefined = $state();

  // Content stays while the sheet slides away, then goes.
  let shown = $state(false);
  let closing = false;
  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) { shown = true; dialog.showModal(); }
    else if (!open && dialog.open && !closing) void closeSoftly(dialog);
  });

  async function closeSoftly(d: HTMLDialogElement) {
    if (!reducedMotion() && d.animate) {
      closing = true;
      const wide = matchMedia("(min-width: 900px)").matches;
      const out = wide ? [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(6px) scale(0.98)" }]
        : [{ transform: "none" }, { transform: "translateY(100%)" }];
      await d.animate(out, { duration: wide ? 140 : 200, easing: "cubic-bezier(0.4, 0, 1, 1)" }).finished.catch(() => {});
      closing = false;
      if (open) return; // reopened meanwhile
    }
    d.close();
  }
</script>

<dialog bind:this={dialog} onclose={() => { open = false; shown = false; }} aria-label={title}
  onclick={e => { if (e.target === dialog) open = false; }}>
  <div class="inner">
    <div class="head"><h2>{title}</h2><button class="x" aria-label={t("close")} onclick={() => (open = false)}><Icon name="x" /></button></div>
    {#if open || shown}{@render children()}{/if}
  </div>
</dialog>

<style>
  dialog {
    margin: auto 0 0; width: 100%; max-width: 100%; padding: 0; border: 0; border-top: 1px solid var(--line-2);
    border-radius: 18px 18px 0 0; background: var(--raise); color: var(--text);
    max-height: 100dvh; overflow-y: auto; overscroll-behavior: contain;
  }
  /* Wide screens get a centred card instead of a bottom sheet. */
  @media (min-width: 900px) {
    dialog { margin: auto; width: 460px; max-height: calc(100dvh - 32px); border: 1px solid var(--line-2); border-radius: 14px; }
  }
  dialog::backdrop { background: rgba(0, 0, 0, 0.6); }
  dialog[open] { animation: sheet-up 0.32s var(--ease-out); }
  dialog[open]::backdrop { animation: fade-in 0.24s ease-out; }
  @keyframes sheet-up { from { transform: translateY(100%); } }
  @keyframes card-in { from { opacity: 0; transform: translateY(10px) scale(0.97); } }
  @media (min-width: 900px) { dialog[open] { animation: card-in 0.26s var(--ease-out); } }
  .inner { padding: 8px 16px calc(16px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 12px; }
  .head { display: flex; align-items: center; justify-content: space-between; }
  h2 { margin: 0; font-size: 16px; font-weight: 600; }
  .x { width: 44px; height: 44px; border: 0; background: transparent; display: flex; align-items: center; justify-content: center; }
</style>
