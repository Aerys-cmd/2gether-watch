import type { VideoSource } from "./source";

export type PlayerStatus = "loading" | "ready" | "buffering" | "error";

export interface AdapterEvents {
  onStatus: (status: PlayerStatus, detail?: string) => void;
  onEnded: () => void;
}

/** The minimum the sync engine needs from a player. All user intent goes through our own controls. */
export interface PlayerAdapter {
  readonly source: VideoSource;
  /** A live stream: there is only "now", so position sync (seek, catch-up) is skipped. */
  readonly live?: boolean;
  play(): Promise<boolean>; // false when the browser blocked playback (autoplay policy)
  pause(): void;
  seek(seconds: number): void;
  currentTime(): number;
  duration(): number;
  isPlaying(): boolean;
  setVolume(volume: number, muted: boolean): void;
  destroy(): void;
}
