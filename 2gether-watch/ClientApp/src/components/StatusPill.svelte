<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import type { RoomStatus } from "../lib/room/room.svelte";
  import { fade } from "../lib/ui/motion";

  let { status, compact = false }: { status: RoomStatus; compact?: boolean } = $props();

  const view = $derived.by((): { label: string; tone: "ok" | "warn" | "bad" | "idle" } => {
    switch (status.kind) {
      case "connecting": return { label: t("status.connecting"), tone: "idle" };
      case "alone": return { label: t("status.connected"), tone: "ok" };
      case "ok": return { label: compact ? t("status.inSync", { n: status.watching }) : t("status.inSyncWatching", { n: status.watching }), tone: "ok" };
      case "peer-reconnecting": return { label: compact ? t("status.reconnecting") : t("status.reconnectingTo", { name: status.names[0] ?? "" }), tone: "warn" };
      case "reconnecting": return { label: t("status.reconnecting"), tone: "warn" };
      case "offline": return { label: t("status.offline"), tone: "bad" };
      case "blocked": return { label: t("status.outOfSync"), tone: "warn" };
      case "full": return { label: t("status.full"), tone: "bad" };
      case "kicked": return { label: t("status.removed"), tone: "bad" };
    }
  });
</script>

<div class="pill" class:compact role="status" aria-live="polite" data-testid="status" data-status={status.kind}>
  <span class="dot {view.tone}"></span>{#key view.label}<span class="label" in:fade={{ duration: 240 }}>{view.label}</span>{/key}
</div>

<style>
  .pill {
    display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text-2);
    padding: 6px 12px; border: 1px solid var(--line-2); border-radius: 999px; white-space: nowrap;
    max-width: 100%; overflow: hidden; text-overflow: ellipsis;
  }
  .label { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .compact { font-size: 12px; padding: 5px 10px; }
  .dot { transition: background-color var(--t-med); }
  .dot.ok { animation: settle 0.5s var(--ease-spring); }
  @keyframes settle { from { transform: scale(1.8); } }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; background: var(--muted); }
  .ok { background: var(--ok); }
  .warn { background: var(--warn); animation: pulse 1.4s ease-in-out infinite; }
  .bad { background: var(--bad); }
  @keyframes pulse { 50% { opacity: 0.35; } }
</style>
