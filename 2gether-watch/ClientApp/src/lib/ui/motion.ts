// Motion for the room, design A "Cinema Night": short, soft, and only transform/opacity so it stays cheap.
// Everything here turns into an instant change when the person (or a test run) prefers reduced motion.
import { cubicOut, quintOut, backOut } from "svelte/easing";
import type { TransitionConfig } from "svelte/transition";
import { flip as svelteFlip, type AnimationConfig, type FlipParams } from "svelte/animate";

const query = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
let reducedNow = query?.matches ?? false;
query?.addEventListener?.("change", () => (reducedNow = query.matches));

/** True while the person asks for less motion; transitions then finish at once. */
export function reducedMotion(): boolean {
  return reducedNow;
}

const NONE: TransitionConfig = { duration: 0 };

interface RiseParams { y?: number; x?: number; scale?: number; duration?: number; delay?: number; easing?: (t: number) => number }

/** Slides a little and fades in: chat lines, toasts, banners, cards. */
export function rise(node: Element, { y = 8, x = 0, scale = 1, duration = 220, delay = 0, easing = quintOut }: RiseParams = {}): TransitionConfig {
  if (reducedNow) return NONE;
  const style = getComputedStyle(node);
  const base = style.transform === "none" ? "" : style.transform;
  const o = +style.opacity;
  return {
    delay, duration, easing,
    css: (t, u) => `transform: ${base} translate(${u * x}px, ${u * y}px) scale(${1 - (1 - scale) * u}); opacity: ${t * o}`,
  };
}

/** Grows out of its centre: people's tiles, popovers, the reaction palette. */
export function pop(node: Element, { scale = 0.9, duration = 240, delay = 0, easing = backOut }: { scale?: number; duration?: number; delay?: number; easing?: (t: number) => number } = {}): TransitionConfig {
  if (reducedNow) return NONE;
  const style = getComputedStyle(node);
  const base = style.transform === "none" ? "" : style.transform;
  const o = +style.opacity;
  return {
    delay, duration,
    // Opacity follows a plain curve so the overshoot of the scale never pushes it past 1.
    css: t => `transform: ${base} scale(${scale + (1 - scale) * easing(t)}); opacity: ${cubicOut(t) * o}`,
  };
}

/** Plain fade, for overlays that sit still (spinners, the empty-stage card). */
export function fade(_node: Element, { duration = 180, delay = 0 }: { duration?: number; delay?: number } = {}): TransitionConfig {
  if (reducedNow) return NONE;
  return { delay, duration, easing: cubicOut, css: t => `opacity: ${t}` };
}

/** Folding sections of the side panel. Height is the one non-composited property here: the sections are
 *  small, and a fold that jumps reads as broken. Quick enough not to feel like waiting. */
export function fold(node: Element, { duration = 200 }: { duration?: number } = {}): TransitionConfig {
  if (reducedNow) return NONE;
  const el = node as HTMLElement;
  const h = el.offsetHeight;
  return {
    duration, easing: cubicOut,
    css: t => `overflow: hidden; height: ${t * h}px; opacity: ${t}`,
  };
}

/** Reordering lists (queue, people): items glide to their new place. */
export function flip(node: Element, rects: { from: DOMRect; to: DOMRect }, params: FlipParams = {}): AnimationConfig {
  if (reducedNow) return NONE;
  return svelteFlip(node, rects, { duration: 260, easing: quintOut, ...params });
}

