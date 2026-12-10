/**
 * Every peer connection carries the same four transceivers, created by the side that
 * initiates the connection, in this order. Both sides then agree on what each m-line
 * is by its position alone, so turning a camera or screen share on or off is just
 * `replaceTrack` on a fixed sender: no renegotiation and no stream-id bookkeeping.
 */
export const LANES = ["mic", "camera", "screen", "screenAudio"] as const;
export type Lane = (typeof LANES)[number];

export const LANE_KIND: Record<Lane, "audio" | "video"> = {
  mic: "audio",
  camera: "video",
  screen: "video",
  screenAudio: "audio",
};

/** Upper bound for the screen-share sender, so text stays sharp. */
export const SCREEN_MAX_BITRATE_BPS = 6_000_000;

export function laneAt(index: number): Lane | null {
  return LANES[index] ?? null;
}
