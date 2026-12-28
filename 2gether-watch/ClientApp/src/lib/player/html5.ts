import { t } from "../i18n/index.svelte";
import type { AdapterEvents, ErrorReason, PlayerAdapter } from "./adapter";
import type { VideoSource } from "./source";

/** Drive and Dropbox fail for their own reasons (sharing settings, file type); say which. */
export function errorKey(url: string): "err.drive" | "err.dropbox" | "err.html5" {
  const host = (() => { try { return new URL(url).hostname; } catch { return ""; } })();
  if (host === "drive.usercontent.google.com") return "err.drive";
  if (host === "www.dropbox.com") return "err.dropbox";
  return "err.html5";
}

/** HTML5 MediaError code (1-4) as an analytics category. */
export function mediaErrorReason(code: number | undefined): ErrorReason {
  if (code === 1) return "aborted";
  if (code === 2) return "network";
  if (code === 3) return "decode";
  return "unsupported";
}

export class Html5Adapter implements PlayerAdapter {
  constructor(readonly source: VideoSource, private readonly video: HTMLVideoElement, events: AdapterEvents) {
    events.onStatus("loading");
    video.onloadedmetadata = () => events.onStatus("ready");
    video.onwaiting = () => events.onStatus("buffering");
    video.onplaying = () => events.onStatus("ready");
    video.onended = () => events.onEnded();
    video.onerror = () => events.onStatus("error", t(errorKey(source.url)), mediaErrorReason(video.error?.code));
    video.src = source.url;
    video.load();
  }

  async play(): Promise<boolean> {
    try {
      await this.video.play();
      return true;
    } catch (err) {
      if ((err as DOMException)?.name === "NotAllowedError") return false;
      return true; // AbortError from a racing pause/seek is not a block
    }
  }
  pause(): void { this.video.pause(); }
  seek(s: number): void { this.video.currentTime = s; }
  currentTime(): number { return this.video.currentTime || 0; }
  duration(): number { return Number.isFinite(this.video.duration) ? this.video.duration : 0; }
  isPlaying(): boolean { return !this.video.paused && !this.video.ended; }
  setVolume(volume: number, muted: boolean): void { this.video.volume = volume; this.video.muted = muted; }
  destroy(): void {
    const v = this.video;
    v.onloadedmetadata = v.onwaiting = v.onplaying = v.onended = v.onerror = null;
    v.pause();
    v.removeAttribute("src");
    v.load();
  }
}
