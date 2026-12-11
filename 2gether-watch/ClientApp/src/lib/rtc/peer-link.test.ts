import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PeerLink } from "./peer-link";

vi.mock("../errors", () => ({ reportError: vi.fn() }));

/** Just enough of RTCPeerConnection for the link's timers. */
class FakePc {
  connectionState: RTCPeerConnectionState = "new";
  iceConnectionState: RTCIceConnectionState = "new";
  iceGatheringState: RTCIceGatheringState = "gathering";
  signalingState: RTCSignalingState = "stable";
  restartIce = vi.fn();
  onnegotiationneeded: (() => void) | null = null;
  onicecandidate: unknown = null;
  ontrack: unknown = null;
  onconnectionstatechange: (() => void) | null = null;
  private transceivers: unknown[] = [];
  addTransceiver() { const t = { sender: { getParameters: () => ({ encodings: [] }), setParameters: async () => {} } }; this.transceivers.push(t); return t; }
  getTransceivers() { return this.transceivers; }
  close() { this.connectionState = "closed"; }
  set(state: RTCPeerConnectionState) { this.connectionState = state; this.onconnectionstatechange?.(); }
}

function link(initiator: boolean) {
  const pc = new FakePc();
  const l = new PeerLink({
    peerId: "p", polite: true, initiator, config: {}, localTracks: () => ({ mic: null, camera: null, screen: null, screenAudio: null }),
    send: () => {}, onChange: () => {}, connectTimeoutMs: 8000, restartBackoff: { baseMs: 1000, maxMs: 1000, jitter: 0 },
    createPeerConnection: () => pc as unknown as RTCPeerConnection,
  });
  return { l, pc };
}

describe("PeerLink before its first connection", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("restarts ICE when the pair never connects, and keeps trying", () => {
    const { pc } = link(true);
    vi.advanceTimersByTime(7999);
    expect(pc.restartIce).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(pc.restartIce).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(9000);
    expect(pc.restartIce).toHaveBeenCalledTimes(2);
  });

  it("stops once connected, and never fires on the answering side or after close", () => {
    const a = link(true);
    a.pc.set("connected");
    vi.advanceTimersByTime(60_000);
    expect(a.pc.restartIce).not.toHaveBeenCalled();

    const b = link(false);
    vi.advanceTimersByTime(60_000);
    expect(b.pc.restartIce).not.toHaveBeenCalled();

    const c = link(true);
    c.l.close();
    vi.advanceTimersByTime(60_000);
    expect(c.pc.restartIce).not.toHaveBeenCalled();
  });
});
