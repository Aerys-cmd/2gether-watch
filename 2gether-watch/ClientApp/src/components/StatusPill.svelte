<script lang="ts">
  import type { RoomStatus } from "../lib/room/room.svelte";

  let { status, compact = false }: { status: RoomStatus; compact?: boolean } = $props();

  const view = $derived.by((): { label: string; tone: "ok" | "warn" | "bad" | "idle" } => {
    switch (status.kind) {
      case "connecting": return { label: "Connecting…", tone: "idle" };
      case "alone": return { label: "Connected", tone: "ok" };
      case "ok": return { label: compact ? `In sync · ${status.watching}` : `In sync · ${status.watching} watching`, tone: "ok" };
      case "peer-reconnecting": return { label: compact ? "Reconnecting…" : `Reconnecting to ${status.names[0]}…`, tone: "warn" };
      case "reconnecting": return { label: "Reconnecting…", tone: "warn" };
      case "offline": return { label: "Offline", tone: "bad" };
      case "blocked": return { label: "Out of sync", tone: "warn" };
      case "full": return { label: "Room full", tone: "bad" };
      case "kicked": return { label: "Removed", tone: "bad" };
    }
  });
</script>

<div class="pill" class:compact role="status" aria-live="polite" data-testid="status" data-status={status.kind}>
  <span class="dot {view.tone}"></span>{view.label}
</div>

<style>
  .pill {
    display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text-2);
    padding: 6px 12px; border: 1px solid var(--line-2); border-radius: 999px; white-space: nowrap;
    max-width: 100%; overflow: hidden; text-overflow: ellipsis;
  }
  .compact { font-size: 12px; padding: 5px 10px; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; background: var(--muted); }
  .ok { background: var(--ok); }
  .warn { background: var(--warn); animation: pulse 1.4s ease-in-out infinite; }
  .bad { background: var(--bad); }
  @keyframes pulse { 50% { opacity: 0.35; } }
</style>
