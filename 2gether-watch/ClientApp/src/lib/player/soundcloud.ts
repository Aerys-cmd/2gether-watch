import { t } from "../i18n/index.svelte";
import type { AdapterEvents, PlayerAdapter } from "./adapter";
import { loadScript } from "./script";
import type { VideoSource } from "./source";

/* The slice of the SoundCloud Widget API we use (https://developers.soundcloud.com/docs/api/html5-widget). */
interface Widget {
  play(): void; pause(): void; seekTo(ms: number): void; setVolume(v: number): void;
  getDuration(cb: (ms: number) => void): void;
  bind(event: string, cb: (e?: { currentPosition?: number }) => void): void;
  unbind(event: string): void;
}
interface SCNamespace {
  Widget: ((iframe: HTMLIFrameElement) => Widget) & { Events: Record<string, string> };
}
declare global { interface Window { SC?: SCNamespace } }

const SDK = "https://w.soundcloud.com/player/api.js";

export class SoundCloudAdapter implements PlayerAdapter {
  private widget: Widget | null = null;
  private ready = false;
  private destroyed = false;
  private pending: (() => void)[] = [];
  private t = 0;
  private d = 0;
  private playing = false;
  private onPlay: (() => void) | null = null;
  private iframe: HTMLIFrameElement;

  constructor(readonly source: VideoSource & { kind: "soundcloud" }, host: HTMLElement, private readonly events: AdapterEvents) {
    events.onStatus("loading");
    const iframe = (this.iframe = document.createElement("iframe"));
    iframe.className = "embed-mount";
    iframe.allow = "autoplay";
    iframe.title = "SoundCloud player";
    iframe.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(source.url)}&auto_play=false&visual=true&show_comments=false&show_user=true&buying=false&sharing=false&download=false&hide_related=true&show_teaser=false`;
    host.replaceChildren(iframe);
    loadScript(SDK, () => !!window.SC?.Widget).then(() => {
      if (this.destroyed) return;
      const SC = window.SC!;
      const E = SC.Widget.Events;
      const w = SC.Widget(iframe);
      this.widget = w;
      w.bind(E.READY ?? "ready", () => {
        this.ready = true;
        w.getDuration(ms => (this.d = ms / 1000));
        events.onStatus("ready");
        this.pending.splice(0).forEach(fn => fn());
      });
      w.bind(E.PLAY_PROGRESS ?? "playProgress", e => { if (typeof e?.currentPosition === "number") this.t = e.currentPosition / 1000; });
      w.bind(E.PLAY ?? "play", () => { this.playing = true; this.onPlay?.(); events.onStatus("ready"); });
      w.bind(E.PAUSE ?? "pause", () => { this.playing = false; });
      w.bind(E.FINISH ?? "finish", () => { this.playing = false; events.onEnded(); });
      w.bind(E.ERROR ?? "error", () => events.onStatus("error", t("err.scTrack"), "track"));
    }).catch(() => events.onStatus("error", t("err.didntLoad", { service: "SoundCloud" }), "api_load"));
  }

  private whenReady(fn: () => void): void { if (this.ready) fn(); else this.pending.push(fn); }

  play(): Promise<boolean> {
    return new Promise(resolve => {
      this.whenReady(() => {
        let settled = false;
        const done = (ok: boolean) => { if (!settled) { settled = true; this.onPlay = null; resolve(ok); } };
        this.onPlay = () => done(true);
        this.widget?.play();
        setTimeout(() => done(this.playing), 2000);
      });
    });
  }
  pause(): void { this.playing = false; this.whenReady(() => this.widget?.pause()); }
  seek(s: number): void { this.t = s; this.whenReady(() => this.widget?.seekTo(Math.round(s * 1000))); }
  currentTime(): number { return this.t; }
  duration(): number { return this.d; }
  isPlaying(): boolean { return this.playing; }
  setVolume(volume: number, muted: boolean): void { this.whenReady(() => this.widget?.setVolume(muted ? 0 : Math.round(volume * 100))); }
  destroy(): void {
    this.destroyed = true;
    this.pending = [];
    try { this.widget?.pause(); } catch { /* iframe already gone */ }
    this.widget = null;
    this.iframe.remove();
  }
}
