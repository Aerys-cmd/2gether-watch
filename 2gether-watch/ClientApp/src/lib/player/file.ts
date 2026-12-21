import { t } from "../i18n/index.svelte";
import type { AdapterEvents, ErrorReason, PlayerAdapter } from "./adapter";
import { Html5Adapter } from "./html5";
import type { VideoSource } from "./source";

type Capturable = HTMLVideoElement & { captureStream?: () => MediaStream };

/**
 * Whether this browser can stream a local file to others: it needs `captureStream()` on a
 * <video>: Chromium browsers and Firefox 149+, not Safari (so no browser on iOS). Watching
 * someone else's file works everywhere WebRTC does.
 */
export function canShareFile(): boolean {
  if (typeof HTMLVideoElement === "undefined") return false;
  return typeof (HTMLVideoElement.prototype as Capturable).captureStream === "function";
}

export type ProbeResult = { ok: true; duration: number } | { ok: false; reason: "cant_play" };

/** Opens the file in a detached <video> to check this browser can decode it, and reads its length. */
export function probeFile(url: string, timeoutMs = 8000): Promise<ProbeResult> {
  return new Promise(resolve => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    let done = false;
    const finish = (r: ProbeResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.onloadedmetadata = v.onerror = null;
      v.removeAttribute("src");
      v.load();
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, reason: "cant_play" }), timeoutMs);
    v.onloadedmetadata = () => {
      // An audio-only file is fine to listen to together; a video whose codec we can't decode has no size.
      finish(Number.isFinite(v.duration) && v.duration > 0 ? { ok: true, duration: v.duration } : { ok: false, reason: "cant_play" });
    };
    v.onerror = () => finish({ ok: false, reason: "cant_play" });
    v.src = url;
  });
}

export interface FileTracks { video: MediaStreamTrack | null; audio: MediaStreamTrack | null }

/**
 * The sharer's side: plays the file in our own <video> like any direct link, and hands the
 * picture and sound (`captureStream()`) to the screen-share lanes, so the others receive it
 * as a stream. Pausing and seeking here is what they see; the sync engine drives it as usual.
 */
export class LocalFileAdapter extends Html5Adapter {
  private stream: MediaStream | null = null;

  constructor(source: VideoSource, objectUrl: string, video: HTMLVideoElement, events: AdapterEvents,
    private readonly onTracks: (tracks: FileTracks) => void) {
    super({ kind: "html5", url: objectUrl }, video, events);
    // Html5Adapter keeps the source we pass; report the shared one to the engine instead.
    Object.defineProperty(this, "source", { value: source });
    // Chrome hands out the tracks once there is something to capture, and replaces them when the
    // media changes; follow both instead of capturing once.
    const capture = () => {
      if (!this.stream) {
        this.stream = (video as Capturable).captureStream!();
        this.stream.onaddtrack = this.stream.onremovetrack = () => this.emit();
      }
      this.emit();
    };
    // The Stage's <video> only preloads metadata, so frames (and tracks) may first appear on play.
    const ready = ["loadedmetadata", "loadeddata", "playing"];
    for (const e of ready) video.addEventListener(e, capture);
    this.detach = () => { for (const e of ready) video.removeEventListener(e, capture); };
  }

  private detach: () => void;

  private emit(): void {
    const s = this.stream;
    const video = s?.getVideoTracks()[0] ?? null;
    // Films, not slides: keep the frame rate up and let resolution give way when bandwidth is short.
    if (video) video.contentHint = "motion";
    this.onTracks({ video, audio: s?.getAudioTracks()[0] ?? null });
  }

  override destroy(): void {
    this.detach();
    if (this.stream) this.stream.onaddtrack = this.stream.onremovetrack = null;
    this.stream = null;
    this.onTracks({ video: null, audio: null });
    super.destroy();
  }
}

export type RemoteFileState =
  | { kind: "streaming"; video: MediaStreamTrack | null; audio: MediaStreamTrack | null }
  /** The sharer is here but their stream hasn't arrived (yet). */
  | { kind: "waiting" }
  /** The sharer left, or it was us and we reloaded (the file stayed in the old page). */
  | { kind: "gone"; self: boolean };

/**
 * Everyone else's side: shows the sharer's stream. Play, pause and seek act on the sharer's
 * player through the usual sync messages, so here they only keep a clock that the engine and
 * the seek bar can read: position = last known time + time played since.
 */
export class RemoteFileAdapter implements PlayerAdapter {
  readonly source: VideoSource & { kind: "file" };
  private base = 0;
  private baseAt = Date.now();
  private running = false;
  private shown: MediaStreamTrack[] = [];
  /** Media has arrived on the shown tracks at least once (a remote track is "muted" until then). */
  private flowing = false;
  private status: "loading" | "ready" | "error" | null = null;

  constructor(source: VideoSource, private readonly video: HTMLVideoElement, private readonly events: AdapterEvents,
    private readonly now: () => number = Date.now) {
    if (source.kind !== "file") throw new Error("not a file source");
    this.source = source;
    this.baseAt = now();
    events.onStatus("loading");
    this.status = "loading";
  }

  /** Called whenever the room's peers or their tracks change. */
  update(state: RemoteFileState): void {
    if (state.kind === "gone") {
      this.show([]);
      this.setStatus("error", state.self ? t("file.reloaded") : t("file.ownerLeft"), state.self ? "reloaded" : "owner_left");
      return;
    }
    if (state.kind === "waiting" || !state.video && !state.audio) {
      this.show([]);
      this.setStatus("loading");
      return;
    }
    this.show([state.video, state.audio].filter((x): x is MediaStreamTrack => !!x));
    // Every lane has a receiving track from the start; only media actually arriving means the stream is on.
    // Once it has, a pause on the sharer's side (no new frames) doesn't count as waiting again.
    if (!this.flowing && this.shown.some(x => !x.muted)) this.flowing = true;
    this.setStatus(this.flowing ? "ready" : "loading");
  }

  private show(tracks: MediaStreamTrack[]): void {
    const same = tracks.length === this.shown.length && tracks.every((x, i) => x === this.shown[i]);
    if (same) return;
    for (const x of this.shown) x.removeEventListener("unmute", this.onUnmute);
    this.shown = tracks;
    this.flowing = false;
    for (const x of tracks) x.addEventListener("unmute", this.onUnmute);
    if (!tracks.length) { this.video.srcObject = null; return; }
    this.video.srcObject = new MediaStream(tracks);
    if (this.running) void this.video.play().catch(() => {});
  }

  private readonly onUnmute = () => {
    if (this.flowing || !this.shown.length) return;
    this.flowing = true;
    this.setStatus("ready");
  };

  private setStatus(s: "loading" | "ready" | "error", detail?: string, reason?: ErrorReason): void {
    if (this.status === s) return;
    this.status = s;
    this.events.onStatus(s, detail, reason);
  }

  async play(): Promise<boolean> {
    if (!this.running) { this.base = this.currentTime(); this.baseAt = this.now(); this.running = true; }
    if (!this.video.srcObject) return true;
    try {
      await this.video.play();
      return true;
    } catch (err) {
      return (err as DOMException)?.name !== "NotAllowedError";
    }
  }

  // The stream itself freezes when the sharer pauses; the <video> keeps showing its last frame.
  pause(): void { this.base = this.currentTime(); this.baseAt = this.now(); this.running = false; }
  seek(s: number): void { this.base = Math.max(0, s); this.baseAt = this.now(); }

  currentTime(): number {
    const t = this.base + (this.running ? (this.now() - this.baseAt) / 1000 : 0);
    const d = this.source.duration;
    if (d > 0 && t >= d) {
      if (this.running) {
        // The film ran out on the sharer's side too (give or take a moment): end it here as well.
        this.running = false;
        this.base = d;
        queueMicrotask(() => this.events.onEnded());
      }
      return d;
    }
    return t;
  }

  duration(): number { return this.source.duration; }
  isPlaying(): boolean { return this.running; }
  setVolume(volume: number, muted: boolean): void { this.video.volume = volume; this.video.muted = muted; }

  destroy(): void {
    this.running = false;
    this.video.pause();
    this.video.srcObject = null;
    for (const x of this.shown) x.removeEventListener("unmute", this.onUnmute);
    this.shown = [];
  }
}
