<script lang="ts">
  // The people in the room in a small always-on-top window (see lib/ui/floatWindow.ts), with the
  // buttons you'd otherwise go back to the tab for. Mounted into that window's document.
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import Tile from "./Tile.svelte";
  import { fitTiles } from "../lib/ui/layout";
  import type { Room } from "../lib/room/room.svelte";

  let { room, win }: { room: Room; win: Window } = $props();

  const BAR = 52, PAD = 8, GAP = 6;
  // The window's own resize event: a ResizeObserver made by the room's page sleeps while that tab is hidden.
  let size = $state({ w: 0, h: 0 });
  $effect(() => {
    const read = () => (size = { w: win.innerWidth, h: win.innerHeight });
    read();
    win.addEventListener("resize", read);
    return () => win.removeEventListener("resize", read);
  });
  const fit = $derived(fitTiles(room.peers.length + 1, size.w - 2 * PAD, size.h - BAR - 2 * PAD, GAP));

  const sync = $derived(room.sync);
  function togglePlay() {
    if (sync.blocked) room.engine.unblock();
    else if (sync.playing) room.pause();
    else room.play();
  }
</script>

<div class="pw" data-testid="people-window">
  <div class="tiles" style:grid-template-columns="repeat({fit.cols}, {fit.width}px)">
    <Tile name={room.name} self owner={room.isOwner} camera={room.local.tracks.camera} mic={room.local.mic} />
    {#each room.peers as p (p.id)}
      <Tile name={p.name} owner={room.isPeerOwner(p.id)} camera={p.tracks.camera && p.camera ? p.tracks.camera : null} mic={p.mic} reconnecting={p.ghost || p.link === "reconnecting"} />
    {/each}
  </div>
  <div class="bar">
    <button class="b" class:off={!room.local.mic} aria-pressed={room.local.mic} onclick={() => room.toggleMic()}
      aria-label={room.local.mic ? t("mic.off") : t("mic.on")} title={room.local.mic ? t("mic.off") : t("mic.on")} data-testid="pw-mic"><Icon name={room.local.mic ? "mic" : "micoff"} size={18} /></button>
    <button class="b" class:off={!room.local.camera} aria-pressed={room.local.camera} onclick={() => room.toggleCamera()}
      aria-label={room.local.camera ? t("camera.off") : t("camera.on")} title={room.local.camera ? t("camera.off") : t("camera.on")} data-testid="pw-camera"><Icon name={room.local.camera ? "cam" : "camoff"} size={18} /></button>
    {#if sync.source}
      <button class="b" disabled={!room.canControl} onclick={togglePlay}
        aria-label={sync.playing ? t("pause") : t("play")} title={sync.playing ? t("pause") : t("play")} data-testid="pw-play"><Icon name={sync.playing ? "pause" : "play"} size={18} /></button>
    {/if}
  </div>
</div>

<style>
  .pw { height: 100vh; display: flex; flex-direction: column; background: var(--bg); color: var(--text); }
  .tiles { flex: 1 1 0; min-height: 0; overflow-y: auto; padding: 8px; display: grid; gap: 6px; justify-content: center; align-content: safe center; }
  .bar { height: 52px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; gap: 10px; border-top: 1px solid var(--line); }
  .b {
    width: 38px; height: 38px; border-radius: 50%; border: 1px solid var(--line-2); background: var(--raise);
    display: flex; align-items: center; justify-content: center; transition: background-color var(--t-fast);
  }
  .b:hover:not(:disabled) { background: #2a251e; }
  .b.off { background: var(--off-bg); color: var(--off-fg); border-color: var(--off-line); }
</style>
