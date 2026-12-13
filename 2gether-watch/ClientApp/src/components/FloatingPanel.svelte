<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";
  import { clampBox, type Box } from "../lib/ui/layout";
  import { pop } from "../lib/ui/motion";
  import { quintOut } from "svelte/easing";

  /** A panel that floats over the video: drag it by its header, resize it from the corner. */
  let { box, bounds, title, onChange, onClose = null, children, actions = null, testid }:
    { box: Box; bounds: { w: number; h: number }; title: string; onChange: (b: Box) => void;
      onClose?: (() => void) | null; children: Snippet; actions?: Snippet | null; testid?: string } = $props();

  let mode: "move" | "resize" | null = $state(null);
  let start = { px: 0, py: 0, box: { x: 0, y: 0, w: 0, h: 0 } };

  function down(e: PointerEvent, m: "move" | "resize") {
    if (e.button !== 0 || (m === "move" && (e.target as HTMLElement).closest("button"))) return;
    mode = m;
    start = { px: e.clientX, py: e.clientY, box: { ...box } };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  }
  function move(e: PointerEvent) {
    if (!mode) return;
    const dx = e.clientX - start.px, dy = e.clientY - start.py;
    const b = start.box;
    onChange(clampBox(mode === "move" ? { ...b, x: b.x + dx, y: b.y + dy } : { ...b, w: b.w + dx, h: b.h + dy }, bounds));
  }
  function up() { mode = null; }

  function key(e: KeyboardEvent) {
    const s = e.shiftKey ? 40 : 10;
    const d: Record<string, [number, number]> = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] };
    const v = d[e.key];
    if (!v) return;
    e.preventDefault();
    e.stopPropagation(); // arrows would otherwise seek the video
    onChange(clampBox({ ...box, x: box.x + v[0], y: box.y + v[1] }, bounds));
  }
</script>

<section class="float" class:active={mode !== null} transition:pop={{ scale: 0.94, duration: 240, easing: quintOut }} style:left="{box.x}px" style:top="{box.y}px" style:width="{box.w}px" style:height="{box.h}px"
  aria-label={title} data-testid={testid}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
  <header onpointerdown={e => down(e, "move")} onpointermove={move} onpointerup={up} onpointercancel={up}
    tabindex="0" onkeydown={key} title={t("float.drag")} data-testid={testid ? `${testid}-handle` : undefined}>
    <span class="title">{title}</span>
    <span class="grow"></span>
    {#if actions}{@render actions()}{/if}
    {#if onClose}<button class="x" aria-label={t("float.close", { title })} onclick={onClose}><Icon name="x" size={16} /></button>{/if}
  </header>
  <div class="body">{@render children()}</div>
  <div class="resize" role="presentation" onpointerdown={e => down(e, "resize")} onpointermove={move} onpointerup={up} onpointercancel={up}
    data-testid={testid ? `${testid}-resize` : undefined}></div>
</section>

{#if mode}<div class="shield"></div>{/if}

<style>
  .float {
    position: absolute; z-index: 7; display: flex; flex-direction: column; min-width: 0; min-height: 0;
    background: rgba(14, 13, 11, 0.78); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
    border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 12px; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.5); overflow: hidden;
  }
  .float { transition: box-shadow var(--t-med); }
  .float.active { box-shadow: 0 0 0 2px var(--accent), 0 10px 40px rgba(0, 0, 0, 0.5); }
  header { display: flex; align-items: center; gap: 4px; height: 34px; padding: 0 4px 0 12px; cursor: grab; touch-action: none; flex-shrink: 0; user-select: none; }
  .active header { cursor: grabbing; }
  header:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .title { font-size: 12px; font-weight: 600; color: var(--text-2); white-space: nowrap; }
  .grow { flex-grow: 1; }
  .x { width: 30px; height: 30px; border: 0; border-radius: 8px; background: transparent; display: flex; align-items: center; justify-content: center; color: var(--text-2); }
  .x:hover { background: rgba(255, 255, 255, 0.08); color: var(--text); }
  .body { flex-grow: 1; min-height: 0; overflow: auto; padding: 0 10px 10px; }
  .resize { position: absolute; right: 0; bottom: 0; width: 18px; height: 18px; cursor: nwse-resize; touch-action: none; }
  .resize::after { content: ""; position: absolute; right: 4px; bottom: 4px; width: 8px; height: 8px; border-right: 2px solid var(--text-2); border-bottom: 2px solid var(--text-2); opacity: .7; }
  .shield { position: fixed; inset: 0; z-index: 8; }
</style>
