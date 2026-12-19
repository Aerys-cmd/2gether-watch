import type { AdapterEvents, PlayerAdapter } from "./adapter";
import { Html5Adapter } from "./html5";
import { KickAdapter } from "./kick";
import { SoundCloudAdapter } from "./soundcloud";
import type { VideoSource } from "./source";
import { TwitchAdapter } from "./twitch";
import { VimeoAdapter } from "./vimeo";
import { YouTubeAdapter } from "./youtube";

/** DOM elements the Stage component mounts; adapters render into them. */
export const hosts: { yt: HTMLElement | null; video: HTMLVideoElement | null; embed: HTMLElement | null } = { yt: null, video: null, embed: null };

export function createAdapter(source: VideoSource, events: AdapterEvents): PlayerAdapter {
  if (!hosts.yt || !hosts.video || !hosts.embed) throw new Error("Stage is not mounted");
  switch (source.kind) {
    case "youtube": return new YouTubeAdapter(source, hosts.yt, events);
    case "vimeo": return new VimeoAdapter(source, hosts.embed, events);
    case "twitch": return new TwitchAdapter(source, hosts.embed, events);
    case "soundcloud": return new SoundCloudAdapter(source, hosts.embed, events);
    case "kick": return new KickAdapter(source, hosts.embed, events);
    case "html5": return new Html5Adapter(source, hosts.video, events);
    case "file": throw new Error("shared files are played by the Room");
  }
}
