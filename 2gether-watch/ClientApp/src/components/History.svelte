<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import { ago, type HistoryItem } from "../lib/player/history";
  import { flip, rise, fade } from "../lib/ui/motion";

  let { items, current = null, onPlay, onQueue = null, readonly = false }:
    { items: HistoryItem[]; current?: string | null; onPlay: (url: string) => void;
      /** The player is locked and I don't have control: just the list. */
      readonly?: boolean;
      /** Null while nothing plays: then "play" is the only sensible action. */
      onQueue?: ((url: string) => void) | null } = $props();

  // Re-render "5 min ago" now and then.
  let now = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(t);
  });

  const shown = $derived(items.filter(i => i.url !== current));
  const thumb = (url: string) => {
    const m = /[?&]v=([A-Za-z0-9_-]{11})/.exec(url);
    return m ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : null;
  };
</script>

{#if shown.length === 0}
  <p class="empty">{t("history.empty")}</p>
{:else}
  <ul class="history" data-testid="history">
    {#each shown as item (item.url)}
      {@const th = thumb(item.url)}
      <li animate:flip in:rise={{ y: -6 }} out:fade={{ duration: 140 }} data-testid="history-item">
        <div class="thumb">{#if th}<img src={th} alt="" loading="lazy" />{:else}<Icon name="film" size={18} />{/if}</div>
        <div class="meta">
          <span class="title" title={item.title}>{item.title}</span>
          <span class="when">{item.at ? ago(item.at, now) : t("history.earlier")}</span>
        </div>
        {#if !readonly}
        <div class="acts">
          <button aria-label={t("history.againLabel", { title: item.title })} title={t("history.again")} onclick={() => onPlay(item.url)} data-testid="history-play"><Icon name="play" size={14} /></button>
          {#if onQueue}
            <button aria-label={t("history.queueLabel", { title: item.title })} title={t("history.queue")} onclick={() => onQueue?.(item.url)} data-testid="history-queue"><Icon name="plus" size={15} /></button>
          {/if}
        </div>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .empty { margin: 0; font-size: 13px; color: var(--muted); line-height: 1.45; }
  .history { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  li { transition: background-color var(--t-fast); }
  li { position: relative; display: flex; align-items: center; gap: 8px; padding: 6px; border-radius: 10px; }
  li:hover { background: var(--raise); }
  .thumb { width: 64px; aspect-ratio: 16 / 9; border-radius: 6px; background: var(--raise); overflow: hidden; display: flex; align-items: center; justify-content: center; color: var(--muted); flex-shrink: 0; }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .meta { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .title { font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .when { font-size: 11px; color: var(--muted); }
  .acts { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); display: flex; padding: 2px; border-radius: 9px; background: var(--raise); box-shadow: -12px 0 12px var(--raise); opacity: 0; transition: opacity .12s; }
  li:hover .acts, li:focus-within .acts { opacity: 1; }
  .acts button { width: 28px; height: 28px; border: 0; border-radius: 7px; background: transparent; color: var(--text-2); display: flex; align-items: center; justify-content: center; }
  .acts button:hover { background: rgba(255, 255, 255, .08); color: var(--text); }
  @media (hover: none) { .acts { position: static; transform: none; box-shadow: none; background: transparent; opacity: 1; } }
</style>
