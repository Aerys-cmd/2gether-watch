<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import { PICKS, type Pick } from "../lib/player/picks";

  // No thumbnails: nothing is asked of YouTube until someone picks a video (see the Privacy page).
  let { onPick, row = false }:
    { onPick: (p: Pick) => void;
      /** One line that scrolls sideways, for the phone room. */
      row?: boolean } = $props();
</script>

<div class="picks" class:row role="group" aria-label={t("picks.title")} data-testid="picks">
  <span class="label">{t("picks.title")}</span>
  <div class="list">
    {#each PICKS as p (p.id)}
      <button type="button" onclick={() => onPick(p)} data-testid="pick">
        <span class="art" aria-hidden="true">{p.emoji}</span>
        <span class="meta">
          <span class="title" title={p.title}>{p.title}</span>
          <span class="sub">{t(p.kind)} · {t("picks.minutes", { n: p.minutes })}</span>
        </span>
      </button>
    {/each}
  </div>
</div>

<style>
  .picks { display: flex; flex-direction: column; gap: 8px; width: 100%; min-width: 0; text-align: left; }
  .label { font-size: 13px; color: var(--muted); }
  .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 8px; }
  button {
    display: flex; align-items: center; gap: 10px; min-width: 0; min-height: 52px; padding: 6px 10px 6px 6px; text-align: left;
    border: 1px solid var(--line-2); border-radius: var(--radius); background: var(--raise);
    transition: background-color var(--t-fast), border-color var(--t-fast), transform var(--t-fast) var(--ease-out);
  }
  button:hover { border-color: var(--accent); }
  button:active { transform: scale(0.97); }
  .art { width: 38px; height: 38px; flex-shrink: 0; border-radius: 7px; background: var(--line); display: flex; align-items: center; justify-content: center; font-size: 20px; }
  .meta { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .title { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { font-size: 12px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row .list { display: flex; overflow-x: auto; scrollbar-width: none; margin: 0 -16px; padding: 0 16px; scroll-padding: 0 16px; }
  .row button { flex: 0 0 auto; max-width: 210px; }
</style>
