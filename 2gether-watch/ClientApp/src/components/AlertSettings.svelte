<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import type { TabAlerts } from "../lib/ui/alerts.svelte";

  let { alerts }: { alerts: TabAlerts } = $props();
</script>

<fieldset class="alerts" data-testid="alert-settings">
  <legend>{t("alerts.title")}</legend>
  <label>
    <input type="checkbox" checked={alerts.sound} onchange={e => alerts.setSound(e.currentTarget.checked, "mixer")} data-testid="alert-sound" />
    <span>{t("alerts.sound")}</span>
  </label>
  {#if alerts.permission !== "unsupported"}
    <label class:off={alerts.permission === "denied"}>
      <!-- Stays off when the browser says no, whatever was clicked. -->
      <input type="checkbox" checked={alerts.notify} disabled={alerts.permission === "denied"} data-testid="alert-notify"
        onchange={async e => { const box = e.currentTarget; await alerts.setNotify(box.checked, "mixer"); box.checked = alerts.notify; }} />
      <span>{t("alerts.notify")}{#if alerts.permission === "denied"}<small>{t("alerts.denied")}</small>{/if}</span>
    </label>
  {/if}
</fieldset>

<style>
  .alerts { margin: 6px 0 0; padding: 14px 0 0; border: 0; border-top: 1px solid var(--line); display: flex; flex-direction: column; min-width: 0; }
  legend { float: left; padding: 0 4px 4px; font-size: 13px; font-weight: 600; color: var(--text-2); }
  label { display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 0 4px; font-size: 14px; line-height: 1.4; cursor: pointer; }
  label.off { cursor: default; color: var(--text-2); }
  input { width: 20px; height: 20px; margin: 0; flex-shrink: 0; accent-color: var(--accent); }
  small { display: block; font-size: 12px; color: var(--muted); }
</style>
