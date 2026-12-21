import type { VideoSource } from "./source";

export type PlayerStatus = "loading" | "ready" | "buffering" | "error";

/**
 * Why a player failed, as a short category for analytics (`player_error.reason`). Never a link,
 * a file name or the localized message.
 */
export type ErrorReason =
  | "api_load"      // the service's player script didn't load (blocked network, ad blocker, country filter)
  | "invalid" | "embed" | "removed" | "owner" | "other" // YouTube onError 2 / 5 / 100 / 101+150 / anything else
  | "private"       // Vimeo privacy setting
  | "offline"       // Twitch channel offline
  | "track"         // SoundCloud widget error
  | "timeout"       // Kick player never answered
  | "aborted" | "network" | "decode" | "unsupported" // HTML5 MediaError codes 1-4
  | "owner_left" | "reloaded"; // a shared file whose sharer is gone or reloaded

export interface AdapterEvents {
  /** `reason` only with "error". */
  onStatus: (status: PlayerStatus, detail?: string, reason?: ErrorReason) => void;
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
