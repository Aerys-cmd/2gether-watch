<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import { pipSupported } from "../lib/player/pip";
  import { SHORTCUT_GROUPS } from "../lib/ui/shortcuts";

  const pip = pipSupported();
</script>

<div class="groups" data-testid="shortcuts">
  {#each SHORTCUT_GROUPS as g (g.title)}
    <section>
      <h3>{t(g.title)}</h3>
      <dl>
        {#each g.rows.filter(r => pip || r.id !== "pip") as r (r.id)}
          <div class="row">
            <dt>{t(r.label)}</dt>
            <dd>{#each r.keys as k (k)}<kbd>{k === "space" ? t("keys.space") : k}</kbd>{/each}</dd>
          </div>
        {/each}
      </dl>
    </section>
  {/each}
</div>

<style>
  .groups { display: flex; flex-direction: column; gap: 16px; }
  h3 { margin: 0 0 4px; font-size: 13px; font-weight: 600; color: var(--text-2); }
  dl { margin: 0; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 6px 0; border-bottom: 1px solid var(--line); }
  .row:last-child { border-bottom: 0; }
  dt { font-size: 14px; }
  dd { margin: 0; display: flex; gap: 6px; flex-shrink: 0; }
  kbd {
    min-width: 28px; padding: 3px 8px; border: 1px solid var(--line-2); border-radius: 6px; background: var(--surface);
    font: inherit; font-size: 13px; line-height: 1.4; text-align: center;
  }
</style>
