/** The soft sounds for a tab nobody is looking at: two rising notes for an arrival, one for a message. */
export type ChimeKind = "joined" | "message";

const NOTES: Record<ChimeKind, { hz: number; at: number; length: number }[]> = {
  joined: [{ hz: 659, at: 0, length: 0.35 }, { hz: 988, at: 0.16, length: 0.6 }],
  message: [{ hz: 784, at: 0, length: 0.4 }],
};
const VOLUME = 0.14;
/** A sound the browser only lets out after this long is no longer about "now". */
const TOO_LATE_MS = 1500;

/**
 * Notes made with Web Audio (no sound file). Browsers let a page make sound only once it has been
 * tapped, so the first tap or key press readies the context; between sounds it sleeps.
 */
export class Chime {
  #ctx: AudioContext | null = null;
  #sleep: ReturnType<typeof setTimeout> | null = null;
  #ready = () => {
    this.#forget();
    const ctx = this.#context();
    if (ctx) void ctx.resume().then(() => this.#restSoon(0)).catch(() => {});
  };

  constructor() {
    for (const ev of ["pointerup", "keydown"]) window.addEventListener(ev, this.#ready, { capture: true, passive: true });
  }

  async play(kind: ChimeKind): Promise<void> {
    const ctx = this.#context();
    if (!ctx) return;
    if (this.#sleep) { clearTimeout(this.#sleep); this.#sleep = null; }
    const asked = Date.now();
    try { await ctx.resume(); } catch { return; }
    // Never tapped: the browser held the sound back until now.
    if (Date.now() - asked > TOO_LATE_MS) { this.#restSoon(0); return; }
    const start = ctx.currentTime + 0.02;
    for (const n of NOTES[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = n.hz;
      gain.gain.setValueAtTime(0, start + n.at);
      gain.gain.linearRampToValueAtTime(VOLUME, start + n.at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + n.at + n.length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start + n.at);
      osc.stop(start + n.at + n.length + 0.02);
    }
    this.#restSoon(1200);
  }

  destroy(): void {
    this.#forget();
    if (this.#sleep) clearTimeout(this.#sleep);
    void this.#ctx?.close().catch(() => {});
    this.#ctx = null;
  }

  #context(): AudioContext | null {
    if (this.#ctx) return this.#ctx;
    try { this.#ctx = new AudioContext(); } catch { return null; }
    return this.#ctx;
  }

  #restSoon(ms: number): void {
    if (this.#sleep) clearTimeout(this.#sleep);
    this.#sleep = setTimeout(() => { this.#sleep = null; void this.#ctx?.suspend().catch(() => {}); }, ms);
  }

  #forget(): void {
    for (const ev of ["pointerup", "keydown"]) window.removeEventListener(ev, this.#ready, { capture: true });
  }
}
