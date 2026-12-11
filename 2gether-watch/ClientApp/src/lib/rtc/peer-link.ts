import { backoffDelay, type BackoffOptions } from "../signaling/backoff";
import { LANE_KIND, LANES, SCREEN_MAX_BITRATE_BPS, laneAt, type Lane } from "./lanes";
import { reportError } from "../errors";

export type LinkState = "connecting" | "connected" | "reconnecting" | "closed";

export type RtcSignal =
  | { type: "rtc-description"; description: RTCSessionDescriptionInit }
  | { type: "rtc-candidate"; candidate: RTCIceCandidateInit };

export type LaneTracks = Record<Lane, MediaStreamTrack | null>;

export const emptyLanes = (): LaneTracks => ({ mic: null, camera: null, screen: null, screenAudio: null });

export interface PeerLinkOptions {
  peerId: string;
  /** "Perfect negotiation": on an offer collision the polite side yields. Exactly one side is polite. */
  polite: boolean;
  /** The side that creates the transceivers and sends the first offer. */
  initiator: boolean;
  config: RTCConfiguration;
  localTracks: () => LaneTracks;
  send: (signal: RtcSignal) => void;
  onChange: () => void;
  /** How long "disconnected" may last before we force an ICE restart. */
  disconnectGraceMs?: number;
  /**
   * How long a new link may take to connect before the initiator restarts ICE. A pair can get
   * stuck before it ever connects (no candidates gathered, a lost candidate), and nothing else
   * would ever retry it: "disconnected"/"failed" only fire after a first connection.
   */
  connectTimeoutMs?: number;
  restartBackoff?: BackoffOptions;
  createPeerConnection?: (config: RTCConfiguration) => RTCPeerConnection;
}

const RESTART_BACKOFF: BackoffOptions = { baseMs: 1000, maxMs: 10_000, jitter: 0.2 };
const CONNECT_TIMEOUT_MS = 8000;

/**
 * One RTCPeerConnection to one remote peer, using the perfect negotiation pattern
 * (https://w3c.github.io/webrtc-pc/#perfect-negotiation-example) so offers from both
 * sides at once (an ICE restart racing a renegotiation, say) resolve instead of
 * wedging the connection. Network drops trigger an ICE restart with backoff rather
 * than leaving the user to reload.
 */
export class PeerLink {
  readonly peerId: string;
  readonly pc: RTCPeerConnection;
  readonly remote: LaneTracks = emptyLanes();
  state: LinkState = "connecting";
  /** ICE restarts since the link was last connected. */
  restarts = 0;

  private makingOffer = false;
  private ignoreOffer = false;
  private prepared = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly opts: PeerLinkOptions) {
    this.peerId = opts.peerId;
    const create = opts.createPeerConnection ?? (c => new RTCPeerConnection(c));
    this.pc = create(opts.config);
    const pc = this.pc;

    pc.onnegotiationneeded = () => void this.negotiate();
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) opts.send({ type: "rtc-candidate", candidate: candidate.toJSON() });
    };
    pc.ontrack = ({ track, transceiver }) => {
      const lane = laneAt(pc.getTransceivers().indexOf(transceiver));
      if (!lane) return;
      this.remote[lane] = track;
      opts.onChange();
    };
    pc.onconnectionstatechange = () => this.onConnectionState();

    if (opts.initiator) {
      // Adding the transceivers fires negotiationneeded, which sends the first offer.
      const local = opts.localTracks();
      for (const lane of LANES) {
        const t = pc.addTransceiver(local[lane] ?? LANE_KIND[lane], { direction: "sendrecv" });
        if (lane === "screen") void capScreenBitrate(t.sender);
      }
      this.prepared = true;
      this.armConnectTimeout();
    }
  }

  /** Initiator only, so the two sides don't both restart at once: retry ICE until the first connection. */
  private armConnectTimeout(): void {
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      const s = this.pc.connectionState;
      if (this.state === "closed" || s === "connected" || s === "closed") return;
      this.restarts++;
      reportError(new Error(`peer link stuck before connecting (connection ${s}, ice ${this.pc.iceConnectionState}, gathering ${this.pc.iceGatheringState})`), "peer-link.connectTimeout");
      this.pc.restartIce(); // new offer with fresh ICE credentials: both sides gather again
      this.opts.onChange();
      this.armConnectTimeout();
    }, this.connectTimeout());
  }

  async handleSignal(signal: RtcSignal): Promise<void> {
    const pc = this.pc;
    if (signal.type === "rtc-description") {
      const description = signal.description;
      const collision = description.type === "offer" && (this.makingOffer || pc.signalingState !== "stable");
      this.ignoreOffer = !this.opts.polite && collision;
      if (this.ignoreOffer) return;

      await pc.setRemoteDescription(description); // rolls back our own offer if we are polite
      if (description.type === "offer") {
        this.prepareAnswererLanes();
        await pc.setLocalDescription();
        this.sendDescription();
      }
      return;
    }

    try {
      await pc.addIceCandidate(signal.candidate);
    } catch (err) {
      if (!this.ignoreOffer) console.warn("addIceCandidate failed", err);
    }
  }

  /** Swap the outgoing track on one lane. No renegotiation needed. */
  async setLocalTrack(lane: Lane, track: MediaStreamTrack | null): Promise<void> {
    if (!this.prepared) return; // the answerer picks up local tracks when the offer arrives
    const transceiver = this.pc.getTransceivers()[LANES.indexOf(lane)];
    if (!transceiver || this.pc.signalingState === "closed") return;
    await transceiver.sender.replaceTrack(track);
  }

  /** "relay" when media flows through TURN, "direct" otherwise. */
  async route(): Promise<"direct" | "relay" | null> {
    const stats = await this.pc.getStats();
    let pairId: string | undefined;
    stats.forEach(r => {
      if (r.type === "transport" && r.selectedCandidatePairId) pairId = r.selectedCandidatePairId;
    });
    let localId: string | undefined;
    stats.forEach(r => {
      if (r.type === "candidate-pair" && (r.id === pairId || (!pairId && r.nominated && r.state === "succeeded")))
        localId = r.localCandidateId;
    });
    const local = localId ? stats.get(localId) : undefined;
    if (!local) return null;
    return local.candidateType === "relay" ? "relay" : "direct";
  }

  close(): void {
    this.clearRestartTimer();
    this.clearConnectTimer();
    const pc = this.pc;
    pc.onnegotiationneeded = pc.onicecandidate = pc.ontrack = pc.onconnectionstatechange = null;
    pc.close();
    this.setState("closed");
  }

  private prepareAnswererLanes(): void {
    if (this.prepared) return;
    const local = this.opts.localTracks();
    this.pc.getTransceivers().forEach((t, i) => {
      const lane = laneAt(i);
      if (!lane) return;
      t.direction = "sendrecv";
      void t.sender.replaceTrack(local[lane]);
      if (lane === "screen") void capScreenBitrate(t.sender);
    });
    this.prepared = true;
  }

  private async negotiate(): Promise<void> {
    try {
      this.makingOffer = true;
      await this.pc.setLocalDescription();
      this.sendDescription();
    } catch (err) {
      console.warn("negotiation failed", err);
      reportError(err, "peer-link.negotiate");
    } finally {
      this.makingOffer = false;
    }
  }

  private sendDescription(): void {
    const d = this.pc.localDescription;
    if (d) this.opts.send({ type: "rtc-description", description: { type: d.type, sdp: d.sdp } });
  }

  private onConnectionState(): void {
    switch (this.pc.connectionState) {
      case "connected":
        this.restarts = 0;
        this.clearRestartTimer();
        this.clearConnectTimer();
        this.setState("connected");
        break;
      case "disconnected":
        // Often recovers by itself (Wi-Fi hiccup); give it a moment before restarting ICE.
        this.setState("reconnecting");
        this.scheduleRestart(this.opts.disconnectGraceMs ?? 2500);
        break;
      case "failed":
        this.setState("reconnecting");
        this.scheduleRestart(backoffDelay(this.restarts, this.opts.restartBackoff ?? RESTART_BACKOFF));
        break;
      case "closed":
        this.setState("closed");
        break;
    }
  }

  private scheduleRestart(delayMs: number): void {
    if (this.restartTimer) return;
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      const s = this.pc.connectionState;
      if (s !== "disconnected" && s !== "failed") return;
      this.restarts++;
      this.pc.restartIce(); // fires negotiationneeded → new offer with fresh ICE credentials
      this.opts.onChange();
      // If the restart itself goes nowhere, try again.
      this.scheduleRestart(backoffDelay(this.restarts, this.opts.restartBackoff ?? RESTART_BACKOFF) + 5000);
    }, delayMs);
  }

  /** The first wait, then a growing one after each restart that didn't help. */
  private connectTimeout(): number {
    const base = this.opts.connectTimeoutMs ?? CONNECT_TIMEOUT_MS;
    return this.restarts === 0 ? base : base + backoffDelay(this.restarts, this.opts.restartBackoff ?? RESTART_BACKOFF);
  }

  private clearConnectTimer(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  private clearRestartTimer(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  private setState(state: LinkState): void {
    if (this.state === state) return;
    this.state = state;
    this.opts.onChange();
  }
}

async function capScreenBitrate(sender: RTCRtpSender): Promise<void> {
  try {
    const params = sender.getParameters();
    if (!params.encodings?.length) return; // not negotiated yet; browsers default sensibly
    params.encodings.forEach(e => (e.maxBitrate = SCREEN_MAX_BITRATE_BPS));
    await sender.setParameters(params);
  } catch {
    /* best effort */
  }
}
