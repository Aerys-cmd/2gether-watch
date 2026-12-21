import { t } from "../i18n/index.svelte";
import type { AdapterEvents, PlayerAdapter } from "./adapter";
import { loadScript } from "./script";
import type { VideoSource } from "./source";

/* The slice of the Twitch embed player we use (https://dev.twitch.tv/docs/embed/video-and-clips/). */
interface TwitchPlayer {
  play(): void; pause(): void; seek(s: number): void;
  getCurrentTime(): number; getDuration(): number; isPaused(): boolean; getEnded(): boolean;
  setVolume(v: number): void; setMuted(m: boolean): void;
  addEventListener(event: string, cb: () => void): void;
}
interface TwitchNS {
  Player: (new (id: string, opts: object) => TwitchPlayer) & Record<string, string>;
}
declare global { interface Window { Twitch?: TwitchNS } }

const SDK = "https://player.twitch.tv/js/embed/v1.js";

/**
 * Twitch VODs sync like any video. Live channels can't be seeked (everyone watches "now"),
 * so `live` tells the sync engine to only follow play/pause.
 */
export class TwitchAdapter implements PlayerAdapter {
  readonly live: boolean;
  private player: TwitchPlayer | null = null;
  private ready = false;
  private destroyed = false;
  private pending: (() => void)[] = [];
  private mount: HTMLElement;

  constructor(readonly source: VideoSource & { kind: "twitch" }, host: HTMLElement, private readonly events: AdapterEvents) {
    this.live = !source.video;
    events.onStatus("loading");
    const mount = (this.mount = document.createElement("div"));
    mount.className = "embed-mount";
    mount.id = `twitch-${Math.random().toString(36).slice(2, 10)}`;
    host.replaceChildren(mount);
    loadScript(SDK, () => !!window.Twitch?.Player).then(() => {
      if (this.destroyed) return;
      const T = window.Twitch!.Player;
      const p = new T(mount.id, {
        width: "100%", height: "100%", autoplay: false, muted: false, controls: false,
        parent: [location.hostname],
        ...(source.video ? { video: `v${source.video}` } : { channel: source.channel }),
      });
      this.player = p;
      p.addEventListener(T.READY ?? "ready", () => {
        this.ready = true;
        events.onStatus("ready");
        this.pending.splice(0).forEach(fn => fn());
      });
      p.addEventListener(T.PLAYING ?? "playing", () => events.onStatus("ready"));
      p.addEventListener(T.ENDED ?? "ended", () => events.onEnded());
      p.addEventListener(T.OFFLINE ?? "offline", () => events.onStatus("error", t("err.twitchOffline"), "offline"));
    }).catch(() => events.onStatus("error", t("err.didntLoad", { service: "Twitch" }), "api_load"));
  }

  private whenReady(fn: () => void): void { if (this.ready) fn(); else this.pending.push(fn); }

  play(): Promise<boolean> {
    return new Promise(resolve => {
      this.whenReady(() => {
        this.player?.play();
        // Twitch reports no autoplay refusal: see whether it took.
        setTimeout(() => resolve(!this.destroyed && !!this.player && !this.player.isPaused()), 1500);
      });
    });
  }
  pause(): void { this.whenReady(() => this.player?.pause()); }
  seek(s: number): void { if (!this.live) this.whenReady(() => this.player?.seek(s)); }
  currentTime(): number { return this.ready && this.player ? this.player.getCurrentTime() || 0 : 0; }
  duration(): number { return this.ready && this.player && !this.live ? this.player.getDuration() || 0 : 0; }
  isPlaying(): boolean { return this.ready && !!this.player && !this.player.isPaused() && !this.player.getEnded(); }
  setVolume(volume: number, muted: boolean): void {
    this.whenReady(() => { this.player?.setVolume(volume); this.player?.setMuted(muted); });
  }
  destroy(): void {
    this.destroyed = true;
    this.pending = [];
    try { this.player?.pause(); } catch { /* not ready yet */ }
    this.player = null;
    this.mount.remove();
  }
}
