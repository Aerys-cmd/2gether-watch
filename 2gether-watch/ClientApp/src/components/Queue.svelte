<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import type { QueueItem } from "../lib/player/queue";
  import { flip, rise, fade } from "../lib/ui/motion";

  let { items, me = "", onPlay, onRemove, onMove, onVote = () => {}, readonly = false }:
    { items: QueueItem[]; me?: string; onPlay: (id: string) => void; onRemove: (id: string) => void; onMove: (id: string, to: number) => void;
      /** Vote for an item to play sooner, or take my vote back. */
      onVote?: (id: string, on: boolean) => void;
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
      {@const votes = item.votes?.length ?? 0}
      {@const mine = !!me && !!item.votes?.includes(me)}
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
          <button class="vote" class:on={mine} aria-pressed={mine} onclick={() => onVote(item.id, !mine)}
            aria-label={`${mine ? t("queue.unvoteLabel", { title: item.title }) : t("queue.voteLabel", { title: item.title })} (${t("queue.votes", { n: votes })})`}
            title={mine ? t("queue.unvote") : t("queue.vote")} data-testid="queue-vote">
            <Icon name="up" size={14} />{#if votes}<span data-testid="queue-votes">{votes}</span>{/if}
          </button>
        {:else if votes}
          <span class="vote static" title={t("queue.votes", { n: votes })} data-testid="queue-votes">
            <Icon name="up" size={14} /><span>{votes}</span>
          </span>
        {/if}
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
  /* The vote stays visible (its count matters even when the row isn't hovered). */
  .vote { flex-shrink: 0; height: 26px; width: 44px; padding: 0; display: inline-flex; align-items: center; justify-content: center; gap: 3px;
    border: 1px solid var(--line-2); border-radius: 999px; background: transparent; color: var(--text-2);
    font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; transition: background-color var(--t-fast), color var(--t-fast), border-color var(--t-fast); }
  button.vote:hover { background: rgba(255, 255, 255, .08); color: var(--text); }
  .vote.on { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  button.vote.on:hover { background: var(--accent); filter: brightness(1.08); }
  .vote.static { border-color: transparent; color: var(--muted); }
  /* The hover actions open to the left of the vote, so it stays clickable. */
  .vote ~ .acts { right: 52px; }
  @media (pointer: coarse) { .vote { height: 34px; } }
  .acts .up :global(svg) { transform: rotate(180deg); }
  /* Touch: no hover, so the actions get their own line under the title (the title keeps its width). */
  @media (hover: none) {
    li { flex-wrap: wrap; row-gap: 0; }
    .meta { flex: 1 1 0; }
    .acts { position: static; transform: none; box-shadow: none; background: transparent; opacity: 1; order: 5; flex-basis: 100%; justify-content: flex-end; }
  }
  @media (pointer: coarse) { .acts button { width: 36px; height: 36px; } }
</style>
