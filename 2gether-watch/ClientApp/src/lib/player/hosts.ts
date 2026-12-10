import type { AdapterEvents, PlayerAdapter } from "./adapter";
import { Html5Adapter } from "./html5";
import type { VideoSource } from "./source";
import { YouTubeAdapter } from "./youtube";

/** DOM elements the Stage component mounts; adapters render into them. */
export const hosts: { yt: HTMLElement | null; video: HTMLVideoElement | null } = { yt: null, video: null };

export function createAdapter(source: VideoSource, events: AdapterEvents): PlayerAdapter {
  if (!hosts.yt || !hosts.video) throw new Error("Stage is not mounted");
  return source.kind === "youtube"
    ? new YouTubeAdapter(source, hosts.yt, events)
    : new Html5Adapter(source, hosts.video, events);
}
