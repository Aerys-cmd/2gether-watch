<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import type { QueueItem } from "../lib/player/queue";
  import { flip, rise, fade } from "../lib/ui/motion";

  let { items, onPlay, onRemove, onMove, readonly = false }:
    { items: QueueItem[]; onPlay: (id: string) => void; onRemove: (id: string) => void; onMove: (id: string, to: number) => void;
      /** The room is locked and I don't have control: show the list without its buttons. */
      readonly?: boolean } = $props();

  const thumb = (url: string) => {
    const m = /[?&]v=([A-Za-z0-9_-]{11})/.exec(url);
    return m ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : null;
  };

  // Drag to reorder with the mouse; the arrow buttons do the same for keyboards and touch.
  let dragging: string | null = $state(null);
  let over: number | null = $state(null);
  function drop(to: number) {
    if (dragging) onMove(dragging, to);
    dragging = null; over = null;
  }
</script>

{#if items.length === 0}
  <p class="empty">{t("queue.empty")}</p>
{:else}
  <ol class="queue" data-testid="queue">
    {#each items as item, i (item.id)}
      {@const th = thumb(item.url)}
      <li animate:flip in:rise={{ y: 0, x: 12 }} out:fade={{ duration: 140 }} class:dragging={dragging === item.id} class:over={over === i && dragging !== item.id} draggable={!readonly}
        ondragstart={e => { dragging = item.id; e.dataTransfer?.setData("text/plain", item.id); }}
        ondragover={e => { e.preventDefault(); over = i; }} ondragleave={() => { if (over === i) over = null; }}
        ondrop={e => { e.preventDefault(); drop(i); }} ondragend={() => { dragging = null; over = null; }}
        data-testid="queue-item">
        <span class="n">{i + 1}</span>
        <div class="thumb">{#if th}<img src={th} alt="" loading="lazy" />{:else}<Icon name="film" size={18} />{/if}</div>
        <div class="meta">
          <span class="title" title={item.title}>{item.title}</span>
          <span class="by">{t("queue.addedBy", { name: item.by })}</span>
        </div>
        {#if !readonly}
        <div class="acts">
          <button aria-label={t("queue.playNowLabel", { title: item.title })} title={t("queue.playNow")} onclick={() => onPlay(item.id)} data-testid="queue-play"><Icon name="play" size={14} /></button>
          <button class="up" aria-label={t("queue.up")} title={t("queue.up")} disabled={i === 0} onclick={() => onMove(item.id, i - 1)}><Icon name="chevron" size={15} /></button>
          <button aria-label={t("queue.down")} title={t("queue.down")} disabled={i === items.length - 1} onclick={() => onMove(item.id, i + 1)}><Icon name="chevron" size={15} /></button>
          <button aria-label={t("queue.removeLabel", { title: item.title })} title={t("queue.remove")} onclick={() => onRemove(item.id)} data-testid="queue-remove"><Icon name="x" size={15} /></button>
        </div>
        {/if}
      </li>
    {/each}
  </ol>
{/if}

<style>
  .empty { margin: 0; font-size: 13px; color: var(--muted); line-height: 1.45; }
  .queue { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  li { transition: background-color var(--t-fast), border-color var(--t-fast), opacity var(--t-fast); }
  li { position: relative; display: flex; align-items: center; gap: 8px; padding: 6px; border-radius: 10px; cursor: grab; border: 1px solid transparent; }
  li:hover { background: var(--raise); }
  li.dragging { opacity: .4; }
  li.over { border-color: var(--accent); }
  .n { width: 16px; text-align: center; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; flex-shrink: 0; }
  .thumb { width: 64px; aspect-ratio: 16 / 9; border-radius: 6px; background: var(--raise); overflow: hidden; display: flex; align-items: center; justify-content: center; color: var(--muted); flex-shrink: 0; }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .meta { flex-grow: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .title { font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .by { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  /* Actions float over the end of the row on hover/focus, so titles get the full width otherwise. */
  .acts { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); display: flex; padding: 2px; border-radius: 9px; background: var(--raise); box-shadow: -12px 0 12px var(--raise); opacity: 0; transition: opacity .12s; }
  li:hover .acts, li:focus-within .acts { opacity: 1; }
  .acts button { transition: background-color var(--t-fast), color var(--t-fast); }
  .acts button { width: 28px; height: 28px; border: 0; border-radius: 7px; background: transparent; color: var(--text-2); display: flex; align-items: center; justify-content: center; }
  .acts button:hover:not(:disabled) { background: rgba(255, 255, 255, .08); color: var(--text); }
  .acts button:disabled { opacity: .3; }
  .acts .up :global(svg) { transform: rotate(180deg); }
  @media (hover: none) { .acts { position: static; transform: none; box-shadow: none; background: transparent; opacity: 1; } }
  @media (pointer: coarse) { .acts button { width: 36px; height: 36px; } }
</style>
