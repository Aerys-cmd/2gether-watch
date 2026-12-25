<script lang="ts">
  import { cueTextAt, type SubtitleSize } from "../lib/player/subtitles";
  import type { Room } from "../lib/room/room.svelte";

  let { room, size = "m", raised = false, phone = false, win = window }:
    { room: Room; size?: SubtitleSize;
      /** The control bar is showing: sit above it. */
      raised?: boolean; phone?: boolean;
      /** The window they show in: a hidden tab gets no animation frames, a floating window does. */
      win?: Window } = $props();

  let text = $state("");

  // Cues change every second or two; a frame-accurate clock costs nothing and keeps lines tight.
  $effect(() => {
    const track = room.subtitles;
    if (!track) { text = ""; return; }
    let frame = 0;
    const step = () => {
      const p = room.engine.player;
      text = p && room.sync.source?.url === track.url ? cueTextAt(track.cues, p.currentTime() - (track.offset ?? 0)) : "";
      frame = win.requestAnimationFrame(step);
    };
    step();
    return () => win.cancelAnimationFrame(frame);
  });
</script>

<div class="subs size-{size}" class:raised class:phone aria-live="off" data-testid="subtitles">
  {#if text}
    {#each text.split("\n") as line, i (i)}<span class="line">{line}</span>{/each}
  {/if}
</div>

<style>
  .subs {
    position: absolute; left: 6%; right: 6%; bottom: 28px; z-index: 2; pointer-events: none;
    display: flex; flex-direction: column; align-items: center; gap: 0.12em; text-align: center;
    transition: bottom 0.25s var(--ease-out);
    --size: clamp(15px, 2.1vw, 34px);
  }
  .subs.raised { bottom: 92px; }
  .subs.phone { bottom: 14px; --size: clamp(13px, 3.9vw, 20px); }
  .subs.phone.raised { bottom: 86px; }
  .size-s { font-size: calc(var(--size) * 0.8); }
  .size-m { font-size: var(--size); }
  .size-l { font-size: calc(var(--size) * 1.3); }
  .line {
    max-width: 100%; padding: 0.06em 0.4em; border-radius: 0.2em; line-height: 1.3; font-weight: 600;
    color: #fff; background: rgba(0, 0, 0, 0.62); text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
    white-space: pre-wrap; overflow-wrap: anywhere;
  }
</style>
