import { t } from "../i18n/index.svelte";
import type { AdapterEvents, PlayerAdapter } from "./adapter";
import { loadScript } from "./script";
import { MAX_PLAYLIST, parseVideoInput, type VideoSource } from "./source";

/* The slice of the SoundCloud Widget API we use (https://developers.soundcloud.com/docs/api/html5-widget). */
interface Widget {
  play(): void; pause(): void; seekTo(ms: number): void; setVolume(v: number): void;
  getDuration(cb: (ms: number) => void): void;
  /** The tracks of a loaded set; the ones the widget hasn't needed yet come without a title or address. */
  getSounds?(cb: (sounds: Sound[]) => void): void;
  bind(event: string, cb: (e?: { currentPosition?: number }) => void): void;
  unbind(event: string): void;
}
interface Sound {
  title?: string; permalink_url?: string; sharing?: string; embeddable_by?: string; policy?: string;
  user?: { username?: string };
}
interface SCNamespace {
  Widget: ((iframe: HTMLIFrameElement) => Widget) & { Events: Record<string, string> };
}
declare global { interface Window { SC?: SCNamespace } }

const SDK = "https://w.soundcloud.com/player/api.js";

export interface SetTrack { source: VideoSource; title: string }

/** The tracks of a set we can play one by one: public, embeddable, each once, in order. */
export function playableTracks(sounds: Sound[]): SetTrack[] {
  const out = new Map<string, SetTrack>();
  for (const s of sounds) {
    if (!s.permalink_url || s.sharing === "private" || s.embeddable_by === "none" || s.policy === "BLOCK") continue;
    const r = parseVideoInput(s.permalink_url);
    if (!r.ok || r.source.kind !== "soundcloud" || out.has(r.source.url)) continue;
    const title = s.title?.trim() ?? "";
    const artist = s.user?.username?.trim();
    // Same form as SoundCloud's oEmbed titles, which single tracks get.
    out.set(r.source.url, { source: r.source, title: title && artist ? `${title} by ${artist}` : title });
  }
  return [...out.values()];
}

/**
 * The first tracks of a SoundCloud set, read by a hidden widget (getSounds(); no API key,
 * nothing plays). Resolves to [] when the set is private, empty, or SoundCloud doesn't
 * answer in time. Never rejects.
 */
export function readSoundCloudSet(url: string, max = MAX_PLAYLIST, timeoutMs = 12000): Promise<SetTrack[]> {
  return loadScript(SDK, () => !!window.SC?.Widget).then(() => new Promise<SetTrack[]>(resolve => {
    const SC = window.SC!;
    const E = SC.Widget.Events;
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:fixed;left:-10000px;top:0;overflow:hidden;pointer-events:none;";
    const iframe = document.createElement("iframe");
    iframe.tabIndex = -1;
    // The widget only looks up the tracks its list has room to show: a short one stops at
    // about 20, this one covers the 50 we take.
    iframe.style.cssText = "width:400px;height:3000px;border:0;";
    iframe.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&auto_play=false&visual=false`;
    host.append(iframe);
    document.body.append(host);

    let sounds: Sound[] = [];
    let known = 0;
    let progressAt = 0;
    let poll: ReturnType<typeof setInterval> | null = null;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (poll) clearInterval(poll);
      clearTimeout(timer);
      host.remove();
      resolve(playableTracks(sounds));
    };
    const timer = setTimeout(finish, timeoutMs);
    const w = SC.Widget(iframe);
    const read = () => w.getSounds?.(list => {
      if (done || !Array.isArray(list) || !list.length) return;
      sounds = list.slice(0, max);
      const n = sounds.filter(s => s.permalink_url).length;
      if (n > known) { known = n; progressAt = Date.now(); }
      // Tracks that are gone or blocked never get their details: don't wait for them forever.
      if (n === sounds.length || (n && Date.now() - progressAt > 3000)) finish();
    });
    w.bind(E.READY ?? "ready", () => { read(); poll ??= setInterval(read, 400); });
    // Also fires when only the first track can't play, so see whether a list comes anyway.
    w.bind(E.ERROR ?? "error", () => setTimeout(() => { if (!sounds.length) finish(); }, 1500));
  })).catch(() => []);
}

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
