<script lang="ts">
  import Icon from "./Icon.svelte";
  import TrackVideo from "./TrackVideo.svelte";
  import { colorsFor } from "../lib/room/colors";

  let { name, self = false, camera = null, mic = true, reconnecting = false, size = "desktop" }:
    { name: string; self?: boolean; camera?: MediaStreamTrack | null; mic?: boolean; reconnecting?: boolean; size?: "desktop" | "phone" } = $props();

  const colors = $derived(self ? ["var(--accent)", "var(--accent-ink)"] : colorsFor(name));
  const label = $derived(self ? "You" : name);
</script>

<div class="tile {size}" class:reconnecting data-testid="tile" data-name={label}>
  <div class="frame">
    {#if camera && !reconnecting}
      <TrackVideo track={camera} mirror={self} label="{label}'s camera" />
    {:else}
      <div class="avatar" style:background={colors[0]} style:color={colors[1]}>{name.trim().charAt(0).toUpperCase() || "?"}</div>
    {/if}
    {#if reconnecting}
      <div class="reconn" role="status"><Icon name="refresh" size={13} />{size === "desktop" ? "Reconnecting…" : ""}</div>
    {/if}
    {#if !mic && !reconnecting}
      <span class="micoff" title="Mic off"><Icon name="micoff" size={13} /><span class="sr-only">Mic off</span></span>
    {/if}
    {#if size === "desktop"}<div class="name">{label}</div>{/if}
  </div>
  {#if size === "phone"}<div class="pname" class:warn={reconnecting}>{reconnecting ? "Reconnecting" : label}</div>{/if}
</div>

<style>
  .tile { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .frame {
    position: relative; overflow: hidden; border-radius: 10px; background: var(--raise);
    display: flex; align-items: center; justify-content: center; aspect-ratio: 4 / 3;
  }
  .phone { width: 78px; flex-shrink: 0; }
  .phone .frame { aspect-ratio: auto; height: 58px; border-radius: 8px; }
  .avatar { width: 44px; height: 44px; border-radius: 50%; font-weight: 700; display: flex; align-items: center; justify-content: center; }
  .phone .avatar { width: 30px; height: 30px; font-size: 13px; }
  .reconnecting .avatar { opacity: 0.45; }
  .reconn { position: absolute; top: 8px; left: 8px; right: 8px; display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; color: var(--warn); }
  .phone .reconn { left: auto; top: 4px; right: 4px; }
  .micoff {
    position: absolute; bottom: 6px; right: 6px; width: 24px; height: 24px; border-radius: 50%;
    background: var(--off-bg); color: var(--off-fg); display: flex; align-items: center; justify-content: center;
  }
  .phone .micoff { bottom: 4px; right: 4px; width: 20px; height: 20px; }
  .name {
    position: absolute; left: 6px; bottom: 6px; max-width: calc(100% - 40px); padding: 2px 8px; border-radius: 6px;
    background: rgba(14, 13, 11, 0.8); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .pname { font-size: 12px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pname.warn { color: var(--warn); }
</style>
