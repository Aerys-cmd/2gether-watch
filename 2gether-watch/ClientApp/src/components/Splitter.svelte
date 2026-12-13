<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  /** Drag handle between the video and the side panel (the panel sits on the right). */
  let { width, min, max, onChange, onReset }:
    { width: number; min: number; max: number; onChange: (w: number) => void; onReset: () => void } = $props();

  let dragging = $state(false);

  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    dragging = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  }
  function move(e: PointerEvent) {
    if (dragging) onChange(window.innerWidth - e.clientX);
  }
  function up() { dragging = false; }

  function key(e: KeyboardEvent) {
    const step = e.shiftKey ? 64 : 16;
    if (e.key === "ArrowLeft") onChange(width + step);
    else if (e.key === "ArrowRight") onChange(width - step);
    else if (e.key === "Home") onChange(max);
    else if (e.key === "End") onChange(min);
    else return;
    e.preventDefault();
  }
</script>

<!-- A focusable separator is the ARIA pattern for a resizable splitter (window splitter). -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="splitter" class:dragging role="separator" aria-orientation="vertical" aria-label={t("splitter.label")}
  aria-valuenow={width} aria-valuemin={min} aria-valuemax={max} tabindex="0" title={t("splitter.title")}
  onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onkeydown={key} ondblclick={onReset}
  data-testid="splitter"></div>

{#if dragging}<div class="shield"></div>{/if}

<style>
  .splitter { position: relative; width: 9px; margin: 0 -4px; z-index: 6; cursor: col-resize; touch-action: none; }
  .splitter::after { content: ""; position: absolute; top: 0; bottom: 0; left: 4px; width: 1px; background: var(--line); transition: background .15s, width .15s, left .15s; }
  .splitter:hover::after, .splitter:focus-visible::after, .splitter.dragging::after { left: 3px; width: 3px; background: var(--accent); }
  .splitter:focus-visible { outline: none; }
  /* While dragging, keep the YouTube iframe from swallowing pointer events. */
  .shield { position: fixed; inset: 0; z-index: 5; cursor: col-resize; }
</style>
