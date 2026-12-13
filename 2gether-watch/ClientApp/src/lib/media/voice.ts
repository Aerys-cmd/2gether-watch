/**
 * "Someone is talking" for remote microphones, so the film can step back while people speak
 * (Rave's most common audio complaint is voices drowned by the movie). Pure hysteresis in
 * {@link TalkGate}; {@link VoiceActivity} feeds it levels from Web Audio analysers.
 */

export interface TalkGateOptions {
  /** RMS (0..1) above which a frame counts as voice. */
  threshold?: number;
  /** Voice frames in a row before we call it talking (ignores clicks and bumps). */
  attackFrames?: number;
  /** How long talking lasts after the last voice frame, so pauses between words don't pump. */
  holdMs?: number;
}

export class TalkGate {
  private run = 0;
  private lastVoice = -Infinity;
  talking = false;
  private readonly threshold: number;
  private readonly attack: number;
  private readonly hold: number;

  constructor(o: TalkGateOptions = {}) {
    this.threshold = o.threshold ?? 0.035;
    this.attack = o.attackFrames ?? 2;
    this.hold = o.holdMs ?? 900;
  }

  /** One analysis frame: the loudest remote mic's level. Returns whether someone is talking. */
  update(level: number, now: number): boolean {
    if (level >= this.threshold) {
      this.run++;
      if (this.run >= this.attack) { this.talking = true; this.lastVoice = now; }
    } else {
      this.run = 0;
      if (this.talking && now - this.lastVoice > this.hold) this.talking = false;
    }
    return this.talking;
  }
}

/** RMS of a byte time-domain frame (128 = silence). */
export function rms(frame: Uint8Array): number {
  let sum = 0;
  for (const v of frame) { const x = (v - 128) / 128; sum += x * x; }
  return frame.length ? Math.sqrt(sum / frame.length) : 0;
}

/** Watches remote mic tracks and reports talking on/off changes. */
export class VoiceActivity {
  private ctx: AudioContext | null = null;
  private nodes = new Map<string, { src: MediaStreamAudioSourceNode; an: AnalyserNode; buf: Uint8Array<ArrayBuffer> }>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly gate = new TalkGate();

  constructor(private readonly onChange: (talking: boolean) => void) {}

  setTracks(tracks: MediaStreamTrack[]): void {
    const ids = new Set(tracks.map(t => t.id));
    for (const [id, n] of this.nodes) if (!ids.has(id)) { n.src.disconnect(); this.nodes.delete(id); }
    for (const track of tracks) {
      if (this.nodes.has(track.id)) continue;
      try {
        this.ctx ??= new AudioContext();
        const src = this.ctx.createMediaStreamSource(new MediaStream([track]));
        const an = this.ctx.createAnalyser();
        an.fftSize = 512;
        src.connect(an); // analysed only, never played: the <audio> elements play it
        this.nodes.set(track.id, { src, an, buf: new Uint8Array(an.fftSize) });
      } catch {
        /* no Web Audio: no ducking, everything else works */
      }
    }
    if (this.nodes.size && !this.timer) this.timer = setInterval(() => this.tick(), 100);
    if (!this.nodes.size) this.stopTimer();
  }

  private tick(): void {
    if (this.ctx?.state === "suspended") void this.ctx.resume().catch(() => {});
    let loudest = 0;
    for (const n of this.nodes.values()) {
      n.an.getByteTimeDomainData(n.buf);
      loudest = Math.max(loudest, rms(n.buf));
    }
    const was = this.gate.talking;
    if (this.gate.update(loudest, Date.now()) !== was) this.onChange(this.gate.talking);
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.gate.talking) { this.gate.talking = false; this.onChange(false); }
  }

  destroy(): void {
    this.setTracks([]);
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
