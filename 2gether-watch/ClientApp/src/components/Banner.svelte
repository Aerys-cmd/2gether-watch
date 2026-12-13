<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import type { RoomStatus } from "../lib/room/room.svelte";
  import { rise } from "../lib/ui/motion";

  let { status, onRetry, onResync, noCall = [] }:
    { status: RoomStatus; onRetry: () => void; onResync: () => void; noCall?: string[] } = $props();
  // "Got it" hides the no-call note until the list of people changes.
  let dismissed = $state("");
  const noCallKey = $derived(noCall.join("\n"));
</script>

{#if status.kind === "peer-reconnecting"}
  <div class="banner" in:rise={{ y: -10 }} role="status" data-testid="banner">
    <span class="ico warn spin"><Icon name="refresh" size={18} /></span>
    <span class="text">{t("banner.peerReconnecting", { names: status.names.join(", ") })} {status.names.length === 1 ? t("banner.othersFine") : ""}</span>
  </div>
{:else if status.kind === "reconnecting"}
  <div class="banner" in:rise={{ y: -10 }} role="status" data-testid="banner">
    <span class="ico warn spin"><Icon name="refresh" size={18} /></span>
    <span class="text">{t("banner.reconnecting")}</span>
  </div>
{:else if status.kind === "offline"}
  <div class="banner" in:rise={{ y: -10 }} role="alert" data-testid="banner">
    <span class="ico bad spin"><Icon name="refresh" size={18} /></span>
    <span class="text">{t("banner.offline", { n: status.attempt })}</span>
    <button class="btn small" onclick={onRetry}>{t("banner.retry")}</button>
  </div>
{:else if status.kind === "blocked"}
  <div class="banner" in:rise={{ y: -10 }} role="alert" data-testid="banner">
    <span class="ico warn"><Icon name="alert" size={18} /></span>
    <span class="text">{t("banner.blocked")}</span>
    <button class="btn small primary" onclick={onResync}>{t("banner.resync")}</button>
  </div>
{:else if noCall.length && noCallKey !== dismissed}
  <div class="banner" in:rise={{ y: -10 }} role="status" data-testid="banner-nocall">
    <span class="ico warn"><Icon name="camoff" size={18} /></span>
    <span class="text">{t("banner.noCall", { names: noCall.join(", ") })}</span>
    <button class="btn small" onclick={() => (dismissed = noCallKey)}>{t("banner.gotIt")}</button>
  </div>
{/if}

<style>
  .banner {
    display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 14px; min-height: 44px;
    border-radius: 12px; background: rgba(14, 13, 11, 0.92); border: 1px solid var(--line-2);
    font-size: 14px; max-width: min(560px, calc(100% - 24px)); pointer-events: auto;
  }
  .text { flex-grow: 1; }
  .ico { display: flex; }
  .warn { color: var(--warn); }
  .spin :global(svg) { animation: turn 1.6s linear infinite; }
  @keyframes turn { to { transform: rotate(360deg); } }
  .bad { color: var(--bad); }
</style>
