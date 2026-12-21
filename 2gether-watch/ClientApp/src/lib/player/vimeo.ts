import { t } from "../i18n/index.svelte";
import type { AdapterEvents, PlayerAdapter } from "./adapter";
import { loadScript } from "./script";
import type { VideoSource } from "./source";

/* The slice of the Vimeo Player SDK we use (https://developer.vimeo.com/player/sdk). */
interface VimeoPlayer {
  play(): Promise<void>; pause(): Promise<void>; setCurrentTime(s: number): Promise<number>;
  getDuration(): Promise<number>; setVolume(v: number): Promise<number>; setMuted(m: boolean): Promise<boolean>;
  on(event: string, cb: (data: { seconds?: number; duration?: number; message?: string; name?: string }) => void): void;
  ready(): Promise<void>; destroy(): Promise<void>;
}
declare global { interface Window { Vimeo?: { Player: new (el: HTMLElement, opts: object) => VimeoPlayer } } }

const SDK = "https://player.vimeo.com/api/player.js";

export class VimeoAdapter implements PlayerAdapter {
  private player: VimeoPlayer | null = null;
  private t = 0;
  private d = 0;
  private playing = false;
  private destroyed = false;

  constructor(readonly source: VideoSource & { kind: "vimeo" }, host: HTMLElement, private readonly events: AdapterEvents) {
    events.onStatus("loading");
    const mount = document.createElement("div");
    mount.className = "embed-mount";
    host.replaceChildren(mount);
    loadScript(SDK, () => !!window.Vimeo?.Player).then(() => {
      if (this.destroyed) return;
      const p = new window.Vimeo!.Player(mount, {
        url: source.url, controls: false, autoplay: false, playsinline: true, dnt: true, responsive: false,
        width: mount.clientWidth || 640, height: mount.clientHeight || 360,
      });
      this.player = p;
      p.on("loaded", () => { void p.getDuration().then(d => (this.d = d)); events.onStatus("ready"); });
      p.on("timeupdate", e => { this.t = e.seconds ?? this.t; if (e.duration) this.d = e.duration; });
      p.on("seeked", e => { this.t = e.seconds ?? this.t; });
      p.on("play", () => { this.playing = true; events.onStatus("ready"); });
      p.on("pause", () => { this.playing = false; });
      p.on("bufferstart", () => events.onStatus("buffering"));
      p.on("bufferend", () => events.onStatus("ready"));
      p.on("ended", () => { this.playing = false; events.onEnded(); });
      p.on("error", e => {
        if (e.name === "NotAllowedError") return; // autoplay refusal: play() reports it
        const priv = e.name === "PrivacyError";
        events.onStatus("error", priv ? t("err.vimeoPrivate") : t("err.vimeo"), priv ? "private" : "other");
      });
    }).catch(() => events.onStatus("error", t("err.didntLoad", { service: "Vimeo" }), "api_load"));
  }

  async play(): Promise<boolean> {
    const p = await this.whenPlayer();
    if (!p) return false;
    try { await p.play(); this.playing = true; return true; }
    catch (err) { return (err as { name?: string })?.name !== "NotAllowedError"; }
  }
  pause(): void { this.playing = false; void this.whenPlayer().then(p => p?.pause().catch(() => {})); }
  seek(s: number): void { this.t = s; void this.whenPlayer().then(p => p?.setCurrentTime(s).catch(() => {})); }
  currentTime(): number { return this.t; }
  duration(): number { return this.d; }
  isPlaying(): boolean { return this.playing; }
  setVolume(volume: number, muted: boolean): void {
    void this.whenPlayer().then(p => { if (!p) return; void p.setVolume(volume).catch(() => {}); void p.setMuted(muted).catch(() => {}); });
  }
  destroy(): void {
    this.destroyed = true;
    void this.player?.destroy().catch(() => {});
    this.player = null;
  }

  /** The player once the SDK says it can take commands (null if destroyed meanwhile). */
  private async whenPlayer(): Promise<VimeoPlayer | null> {
    for (let i = 0; i < 100 && !this.player && !this.destroyed; i++) await new Promise(r => setTimeout(r, 100));
    const p = this.player;
    if (!p) return null;
    try { await p.ready(); } catch { return null; }
    return this.destroyed ? null : p;
  }
}
