import { LANES, type Lane } from "./lanes";
import { PeerLink, emptyLanes, type LaneTracks, type RtcSignal } from "./peer-link";
import { reportError } from "../errors";

export interface MeshOptions {
  selfId: string;
  config: RTCConfiguration;
  /** Send a signal to one peer through the relay. */
  send: (to: string, signal: RtcSignal) => void;
  onChange: () => void;
  createPeerConnection?: (config: RTCConfiguration) => RTCPeerConnection;
}

export function isRtcSignal(payload: { type: string }): payload is RtcSignal & { type: string } {
  return payload.type === "rtc-description" || payload.type === "rtc-candidate";
}

/**
 * Full-mesh set of PeerLinks for one signaling session (one server-assigned peer id).
 * A signaling reconnect gives us a new id, so the app throws the mesh away and builds
 * a new one; local tracks live outside and carry over.
 *
 * Who connects to whom: the newcomer initiates to everyone already in the room
 * (they arrive in the "peers" list); existing peers create their link lazily when
 * the newcomer's first offer arrives.
 */
export class Mesh {
  readonly links = new Map<string, PeerLink>();
  private local: LaneTracks = emptyLanes();
  private closed = false;

  constructor(private readonly opts: MeshOptions) {}

  connectTo(peerId: string): void {
    if (this.closed || this.links.has(peerId)) return;
    this.links.set(peerId, this.createLink(peerId, true));
    this.opts.onChange();
  }

  async handleSignal(from: string, signal: RtcSignal): Promise<void> {
    if (this.closed) return;
    let link = this.links.get(from);
    if (!link) {
      // Only a fresh offer may open a link; stray candidates for a closed link are dropped.
      if (signal.type !== "rtc-description" || signal.description.type !== "offer") return;
      link = this.createLink(from, false);
      this.links.set(from, link);
      this.opts.onChange();
    }
    try {
      await link.handleSignal(signal);
    } catch (err) {
      console.warn(`signal from ${from} failed`, err);
      reportError(err, "mesh.handleSignal");
    }
  }

  removePeer(peerId: string): void {
    const link = this.links.get(peerId);
    if (!link) return;
    link.close();
    this.links.delete(peerId);
    this.opts.onChange();
  }

  setLocalTrack(lane: Lane, track: MediaStreamTrack | null): void {
    this.local = { ...this.local, [lane]: track };
    for (const link of this.links.values()) void link.setLocalTrack(lane, track);
  }

  setLocalTracks(tracks: LaneTracks): void {
    for (const lane of LANES) if (this.local[lane] !== tracks[lane]) this.setLocalTrack(lane, tracks[lane]);
  }

  close(): void {
    this.closed = true;
    for (const link of this.links.values()) link.close();
    this.links.clear();
  }

  private createLink(peerId: string, initiator: boolean): PeerLink {
    return new PeerLink({
      peerId,
      initiator,
      // Exactly one side of each pair is polite; ids are unique within a room.
      polite: this.opts.selfId > peerId,
      config: this.opts.config,
      localTracks: () => this.local,
      send: signal => this.opts.send(peerId, signal),
      onChange: this.opts.onChange,
      createPeerConnection: this.opts.createPeerConnection,
    });
  }
}
