import { t, type MessageKey } from "../i18n/index.svelte";
import type { AdapterEvents, ErrorReason, PlayerAdapter } from "./adapter";
import { isYouTubeId, type VideoSource } from "./source";

/* Minimal typing of the YouTube IFrame API surface we use. */
interface YTPlayer {
  playVideo(): void; pauseVideo(): void; seekTo(s: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number; getDuration(): number; getPlayerState(): number;
  setVolume(v: number): void; mute(): void; unMute(): void; destroy(): void;
  /** Video ids of the loaded playlist; null until the player has it. */
  getPlaylist?(): string[] | null;
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: object) => YTPlayer;
  PlayerState: { PLAYING: number; PAUSED: number; BUFFERING: number; ENDED: number };
}
declare global {
  interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }
}

let apiPromise: Promise<YTNamespace> | null = null;
function loadApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT!); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => { apiPromise = null; reject(new Error("YouTube failed to load")); };
    document.head.appendChild(s);
  });
  return apiPromise;
}

/** How many videos one playlist link puts in the queue. */
export const MAX_PLAYLIST = 50;

/**
 * The video ids of a public YouTube playlist, read by a hidden, muted player (the IFrame
 * API's getPlaylist(); no API key, nothing plays). Resolves to [] when the list is private,
 * empty, or YouTube doesn't answer in time. Never rejects.
 */
export function readYouTubePlaylist(listId: string, max = MAX_PLAYLIST, timeoutMs = 12000): Promise<string[]> {
  return loadApi().then(YT => new Promise<string[]>(resolve => {
    // Off screen rather than display:none, which can keep the iframe from loading.
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:fixed;left:-10000px;top:0;width:200px;height:200px;overflow:hidden;pointer-events:none;";
    const mount = document.createElement("div");
    host.append(mount);
    document.body.append(host);
    let player: YTPlayer | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    const read = (): string[] => {
      const list = player?.getPlaylist?.();
      return Array.isArray(list) ? [...new Set(list.filter(isYouTubeId))].slice(0, max) : [];
    };
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      const ids = read();
      if (poll) clearInterval(poll);
      clearTimeout(timer);
      try { player?.destroy(); } catch { /* already gone */ }
      host.remove();
      resolve(ids);
    };
    const timer = setTimeout(finish, timeoutMs);
    player = new YT.Player(mount, {
      width: 200,
      height: 200,
      playerVars: { listType: "playlist", list: listId, autoplay: 0, controls: 0, mute: 1, playsinline: 1 },
      events: {
        // The list can arrive a moment after onReady.
        onReady: () => { poll = setInterval(() => { if (read().length) finish(); }, 250); },
        onError: finish,
      },
    });
  })).catch(() => []);
}

const ERRORS: Record<number, MessageKey> = {
  2: "err.yt.invalid",
  5: "err.yt.embed",
  100: "err.yt.removed",
  101: "err.yt.owner",
  150: "err.yt.owner",
};

/** YouTube onError code as an analytics category. */
export function errorReason(code: number): ErrorReason {
  if (code === 2) return "invalid";
  if (code === 5) return "embed";
  if (code === 100) return "removed";
  if (code === 101 || code === 150) return "owner";
  return "other";
}

export class YouTubeAdapter implements PlayerAdapter {
  private player: YTPlayer | null = null;
  private ready = false;
  private destroyed = false;
  private pending: (() => void)[] = [];
  private states: YTNamespace["PlayerState"] | null = null;

  constructor(readonly source: VideoSource & { kind: "youtube" }, host: HTMLElement, private readonly events: AdapterEvents) {
    events.onStatus("loading");
    const mount = document.createElement("div");
    host.replaceChildren(mount);
    loadApi().then(YT => {
      if (this.destroyed) return;
      this.states = YT.PlayerState;
      this.player = new YT.Player(mount, {
        videoId: source.id,
        width: "100%",
        height: "100%",
        // Our own controls sit on top; YouTube's would let one person act without telling the others.
        playerVars: { autoplay: 0, controls: 0, disablekb: 1, rel: 0, playsinline: 1, modestbranding: 1, fs: 0, iv_load_policy: 3 },
        events: {
          onReady: () => {
            this.ready = true;
            events.onStatus("ready");
            const queued = this.pending.splice(0);
            queued.forEach(fn => fn());
          },
          onStateChange: ({ data }: { data: number }) => {
            if (data === YT.PlayerState.BUFFERING) events.onStatus("buffering");
            else if (data === YT.PlayerState.PLAYING || data === YT.PlayerState.PAUSED) events.onStatus("ready");
            else if (data === YT.PlayerState.ENDED) events.onEnded();
          },
          onError: ({ data }: { data: number }) => events.onStatus("error", t(ERRORS[data] ?? "err.cantPlayHere"), errorReason(data)),
        },
      });
    }).catch(() => events.onStatus("error", t("err.didntLoad", { service: "YouTube" }), "api_load"));
  }

  private whenReady(fn: () => void): void {
    if (this.ready) fn(); else this.pending.push(fn);
  }

  play(): Promise<boolean> {
    return new Promise(resolve => {
      this.whenReady(() => {
        this.player?.playVideo();
        // The IFrame API gives no signal when autoplay is blocked: watch whether it takes.
        // Buffering is not proof (a blocked start can buffer first), so wait for PLAYING,
        // and give up when the player settles anywhere else.
        const started = Date.now();
        const check = () => {
          if (this.destroyed) return resolve(false);
          const s = this.player?.getPlayerState();
          if (s === this.states?.PLAYING) return resolve(true);
          const waited = Date.now() - started;
          if (s === this.states?.BUFFERING && waited < 8000) return void setTimeout(check, 250);
          if (waited < 1500) return void setTimeout(check, 250);
          // Still buffering after 8 s is a slow network, not a block; the sync watchdog takes it from here.
          resolve(s === this.states?.BUFFERING);
        };
        setTimeout(check, 250);
      });
    });
  }
  pause(): void { this.whenReady(() => this.player?.pauseVideo()); }
  seek(s: number): void { this.whenReady(() => this.player?.seekTo(s, true)); }
  currentTime(): number { return this.ready ? this.player?.getCurrentTime() ?? 0 : 0; }
  duration(): number { return this.ready ? this.player?.getDuration() ?? 0 : 0; }
  isPlaying(): boolean {
    if (!this.ready || !this.states) return false;
    const s = this.player?.getPlayerState();
    return s === this.states.PLAYING || s === this.states.BUFFERING;
  }
  setVolume(volume: number, muted: boolean): void {
    this.whenReady(() => {
      this.player?.setVolume(Math.round(volume * 100));
      if (muted) this.player?.mute(); else this.player?.unMute();
    });
  }
  destroy(): void {
    this.destroyed = true;
    this.pending = [];
    this.player?.destroy();
    this.player = null;
  }
}
