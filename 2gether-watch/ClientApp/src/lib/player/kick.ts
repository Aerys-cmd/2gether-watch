import { t } from "../i18n/index.svelte";
import type { AdapterEvents, PlayerAdapter } from "./adapter";
import type { VideoSource } from "./source";

/** Kick's embed player: https://help.kick.com/en/articles/8010826-how-to-embed-your-kick-livestream */
export const KICK_PLAYER = "https://player.kick.com/";

/** The player address for a channel: Kick only reads `autoplay` and `muted` from it. */
export function kickPlayerUrl(channel: string, autoplay: boolean, muted: boolean): string {
  return `${KICK_PLAYER}${encodeURIComponent(channel)}?autoplay=${autoplay}&muted=${muted}`;
}

/** How long a player may take to load before we call it a failure (ad blockers just swallow it). */
const LOAD_TIMEOUT = 20_000;

/**
 * Kick live channels. The embed has no script API, only `autoplay` and `muted` in its address,
 * so "play" loads the channel with autoplay on and "pause" loads it again with autoplay off
 * (a live stream has only "now" anyway: playing again joins the stream where it is). Like
 * Twitch live, there is no seek. Mute is applied by reloading the player; the volume level
 * can't be set, so any level above zero plays at Kick's own volume.
 */
export class KickAdapter implements PlayerAdapter {
  readonly live = true;
  private readonly frame: HTMLIFrameElement;
  private playing = false;
  private muted = false;
  private startedAt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(readonly source: VideoSource & { kind: "kick" }, host: HTMLElement, private readonly events: AdapterEvents) {
    const f = (this.frame = document.createElement("iframe"));
    f.className = "embed-mount";
    f.title = `Kick: ${source.channel}`;
    f.allow = "autoplay; fullscreen; encrypted-media; picture-in-picture";
    f.allowFullscreen = true;
    f.referrerPolicy = "strict-origin-when-cross-origin";
    f.setAttribute("scrolling", "no");
    f.addEventListener("load", () => {
      clearTimeout(this.timer);
      events.onStatus("ready");
    });
    host.replaceChildren(f);
    this.load();
  }

  private load(): void {
    this.events.onStatus("loading");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.events.onStatus("error", t("err.didntLoad", { service: "Kick" }), "timeout"), LOAD_TIMEOUT);
    this.frame.src = kickPlayerUrl(this.source.channel, this.playing, this.muted);
  }

  play(): Promise<boolean> {
    if (!this.playing) {
      this.playing = true;
      this.startedAt = Date.now();
      this.load();
    }
    // The player can't tell us about an autoplay refusal; Kick shows its own play button then.
    return Promise.resolve(true);
  }
  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.load();
  }
  seek(): void { /* live: there is only "now" */ }
  currentTime(): number { return this.playing ? (Date.now() - this.startedAt) / 1000 : 0; }
  duration(): number { return 0; }
  isPlaying(): boolean { return this.playing; }
  setVolume(volume: number, muted: boolean): void {
    const m = muted || volume <= 0;
    if (m === this.muted) return;
    this.muted = m;
    this.load();
  }
  destroy(): void {
    clearTimeout(this.timer);
    this.playing = false;
    this.frame.src = "about:blank";
    this.frame.remove();
  }
}
