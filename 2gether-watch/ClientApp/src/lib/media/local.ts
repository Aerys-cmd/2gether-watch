import { t } from "../i18n/index.svelte";
import type { LaneTracks } from "../rtc/peer-link";
import { emptyLanes } from "../rtc/peer-link";

export type MediaKind = "mic" | "camera" | "screen";

/** Why a device didn't start, in words coarse enough for analytics. */
export type MediaFailure = "denied" | "not_found" | "in_use" | "other";

export class MediaError extends Error {
  constructor(message: string, readonly reason: MediaFailure = "other") { super(message); }
}

function explain(err: unknown, what: MediaKind): MediaError {
  const name = (err as DOMException)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return new MediaError(t(`media.blocked.${what}`), "denied");
  if (name === "NotFoundError" || name === "OverconstrainedError") return new MediaError(t(`media.notFound.${what}`), "not_found");
  if (name === "NotReadableError") return new MediaError(t(`media.inUse.${what}`), "in_use");
  return new MediaError(t(`media.failed.${what}`));
}

export const canShareScreen = (): boolean => typeof navigator.mediaDevices?.getDisplayMedia === "function";

/**
 * Our own microphone, camera and screen share. Nothing is requested on page load:
 * permission prompts before anyone has joined cost more visitors than they gain.
 */
export class LocalMedia {
  /** What the lanes send: our devices, and on the screen lanes a shared file unless a screen share is on. */
  tracks: LaneTracks = emptyLanes();
  micOn = false;
  private own: LaneTracks = emptyLanes();
  private file: { video: MediaStreamTrack | null; audio: MediaStreamTrack | null } = { video: null, audio: null };

  constructor(private readonly onChange: (tracks: LaneTracks) => void) {}

  get cameraOn(): boolean { return !!this.own.camera; }
  get screenOn(): boolean { return !!this.own.screen; }
  get fileOn(): boolean { return !!(this.file.video || this.file.audio); }

  /** A local file we play for the room (or nulls when it stops). A screen share, while on, goes first. */
  setFile(video: MediaStreamTrack | null, audio: MediaStreamTrack | null): void {
    if (this.file.video === video && this.file.audio === audio) return;
    this.file = { video, audio };
    this.set({});
    this.emit();
  }

  async toggleMic(): Promise<void> {
    const t = this.own.mic;
    if (t && t.readyState === "live") {
      t.enabled = !t.enabled;
      this.micOn = t.enabled;
      this.emit();
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (err) {
      throw explain(err, "mic");
    }
    this.set({ mic: stream.getAudioTracks()[0] ?? null });
    this.micOn = true;
    this.emit();
  }

  async toggleCamera(): Promise<void> {
    if (this.own.camera) {
      this.own.camera.stop();
      this.set({ camera: null });
      this.emit();
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } } });
    } catch (err) {
      throw explain(err, "camera");
    }
    const track = stream.getVideoTracks()[0] ?? null;
    if (track) track.onended = () => { if (this.own.camera === track) { this.set({ camera: null }); this.emit(); } };
    this.set({ camera: track });
    this.emit();
  }

  async toggleScreen(): Promise<void> {
    if (this.own.screen) {
      this.stopScreen();
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: true });
    } catch (err) {
      if ((err as DOMException)?.name === "NotAllowedError") return; // user cancelled the picker
      throw explain(err, "screen");
    }
    const video = stream.getVideoTracks()[0] ?? null;
    if (video) {
      video.contentHint = "detail";
      video.onended = () => this.stopScreen(); // the browser's own "Stop sharing" bar
    }
    this.set({ screen: video, screenAudio: stream.getAudioTracks()[0] ?? null });
    this.emit();
  }

  stopAll(): void {
    for (const t of Object.values(this.own)) t?.stop();
    this.own = emptyLanes();
    this.file = { video: null, audio: null }; // the player owns these; it stops them itself
    this.tracks = emptyLanes();
    this.micOn = false;
    this.emit();
  }

  private stopScreen(): void {
    this.own.screen?.stop();
    this.own.screenAudio?.stop();
    this.set({ screen: null, screenAudio: null });
    this.emit();
  }

  private set(patch: Partial<LaneTracks>): void {
    this.own = { ...this.own, ...patch };
    const screen = !!this.own.screen;
    this.tracks = {
      ...this.own,
      screen: screen ? this.own.screen : this.file.video,
      screenAudio: screen ? this.own.screenAudio : this.file.audio,
    };
  }

  private emit(): void { this.onChange(this.tracks); }
}
