<script lang="ts">
  // The stage's own <video> with our subtitles over it, in a small always-on-top window (see
  // lib/ui/floatWindow.ts). The browser's plain picture-in-picture shows only the bare <video>, so
  // the subtitles would stay behind on the page. Mounted into that window's document; the Stage
  // moves the <video> itself in and out.
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import Subtitles from "./Subtitles.svelte";
  import type { SubtitleSize } from "../lib/player/subtitles";
  import type { Room } from "../lib/room/room.svelte";

  let { room, win, hasSubs, subsOn, subsSize, onPlay, onSeek, onSubs, onBack }:
    { room: Room; win: Window; hasSubs: boolean; subsOn: boolean; subsSize: SubtitleSize;
      onPlay: () => void; onSeek: (seconds: number) => void; onSubs: () => void; onBack: () => void } = $props();

  const sync = $derived(room.sync);
  // Like any floating video: the buttons are there while the pointer moves over it, or while paused.
  let near = $state(false);
  let timer = 0;
  function poke() {
    near = true;
    win.clearTimeout(timer);
    timer = win.setTimeout(() => (near = false), 2500);
  }
  const showBar = $derived(near || !sync.playing);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="vw" onpointermove={poke} onpointerleave={() => (near = false)} onfocusin={poke} onkeydown={poke} data-testid="video-window">
  <div class="host" data-video-host></div>
  {#if sync.status === "error"}
    <div class="msg" role="alert">{sync.error}</div>
  {:else if hasSubs && subsOn}
    <Subtitles {room} {win} size={subsSize} raised={showBar} phone />
  {/if}
  <div class="bar" class:visible={showBar}>
    <button class="b" disabled={!room.canControl} onclick={() => onSeek(-10)} aria-label={t("stage.back10")} title={t("stage.back10")} data-testid="vw-back">−10</button>
    <button class="b main" disabled={!room.canControl && !sync.blocked} onclick={onPlay}
      aria-label={sync.playing ? t("pause") : t("play")} title={sync.playing ? t("pause") : t("play")} data-testid="vw-play"><Icon name={sync.playing ? "pause" : "play"} size={20} /></button>
    <button class="b" disabled={!room.canControl} onclick={() => onSeek(10)} aria-label={t("stage.forward10")} title={t("stage.forward10")} data-testid="vw-forward">+10</button>
    {#if hasSubs}
      <button class="b" class:on={subsOn} aria-pressed={subsOn} onclick={onSubs} aria-label={t("subs.show")} title={t("subs.show")} data-testid="vw-subs"><Icon name="cc" size={18} /></button>
    {/if}
    <button class="b" onclick={onBack} aria-label={t("stage.exitPip")} title={t("stage.exitPip")} data-testid="vw-exit"><Icon name="pip" size={18} /></button>
  </div>
</div>

<style>
  .vw { position: relative; height: 100vh; overflow: hidden; background: #000; color: #fff; }
  .host { position: absolute; inset: 0; }
  .msg { position: absolute; inset: 0; display: grid; place-items: center; padding: 16px; text-align: center; font-size: 14px; }
  .bar {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 3; padding: 28px 8px 10px;
    display: flex; align-items: center; justify-content: center; gap: 8px;
    background: linear-gradient(transparent, rgba(0, 0, 0, 0.75)); opacity: 0; transition: opacity 0.2s;
  }
  .bar.visible, .bar:focus-within { opacity: 1; }
  .b {
    min-width: 38px; height: 38px; padding: 0 6px; border: 0; border-radius: 999px; background: rgba(20, 17, 14, 0.7); color: #fff;
    display: flex; align-items: center; justify-content: center; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .b:hover:not(:disabled) { background: rgba(60, 52, 42, 0.9); }
  .b:disabled { opacity: 0.45; cursor: default; }
  .b.main { min-width: 44px; height: 44px; }
  .b.on { color: var(--accent); }
</style>
