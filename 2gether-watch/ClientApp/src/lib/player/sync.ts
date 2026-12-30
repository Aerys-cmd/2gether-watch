import { t } from "../i18n/index.svelte";
import type { AdapterEvents, ErrorReason, PlayerAdapter, PlayerStatus } from "./adapter";
import { sourceFromUrl, type VideoSource } from "./source";

export type SyncAction = "load" | "play" | "pause" | "seek" | "tick";

export interface SyncMessage {
  type: "sync";
  action: SyncAction;
  time?: number;
  url?: string;
  /** Whether the sender is playing (on "load" and "tick"). */
  playing?: boolean;
  /**
   * Revision of the room state this message belongs to: bumped by every load/play/pause/seek,
   * ties broken by `rid` (the author's random tag). Lets a peer that missed a message (dropped
   * socket, reconnect) heal from the next heartbeat, and makes two people pressing at once converge.
   * Absent on messages from older clients, which are applied as before.
   */
  rev?: number;
  rid?: string;
}

interface Rev { n: number; by: string }
const newer = (a: Rev, b: Rev): boolean => a.n > b.n || (a.n === b.n && a.by > b.by);

export interface LastAction {
  by: string; // peer id, or "self"
  action: "load" | "play" | "pause" | "seek";
  time: number;
}

export interface SyncEngineOptions {
  send: (msg: SyncMessage, to?: string) => void;
  createAdapter: (source: VideoSource, events: AdapterEvents) => PlayerAdapter;
  onChange: () => void;
  /** The video finished while the room was playing it (used to start the next one in the queue). */
  onFinished?: () => void;
  /** Seconds of drift we tolerate before catching up. */
  tolerance?: number;
  tickMs?: number;
  /**
   * True when `from` controls a locked room and we don't. Its heartbeat then overrides a change of
   * our own that the server refused to pass on (we pressed pause just as the host locked the player),
   * instead of each side waiting for the other to catch up forever.
   */
  defersTo?: (from: string) => boolean;
  /** The room holds its video while ours is stalled ("wait for everyone"), so we needn't jump ahead. */
  waitsForMe?: () => boolean;
  /** Random tag that breaks revision ties; injectable for tests. */
  tag?: string;
  setInterval?: typeof setInterval;
  clearInterval?: typeof clearInterval;
}

/** Our player can't go on yet: it is still loading the video, or ran out of buffer at `time`. */
export type Stall = { kind: "loading" } | { kind: "buffering"; time: number; /** It never got going yet. */ first: boolean };

/** Behind someone we wait for by more than this: step back to where they stopped. */
const STEP_BACK_S = 0.5;
/** ...unless it is this much, which isn't lag (they are somewhere else in the video). */
const STEP_BACK_MAX_S = 10;

export const isSyncMessage = (p: { type: string }): p is SyncMessage & { type: "sync" } => p.type === "sync";

/**
 * Keeps everyone's player on the same video, position and play state.
 *
 * Every play/pause/seek comes from our own controls (the YouTube UI is hidden), so
 * there is no need to tell user actions apart from programmatic ones.
 *
 * Each action carries a revision. Every peer with a video sends a heartbeat ("tick") with
 * its full state and revision, so anyone who missed an action adopts it within one tick.
 * Between actions, anyone playing more than `tolerance` behind jumps forward; nobody
 * rewinds, so the room converges on whoever is furthest ahead.
 *
 * When the browser refuses to start sound without a tap (autoplay policy), the player
 * starts muted instead and `autoMuted` asks the UI for an "unmute" button; the first
 * click or key anywhere in the page (`userGesture`) turns the sound back on. Only if even
 * muted playback is refused does `blocked` ask for a tap. A watchdog retries playback
 * whenever the room is playing but our player is not.
 *
 * While the room waits for someone ("wait for everyone", see `wait.ts`), `hold` stops our player
 * but not the room's play state: `playing` stays true and playback goes on when the hold ends.
 */
export class SyncEngine {
  source: VideoSource | null = null;
  status: PlayerStatus | "idle" = "idle";
  error: string | null = null;
  /** Category of `error` for analytics; null when there is no error or the player gave none. */
  errorReason: ErrorReason | null = null;
  /** The room is playing but the browser refused to start playback without a tap. */
  blocked = false;
  /** We started muted because the browser refused sound before the first tap. */
  autoMuted = false;
  lastAction: LastAction | null = null;
  /** Set briefly after we jump to catch up, so the UI can say so. */
  caughtUpAt = 0;

  /** Our player stands still while the room waits for someone. */
  held = false;

  private adapter: PlayerAdapter | null = null;
  /** We came into a video that was already running: nobody waits for that, we catch up as always. */
  private joining = false;
  /** This video has played here at least for a moment. */
  private started = false;
  /** A snapshot taken while the room was playing: once our player is ready, jump ahead by the time loading took. */
  private catchUp: { time: number; at: number } | null = null;
  private wantPlaying = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly tolerance: number;
  private rev: Rev;
  private readonly tag: string;
  /** Watchdog: consecutive ticks on which we should be playing but are not. */
  private stalled = 0;
  /** The adapter a play attempt is running on (a destroyed YouTube player never settles its promise). */
  private starting: PlayerAdapter | null = null;
  /** Counts play attempts, so one that a hold interrupted can't report back. */
  private attempt = 0;

  constructor(private readonly opts: SyncEngineOptions) {
    this.tolerance = opts.tolerance ?? 2;
    this.tag = opts.tag ?? Math.random().toString(36).slice(2, 10);
    this.rev = { n: 0, by: "" };
    const every = opts.setInterval ?? setInterval;
    this.timer = every(() => this.tick(), opts.tickMs ?? 4000);
  }

  get player(): PlayerAdapter | null { return this.adapter; }
  get playing(): boolean { return this.wantPlaying; }
  /** The current room state, as a tag peers can compare. */
  get state(): string { return `${this.rev.n}|${this.rev.by}`; }
  /** The video the room can wait on. Not a live stream or a shared file: those go on at their source. */
  get waitUrl(): string | null {
    return this.adapter && !this.adapter.live && this.source && this.source.kind !== "file" ? this.source.url : null;
  }
  get stall(): Stall | null {
    if (!this.adapter || this.joining) return null;
    if (this.status === "loading") return { kind: "loading" };
    if (this.status === "buffering" && this.wantPlaying && !this.blocked) return { kind: "buffering", time: this.adapter.currentTime(), first: !this.started };
    return null;
  }

  /** Stop our player while the room waits for someone (stepping back to where they stopped), or go on. */
  hold(on: boolean, backTo?: number): void {
    if (on === this.held) return;
    this.held = on;
    const a = this.adapter;
    if (on) {
      if (a && this.wantPlaying) {
        this.rest();
        const ahead = backTo === undefined ? 0 : a.currentTime() - backTo;
        if (ahead > STEP_BACK_S && ahead <= STEP_BACK_MAX_S) a.seek(backTo!);
      }
    } else if (a && this.wantPlaying) {
      this.startPlayback();
    }
    this.changed();
  }

  /** The room went on without us: the time from here on is time we have to make up. */
  leftBehind(): void {
    if (this.catchUp) this.catchUp.at = Date.now();
  }

  /** Stand still for a hold. A player that is itself short of data keeps loading, and rests once it has some. */
  private rest(): void {
    this.starting = null; // a play attempt cut short here says nothing about the autoplay policy
    this.attempt++;
    if (this.status !== "buffering") this.adapter?.pause();
  }

  // ── Local intent (our controls) ─────────────────────────────────────────────
  /** Load a video for everyone; `autoplay` starts it right away (next in the queue). */
  load(source: VideoSource, autoplay = false): void {
    this.open(source);
    this.wantPlaying = false;
    this.lastAction = { by: "self", action: "load", time: 0 };
    this.bump();
    this.opts.send(this.stamp({ type: "sync", action: "load", url: source.url, time: 0, playing: autoplay }));
    if (autoplay) this.startPlayback();
    this.changed();
  }

  play(): void {
    if (!this.adapter) return;
    const time = this.adapter.currentTime();
    this.lastAction = { by: "self", action: "play", time };
    this.bump();
    this.opts.send(this.stamp({ type: "sync", action: "play", time }));
    // Pressing play is a gesture, so sound is allowed from here on.
    this.autoMuted = false;
    this.startPlayback();
    this.changed();
  }

  pause(): void {
    if (!this.adapter) return;
    this.adapter.pause();
    const time = this.adapter.currentTime();
    this.wantPlaying = false;
    this.blocked = false;
    this.lastAction = { by: "self", action: "pause", time };
    this.bump();
    this.opts.send(this.stamp({ type: "sync", action: "pause", time }));
    this.changed();
  }

  seek(time: number): void {
    if (!this.adapter) return;
    this.adapter.seek(time);
    this.lastAction = { by: "self", action: "seek", time };
    this.bump();
    this.opts.send(this.stamp({ type: "sync", action: "seek", time }));
    this.changed();
  }

  /** Called from a tap on the "blocked" overlay, which counts as a user gesture. */
  unblock(): void {
    if (!this.adapter) return;
    this.blocked = false;
    this.autoMuted = false;
    if (this.held) { this.changed(); return; }
    void this.adapter.play().then(ok => { this.blocked = !ok && this.wantPlaying; this.changed(); });
    this.changed();
  }

  /** Any click or key press in the page: the browser now allows sound, so undo what autoplay forced. */
  userGesture(): void {
    if (this.blocked) { this.unblock(); return; }
    if (!this.autoMuted) return;
    this.autoMuted = false;
    this.changed();
  }

  /** Bring one newcomer up to date. */
  sendStateTo(peerId: string): void {
    if (!this.source || !this.adapter) return;
    this.opts.send(this.snapshot("load"), peerId);
  }

  // ── Remote ──────────────────────────────────────────────────────────────────
  handleRemote(from: string, msg: SyncMessage): void {
    const time = typeof msg.time === "number" && Number.isFinite(msg.time) && msg.time >= 0 ? msg.time : null;
    const rev: Rev | null = typeof msg.rev === "number" && Number.isFinite(msg.rev) && typeof msg.rid === "string"
      ? { n: msg.rev, by: msg.rid.slice(0, 32) } : null;

    if (msg.action === "tick") {
      // A heartbeat from someone further along the history than us: we missed something.
      if (rev && newer(rev, this.rev) && typeof msg.url === "string") {
        this.rev = rev;
        this.adopt(from, msg.url, time, !!msg.playing, false);
        return;
      }
      if (rev && newer(this.rev, rev) && this.rev.by === this.tag && typeof msg.url === "string" && this.opts.defersTo?.(from)) {
        this.rev = rev;
        this.adopt(from, msg.url, time, !!msg.playing, false);
        return;
      }
      if (rev && newer(this.rev, rev)) return; // they are the ones behind; our own tick will fix them
      const a = this.adapter;
      const waitedFor = this.held || (this.stall !== null && !!this.opts.waitsForMe?.());
      if (a && !a.live && !waitedFor && time !== null && this.wantPlaying && msg.playing !== false && time - a.currentTime() > this.tolerance
        && (msg.url === undefined || msg.url === this.source?.url)) {
        a.seek(time);
        this.caughtUpAt = Date.now();
        this.changed();
      }
      return;
    }

    // An action that crossed with a later one (or a duplicate) must not undo it.
    if (rev) {
      if (!newer(rev, this.rev)) return;
      this.rev = rev;
    }

    if (msg.action === "load") {
      if (typeof msg.url === "string") this.adopt(from, msg.url, time, !!msg.playing, true);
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
    }
    this.changed();
  }

  /** Take on a full state: video, position and play/pause. */
  private adopt(from: string, url: string, time: number | null, playing: boolean, announce: boolean): void {
    const source = sourceFromUrl(url);
    if (!source) return;
    const same = this.source?.url === source.url;
    if (!same) {
      this.open(source);
      this.joining = playing && time !== null && time > this.tolerance;
    }
    if (time !== null && (!same || Math.abs(this.adapter!.currentTime() - time) > this.tolerance)) this.adapter!.seek(time);
    if (playing && time !== null && !same) this.catchUp = { time, at: Date.now() };
    if (playing) this.startPlayback();
    else if (this.wantPlaying || !same) {
      this.wantPlaying = false;
      this.blocked = false;
      if (same) this.adapter!.pause();
    }
    if (!same && announce) this.lastAction = { by: from, action: "load", time: time ?? 0 };
    this.changed();
  }

  onEnded(): void {
    const wasPlaying = this.wantPlaying;
    this.wantPlaying = false;
    this.changed();
    if (wasPlaying) this.opts.onFinished?.();
  }

  destroy(): void {
    if (this.timer) (this.opts.clearInterval ?? clearInterval)(this.timer);
    this.timer = null;
    this.adapter?.destroy();
    this.adapter = null;
  }

  private startPlayback(): void {
    this.wantPlaying = true;
    this.blocked = false;
    this.stalled = 0;
    const a = this.adapter;
    if (!a || this.held || this.starting === a) return;
    this.starting = a;
    const attempt = ++this.attempt;
    const current = () => a === this.adapter && attempt === this.attempt;
    const done = (ok: boolean) => {
      if (!current()) return;
      this.starting = null;
      this.blocked = !ok && this.wantPlaying;
      this.changed();
    };
    void a.play().then(ok => {
      if (ok || !current() || !this.wantPlaying) return done(ok);
      // No sound allowed before the first tap: start muted rather than leave this person behind.
      this.autoMuted = true;
      this.changed();
      a.setVolume(1, true);
      return a.play().then(done);
    }, () => done(false));
  }

  private bump(): void { this.rev = { n: this.rev.n + 1, by: this.tag }; }

  private stamp(msg: SyncMessage): SyncMessage { return { ...msg, rev: this.rev.n, rid: this.rev.by }; }

  private snapshot(action: "load" | "tick"): SyncMessage {
    return this.stamp({ type: "sync", action, url: this.source!.url, time: this.adapter!.currentTime(), playing: this.wantPlaying });
  }

  private open(source: VideoSource): void {
    this.adapter?.destroy();
    this.adapter = null;
    this.catchUp = null;
    this.starting = null;
    this.stalled = 0;
    this.joining = false;
    this.started = false;
    this.source = source;
    this.status = "loading";
    this.error = null;
    this.errorReason = null;
    this.blocked = false;
    this.adapter = this.opts.createAdapter(source, {
      onStatus: (status, detail, reason) => {
        this.status = status;
        if (status === "ready" && this.catchUp) {
          const { time, at } = this.catchUp;
          this.catchUp = null;
          // A room that waited for us is still where it was.
          const missed = !this.joining && this.opts.waitsForMe?.() ? 0 : (Date.now() - at) / 1000;
          if (this.wantPlaying) this.adapter?.seek(time + missed);
        }
        // We have our data again, but the room is waiting for someone else.
        if (status === "ready" && this.wantPlaying && this.adapter?.isPlaying()) this.started = true;
        if (status === "ready" && this.held && this.wantPlaying) this.adapter?.pause();
        this.error = status === "error" ? detail ?? t("err.cantPlay") : null;
        this.errorReason = status === "error" ? reason ?? null : null;
        this.changed();
      },
      onEnded: () => this.onEnded(),
    });
  }

  private tick(): void {
    const a = this.adapter;
    if (!a || !this.source) return;
    // Heartbeat while ready, playing or paused, so a missed action heals within one tick.
    if (this.status === "ready" || this.status === "buffering") this.opts.send(this.snapshot("tick"));
    if (this.joining && this.status === "ready" && a.isPlaying()) this.joining = false;
    // Watchdog: the room is playing, nothing is in the way, yet our player sits still.
    if (this.wantPlaying && !this.held && !this.blocked && this.starting !== a && this.status === "ready" && !a.isPlaying()) {
      if (++this.stalled >= 2) this.startPlayback();
    } else {
      this.stalled = 0;
    }
  }

  private changed(): void { this.opts.onChange(); }
}
