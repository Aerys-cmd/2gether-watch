import type { MessageKey } from "../i18n/index.svelte";
import type { VideoSource } from "./source";

/** A ready suggestion for a room that hasn't watched anything yet. */
export interface Pick {
  /** YouTube id. */
  id: string;
  /** The video's own name, the same in every language. */
  title: string;
  kind: MessageKey;
  emoji: string;
  /** Rounded length. */
  minutes: number;
}

/**
 * Before adding one, play it in the real YouTube embed (oEmbed also says yes to videos whose
 * embed refuses to start). Prefer videos that need no language: the room may speak any of ours.
 * No live streams: the YouTube adapter syncs by position, which a live stream doesn't have.
 */
export const PICKS: readonly Pick[] = [
  { id: "aqz-KE-bpKQ", title: "Big Buck Bunny", kind: "picks.film", emoji: "🎬", minutes: 11 },
  { id: "F4neLJQC1_E", title: "Dua Lipa", kind: "picks.concert", emoji: "🎤", minutes: 16 },
  { id: "LXb3EKWsInQ", title: "Costa Rica in 4K", kind: "picks.nature", emoji: "🦜", minutes: 5 },
  { id: "w0ffwDYo00Q", title: "Simon's Cat", kind: "picks.funny", emoji: "🐈", minutes: 2 },
  { id: "FG0fTKAqZ5g", title: "All Alone in the Night", kind: "picks.space", emoji: "🌍", minutes: 3 },
  { id: "SkVqJ1SGeL0", title: "Caminandes", kind: "picks.cartoon", emoji: "🦙", minutes: 3 },
];

export const pickSource = (p: Pick): VideoSource =>
  ({ kind: "youtube", id: p.id, url: `https://www.youtube.com/watch?v=${p.id}` });
