import { volumeLocked } from "./mixer.svelte";

/**
 * How a remote track gets its level:
 * - "element": the <audio> element's own volume/muted. Chrome's echo canceller only hears WebRTC audio played
 *   this way, so it is the default wherever element volume works.
 * - "graph": Web Audio gain. Only on iOS/iPadOS, where element volume is ignored, and only when the level is
 *   neither full nor muted (mute works on the element there). iOS's voice processing cancels all output, so
 *   echo is not a concern on that path.
 */
export function routeFor(locked: boolean, volume: number, muted: boolean): "element" | "graph" {
  return locked && !muted && volume < 0.999 ? "graph" : "element";
}

const locked = typeof document !== "undefined" ? volumeLocked() : false;

type Ctx = AudioContext & { onstatechange: (() => void) | null };
let ctx: Ctx | null = null;
const waiting = new Set<() => void>();

function context(): Ctx | null {
  if (ctx) return ctx;
  const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!C) return null;
  try { ctx = new C() as Ctx; } catch { return null; }
  // A context made before a tap starts suspended; any later tap lets it run.
  const resume = () => { if (ctx?.state !== "running") void ctx?.resume().catch(() => {}); };
  for (const ev of ["pointerdown", "keydown", "touchend"]) window.addEventListener(ev, resume, { capture: true, passive: true });
  ctx.onstatechange = () => { for (const f of waiting) f(); };
  return ctx;
}

/** Plays one remote track through an <audio> element and applies this listener's level to it. */
export class TrackOutput {
  #src: MediaStreamAudioSourceNode | null = null;
  #gain: GainNode | null = null;
  #level = { volume: 1, muted: false };
  #reapply = () => this.set(this.#level.volume, this.#level.muted);

  constructor(private el: HTMLAudioElement, private track: MediaStreamTrack) {
    el.srcObject = new MediaStream([track]);
    void el.play().catch(() => {});
  }

  set(volume: number, muted: boolean): void {
    this.#level = { volume, muted };
    const c = routeFor(locked, volume, muted) === "graph" ? context() : null;
    if (c && c.state === "running") {
      if (!this.#src) {
        try {
          this.#src = c.createMediaStreamSource(new MediaStream([this.track]));
          this.#gain = c.createGain();
          this.#src.connect(this.#gain).connect(c.destination);
        } catch { this.#unhook(); }
      }
      if (this.#gain) {
        this.#gain.gain.value = volume;
        this.el.muted = true; // the element still pulls the stream; the graph is what you hear
        return;
      }
    } else if (c) {
      waiting.add(this.#reapply); // runs again once a tap lets the context start
    }
    this.#unhook();
    this.el.muted = muted;
    try { this.el.volume = Math.min(1, Math.max(0, volume)); } catch { /* read-only on some browsers */ }
  }

  #unhook(): void {
    this.#src?.disconnect();
    this.#gain?.disconnect();
    this.#src = null;
    this.#gain = null;
  }

  destroy(): void {
    waiting.delete(this.#reapply);
    this.#unhook();
    this.el.srcObject = null;
  }
}
