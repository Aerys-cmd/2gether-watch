import type { AdapterEvents, PlayerAdapter, PlayerStatus } from "./adapter";
import { sourceFromUrl, type VideoSource } from "./source";

export type SyncAction = "load" | "play" | "pause" | "seek" | "tick";

export interface SyncMessage {
  type: "sync";
  action: SyncAction;
  time?: number;
  url?: string;
  /** Only on "load": whether the sender is playing right now (used when catching up a newcomer). */
  playing?: boolean;
}

export interface LastAction {
  by: string; // peer id, or "self"
  action: "load" | "play" | "pause" | "seek";
  time: number;
}

export interface SyncEngineOptions {
  send: (msg: SyncMessage, to?: string) => void;
  createAdapter: (source: VideoSource, events: AdapterEvents) => PlayerAdapter;
  onChange: () => void;
  /** Seconds of drift we tolerate before catching up. */
  tolerance?: number;
  tickMs?: number;
  setInterval?: typeof setInterval;
  clearInterval?: typeof clearInterval;
}

export const isSyncMessage = (p: { type: string }): p is SyncMessage & { type: "sync" } => p.type === "sync";

/**
 * Keeps everyone's player on the same video, position and play state.
 *
 * Every play/pause/seek comes from our own controls (the YouTube UI is hidden), so
 * there is no need to tell user actions apart from programmatic ones. Between actions
 * a playing peer broadcasts its position; anyone more than `tolerance` behind jumps
 * forward, nobody rewinds, so the room converges on whoever is furthest ahead.
 */
export class SyncEngine {
  source: VideoSource | null = null;
  status: PlayerStatus | "idle" = "idle";
  error: string | null = null;
  /** The room is playing but the browser refused to start playback without a tap. */
  blocked = false;
  lastAction: LastAction | null = null;
  /** Set briefly after we jump to catch up, so the UI can say so. */
  caughtUpAt = 0;

  private adapter: PlayerAdapter | null = null;
  /** A snapshot taken while the room was playing: once our player is ready, jump ahead by the time loading took. */
  private catchUp: { time: number; at: number } | null = null;
  private wantPlaying = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly tolerance: number;

  constructor(private readonly opts: SyncEngineOptions) {
    this.tolerance = opts.tolerance ?? 2;
    const every = opts.setInterval ?? setInterval;
    this.timer = every(() => this.tick(), opts.tickMs ?? 4000);
  }

  get player(): PlayerAdapter | null { return this.adapter; }
  get playing(): boolean { return this.wantPlaying; }

  // ── Local intent (our controls) ─────────────────────────────────────────────
  load(source: VideoSource): void {
    this.open(source);
    this.wantPlaying = false;
    this.lastAction = { by: "self", action: "load", time: 0 };
    this.opts.send({ type: "sync", action: "load", url: source.url, time: 0, playing: false });
    this.changed();
  }

  play(): void {
    if (!this.adapter) return;
    const time = this.adapter.currentTime();
    this.wantPlaying = true;
    this.blocked = false;
    void this.adapter.play();
    this.lastAction = { by: "self", action: "play", time };
    this.opts.send({ type: "sync", action: "play", time });
    this.changed();
  }

  pause(): void {
    if (!this.adapter) return;
    this.adapter.pause();
    const time = this.adapter.currentTime();
    this.wantPlaying = false;
    this.blocked = false;
    this.lastAction = { by: "self", action: "pause", time };
    this.opts.send({ type: "sync", action: "pause", time });
    this.changed();
  }

  seek(time: number): void {
    if (!this.adapter) return;
    this.adapter.seek(time);
    this.lastAction = { by: "self", action: "seek", time };
    this.opts.send({ type: "sync", action: "seek", time });
    this.changed();
  }

  /** Called from a tap on the "blocked" overlay, which counts as a user gesture. */
  unblock(): void {
    if (!this.adapter) return;
    this.blocked = false;
    void this.adapter.play().then(ok => { this.blocked = !ok && this.wantPlaying; this.changed(); });
    this.changed();
  }

  /** Bring one newcomer up to date. */
  sendStateTo(peerId: string): void {
    if (!this.source || !this.adapter) return;
    this.opts.send(
      { type: "sync", action: "load", url: this.source.url, time: this.adapter.currentTime(), playing: this.wantPlaying },
      peerId,
    );
  }

  // ── Remote ──────────────────────────────────────────────────────────────────
  handleRemote(from: string, msg: SyncMessage): void {
    const time = typeof msg.time === "number" && Number.isFinite(msg.time) && msg.time >= 0 ? msg.time : null;

    if (msg.action === "load") {
      const source = sourceFromUrl(msg.url);
      if (!source) return;
      const same = this.source?.url === source.url;
      if (!same) this.open(source);
      if (time !== null && (!same || Math.abs(this.adapter!.currentTime() - time) > this.tolerance)) this.adapter!.seek(time);
      if (msg.playing && time !== null && !same) this.catchUp = { time, at: Date.now() };
      if (msg.playing) this.startPlayback();
      else if (!same) this.wantPlaying = false;
      if (!same) this.lastAction = { by: from, action: "load", time: time ?? 0 };
      this.changed();
      return;
    }

    const a = this.adapter;
    if (!a || time === null) return;

    switch (msg.action) {
      case "play":
        if (Math.abs(a.currentTime() - time) > this.tolerance) a.seek(time);
        this.startPlayback();
        this.lastAction = { by: from, action: "play", time };
        break;
      case "pause":
        a.pause();
        if (Math.abs(a.currentTime() - time) > this.tolerance) a.seek(time);
        this.wantPlaying = false;
        this.blocked = false;
        this.lastAction = { by: from, action: "pause", time };
        break;
      case "seek":
        a.seek(time);
        this.lastAction = { by: from, action: "seek", time };
        break;
      case "tick":
        if (this.wantPlaying && time - a.currentTime() > this.tolerance) {
          a.seek(time);
          this.caughtUpAt = Date.now();
        }
        break;
    }
    this.changed();
  }

  onEnded(): void {
    this.wantPlaying = false;
    this.changed();
  }

  destroy(): void {
    if (this.timer) (this.opts.clearInterval ?? clearInterval)(this.timer);
    this.timer = null;
    this.adapter?.destroy();
    this.adapter = null;
  }

  private startPlayback(): void {
    this.wantPlaying = true;
    const a = this.adapter;
    if (!a) return;
    void a.play().then(ok => {
      if (a !== this.adapter) return;
      this.blocked = !ok && this.wantPlaying;
      this.changed();
    });
  }

  private open(source: VideoSource): void {
    this.adapter?.destroy();
    this.catchUp = null;
    this.source = source;
    this.status = "loading";
    this.error = null;
    this.blocked = false;
    this.adapter = this.opts.createAdapter(source, {
      onStatus: (status, detail) => {
        this.status = status;
        if (status === "ready" && this.catchUp) {
          const { time, at } = this.catchUp;
          this.catchUp = null;
          if (this.wantPlaying) this.adapter?.seek(time + (Date.now() - at) / 1000);
        }
        this.error = status === "error" ? detail ?? "This video can't be played." : null;
        this.changed();
      },
      onEnded: () => this.onEnded(),
    });
  }

  private tick(): void {
    const a = this.adapter;
    if (a && this.wantPlaying && a.isPlaying()) this.opts.send({ type: "sync", action: "tick", time: a.currentTime() });
  }

  private changed(): void { this.opts.onChange(); }
}
