<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import type { ChatItem } from "../lib/room/room.svelte";
  import { isLikelyVideo, splitLinks } from "../lib/chat/links";
  import type { VideoSource } from "../lib/player/source";
  import { rise } from "../lib/ui/motion";

  let { items, onSend, alone = false, colorOf, onPlayLink = null, onQueueLink = null, heading = true }:
    { items: ChatItem[]; onSend: (text: string) => void; alone?: boolean; colorOf: (from: string) => string;
      /** Offered next to video links in messages ("watch this" without copy-pasting). */
      onPlayLink?: ((s: VideoSource) => void) | null; onQueueLink?: ((s: VideoSource) => void) | null; heading?: boolean } = $props();

  let text = $state("");
  let list: HTMLElement | undefined = $state();
  let stick = true;

  const fmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

  $effect.pre(() => {
    void items.length;
    if (list) stick = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  });
  $effect(() => {
    void items.length;
    if (list && stick) list.scrollTop = list.scrollHeight;
  });

  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    onSend(text);
    text = "";
  }
</script>

<div class="chat">
  {#if heading}<h2 class="title">{t("chat")}</h2>{/if}
  <div class="list" bind:this={list} aria-live="polite" data-testid="chat-list">
    {#if items.length === 0}
      <p class="empty">{alone ? t("chat.emptyAlone") : t("chat.empty")}</p>
    {/if}
    {#each items as item (item.id)}
      {#if item.kind === "system"}
        <div class="sys" in:rise={{ y: 6 }}>{item.text} · {fmt.format(item.ts)}</div>
      {:else}
        <div class="msg" class:mine={item.from === "self"} in:rise={{ y: 10, x: item.from === "self" ? 0 : -6 }}>
          <div class="meta"><span class="who" style:color={colorOf(item.from)}>{item.from === "self" ? t("you") : item.name}</span><span class="time">{fmt.format(item.ts)}</span></div>
          <div class="text">{#each splitLinks(item.text) as part, k (k)}{#if part.kind === "text"}{part.text}{:else}<a href={part.href} target="_blank" rel="noopener noreferrer nofollow ugc">{part.text}</a>{#if part.video && isLikelyVideo(part.video) && (onPlayLink || onQueueLink)}{@const v = part.video}<span class="linkacts">{#if onPlayLink}<button type="button" onclick={() => onPlayLink?.(v)} data-testid="chat-play"><Icon name="play" size={11} />{t("chat.play")}</button>{/if}{#if onQueueLink}<button type="button" onclick={() => onQueueLink?.(v)} data-testid="chat-queue"><Icon name="plus" size={12} />{t("chat.queue")}</button>{/if}</span>{/if}{/if}{/each}</div>
        </div>
      {/if}
    {/each}
  </div>
  <form class="compose" onsubmit={submit}>
    <label class="sr-only" for="chat-input">{t("chat.message")}</label>
    <input id="chat-input" class="field" placeholder={t("chat.placeholder")} bind:value={text} maxlength="2000" autocomplete="off" enterkeyhint="send" data-testid="chat-input" />
    <button class="send" type="submit" aria-label={t("chat.send")} disabled={!text.trim()}><Icon name="send" size={18} /></button>
  </form>
</div>

<style>
  .chat { display: flex; flex-direction: column; gap: 12px; min-height: 0; height: 100%; }
  .title { margin: 0; font-size: 13px; font-weight: 600; color: var(--muted); }
  .list { flex-grow: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; overscroll-behavior: contain; }
  .empty { margin: 0; font-size: 14px; line-height: 1.5; color: var(--muted); }
  .sys { font-size: 13px; color: var(--muted); }
  .msg { display: flex; flex-direction: column; gap: 2px; }
  .meta { display: flex; gap: 8px; align-items: baseline; }
  .who { font-size: 12px; font-weight: 600; }
  .time { font-size: 11px; color: var(--muted); }
  .text { font-size: 14px; line-height: 1.45; overflow-wrap: anywhere; white-space: pre-wrap; }
  .text a { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
  .linkacts { display: inline-flex; gap: 4px; margin-left: 6px; vertical-align: 1px; }
  .linkacts button {
    display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border-radius: 999px; border: 1px solid var(--line-2, var(--line));
    background: var(--raise); color: var(--text); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap;
  }
  .linkacts button { transition: border-color var(--t-fast), transform var(--t-fast) var(--ease-out); }
  .linkacts button:hover { border-color: var(--accent); }
  .linkacts button:active { transform: scale(0.95); }
  .compose { display: flex; gap: 8px; flex-shrink: 0; }
  .compose .field { flex-grow: 1; }
  .send:not(:disabled) { background: var(--accent); color: var(--accent-ink); }
  .send:active:not(:disabled) { transform: scale(0.92); }
  .send:not(:disabled) :global(svg) { animation: send-ready 0.28s var(--ease-spring); }
  @keyframes send-ready { from { transform: translateX(-4px) scale(0.8); } }
  .send {
    transition: background-color var(--t-fast), color var(--t-fast), transform var(--t-fast) var(--ease-out);
    width: 44px; height: 44px; border-radius: var(--radius); border: 0; background: var(--raise); color: var(--accent);
    display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  }
  @media (max-width: 899px) {
    .title { display: none; }
    .text { font-size: 15px; }
    .compose .field, .send { height: 48px; }
    .send { width: 48px; border-radius: 12px; }
    .compose .field { border-radius: 12px; font-size: 16px; } /* 16px stops iOS zooming on focus */
  }
</style>
