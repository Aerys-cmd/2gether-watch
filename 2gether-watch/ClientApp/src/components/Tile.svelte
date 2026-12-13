<script lang="ts" module>
  export interface TileAction { label: string; icon: string; onclick: () => void; danger?: boolean; testid?: string }
</script>

<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import TrackVideo from "./TrackVideo.svelte";
  import { colorsFor } from "../lib/room/colors";
  import { pop, fade } from "../lib/ui/motion";

  let { name, self = false, camera = null, mic = true, reconnecting = false, size = "desktop", owner = false, granted = false, actions = [], onRename = null }:
    { name: string; self?: boolean; camera?: MediaStreamTrack | null; mic?: boolean; reconnecting?: boolean; size?: "desktop" | "phone";
      /** Owns the room (crown). */
      owner?: boolean;
      /** May control a locked player. */
      granted?: boolean;
      /** The owner's menu for this person. */
      actions?: TileAction[];
      /** On your own tile: change your name. */
      onRename?: (() => void) | null } = $props();

  let menuEl: HTMLElement | undefined = $state();
  let moreEl: HTMLButtonElement | undefined = $state();
  let menuPos = $state({ top: 0, left: 0 });

  function openMenu() {
    if (!menuEl || !moreEl) return;
    const r = moreEl.getBoundingClientRect();
    const w = 220;
    menuPos = { top: Math.min(r.bottom + 4, innerHeight - 8 - 40 * actions.length), left: Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) };
    menuEl.showPopover();
  }
  function run(a: TileAction) {
    menuEl?.hidePopover();
    a.onclick();
  }

  const colors = $derived(self ? ["var(--accent)", "var(--accent-ink)"] : colorsFor(name));
  const label = $derived(self ? t("you") : name);
  const role = $derived(owner ? t("tile.host") : granted ? t("tile.hasControl") : null);
</script>

<div class="tile {size}" class:reconnecting in:pop={{ scale: 0.8, duration: 320 }} out:fade={{ duration: 160 }} data-testid="tile" data-name={self ? "You" : name}>
  <div class="frame">
    {#if camera && !reconnecting}
      <TrackVideo track={camera} mirror={self} label={t("tile.camera", { name: label })} />
    {:else}
      <div class="avatar" style:background={colors[0]} style:color={colors[1]}>{name.trim().charAt(0).toUpperCase() || "?"}</div>
    {/if}
    {#if reconnecting}
      <div class="reconn" role="status" in:fade><Icon name="refresh" size={13} />{size === "desktop" ? t("tile.reconnecting") : ""}</div>
    {/if}
    {#if !mic && !reconnecting}
      <span class="micoff" in:pop={{ scale: 0.5 }} title={t("tile.micOff")}><Icon name="micoff" size={13} /><span class="sr-only">{t("tile.micOff")}</span></span>
    {/if}
    {#if owner || granted}
      <span class="role" class:host={owner} in:pop={{ scale: 0.5 }} title={role} data-testid={owner ? "host-badge" : "control-badge"}>
        <Icon name={owner ? "crown" : "play"} size={size === "phone" ? 10 : 12} /><span class="sr-only">{role}</span>
      </span>
    {/if}
    {#if actions.length}
      <button class="more" bind:this={moreEl} aria-label={t("tile.options", { name })} aria-haspopup="menu" onclick={openMenu} data-testid="tile-menu">
        <Icon name="more" size={16} />
      </button>
    {/if}
    {#if size === "desktop"}
      {#if onRename}
        <button class="name editable" onclick={onRename} title={t("tile.renameTitle", { name })} aria-label={t("tile.renameLabel", { name })} data-testid="rename-self">{label}<Icon name="pencil" size={11} /></button>
      {:else}
        <div class="name">{label}</div>
      {/if}
    {/if}
  </div>
  {#if actions.length}
    <div class="menu" popover="auto" role="menu" bind:this={menuEl} style:top="{menuPos.top}px" style:left="{menuPos.left}px">
      {#each actions as a (a.label)}
        <button role="menuitem" class:danger={a.danger} onclick={() => run(a)} data-testid={a.testid}><Icon name={a.icon} size={15} />{a.label}</button>
      {/each}
    </div>
  {/if}
  {#if size === "phone"}
    {#if onRename}
      <button class="pname editable" onclick={onRename} aria-label={t("tile.renameLabel", { name })} data-testid="rename-self">{label}<Icon name="pencil" size={10} /></button>
    {:else}
      <div class="pname" class:warn={reconnecting}>{reconnecting ? t("tile.reconnectingShort") : label}</div>
    {/if}
  {/if}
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
  .avatar { transition: opacity var(--t-med); }
  .reconnecting .avatar { opacity: 0.45; animation: breathe-dim 1.6s ease-in-out infinite; }
  @keyframes breathe-dim { 50% { opacity: 0.25; } }
  .frame { transition: box-shadow var(--t-med); }
  .tile:hover .frame { box-shadow: 0 0 0 1px var(--line-2); }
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
  .role {
    position: absolute; top: 6px; left: 6px; width: 22px; height: 22px; border-radius: 50%;
    display: flex; align-items: center; justify-content: center; background: rgba(14, 13, 11, 0.8); color: var(--text-2);
  }
  .role.host { color: var(--accent); }
  .phone .role { top: 3px; left: 3px; width: 18px; height: 18px; }
  .more {
    position: absolute; top: 6px; right: 6px; width: 28px; height: 28px; border-radius: 8px; border: 0; cursor: pointer;
    display: flex; align-items: center; justify-content: center; background: rgba(14, 13, 11, 0.8); color: var(--text);
    opacity: 0; transition: opacity 0.15s;
  }
  .phone .more { top: 2px; right: 2px; width: 24px; height: 24px; }
  .tile:hover .more, .more:focus-visible { opacity: 1; }
  @media (hover: none) { .more { opacity: 1; } }
  @media (pointer: coarse) {
    .phone .more { width: 32px; height: 32px; top: 0; right: 0; }
  }
  .menu {
    position: fixed; inset: auto; margin: 0; width: 220px; padding: 6px; border-radius: 10px;
    border: 1px solid var(--line); background: var(--raise); color: var(--text); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  }
  .menu:popover-open { display: flex; flex-direction: column; gap: 2px; animation: menu-in 0.18s var(--ease-out); transform-origin: top right; }
  @keyframes menu-in { from { opacity: 0; transform: translateY(-4px) scale(0.96); } }
  .menu button {
    transition: background-color var(--t-fast);
    display: flex; align-items: center; gap: 10px; padding: 9px 10px; border: 0; border-radius: 7px; background: none;
    color: inherit; font: inherit; font-size: 14px; text-align: left; cursor: pointer;
  }
  .menu button:hover, .menu button:focus-visible { background: rgba(255, 255, 255, 0.06); }
  .menu button.danger { color: var(--bad, #ef6b5b); }
  .editable { display: inline-flex; align-items: center; gap: 5px; border: 0; font: inherit; cursor: pointer; }
  .name.editable { color: var(--text); font-size: 12px; }
  .pname.editable { background: none; padding: 0; color: var(--text-2); font-size: 12px; }
  .editable:hover, .editable:focus-visible { color: var(--accent); }
</style>
