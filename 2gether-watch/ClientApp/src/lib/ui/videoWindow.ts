/** Helpers for floating the stage's <video> in a window of ours, where subtitles can sit over it. */

const LONG_SIDE = 480;
const MIN_WIDTH = 260; // the buttons need this much

/** The floating window's first size: the video's own shape, 16:9 until it is known. */
export function videoWindowSize(videoWidth: number, videoHeight: number): { width: number; height: number } {
  const ratio = videoWidth > 0 && videoHeight > 0 ? videoWidth / videoHeight : 16 / 9;
  const width = Math.max(MIN_WIDTH, Math.round(ratio >= 1 ? LONG_SIDE : LONG_SIDE * ratio));
  return { width, height: Math.min(LONG_SIDE, Math.round(width / ratio)) };
}

/**
 * Moves `el` into `host` (also in another window) and returns what puts it back in the very same
 * place. A <video> keeps playing through a move made in one go.
 */
export function moveInto(el: HTMLElement, host: Element): () => void {
  const place = el.ownerDocument.createComment("floating");
  el.before(place);
  host.append(el);
  return () => place.replaceWith(el);
}
