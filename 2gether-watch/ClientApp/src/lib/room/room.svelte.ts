import { SignalingClient, signalingUrl, type ConnectionState } from "../signaling/client";
import type { ControlAction, RelayPayload, RoomControlState, ServerMessage } from "../signaling/protocol";
import { Mesh, isRtcSignal } from "../rtc/mesh";
import { emptyLanes, type LaneTracks, type LinkState } from "../rtc/peer-link";
import { fetchIceServers, hasTurn } from "../rtc/ice";
import { LocalMedia, MediaError } from "../media/local";
import { SyncEngine, isSyncMessage, type LastAction } from "../player/sync";
import { QueueEngine, fallbackTitle, fetchTitle, isQueueMessage, type QueueItem } from "../player/queue";
import { sourceFromUrl } from "../player/source";
import { parseHistory, recordWatched, type HistoryItem } from "../player/history";
import { RateLimit, isReaction, type Reaction } from "../chat/reactions";
import type { AdapterEvents, PlayerAdapter, PlayerStatus } from "../player/adapter";
import type { VideoSource } from "../player/source";
import { browserKey, clientId, hasSavedName, loadName, sanitizeName, saveName } from "./identity";
import { track } from "./analytics";

export interface Peer {
  id: string;
  clientId: string | null;
  name: string;
  mic: boolean;
  camera: boolean;
  screen: boolean;
  /** Has a video loaded, as announced in its hello. */
  video: string | null;
  link: LinkState | "waiting";
  tracks: LaneTracks;
  /** Left the room moments ago; shown as "Reconnecting…" until it returns or times out. */
  ghost: boolean;
}

export type ChatItem =
  | { kind: "message"; id: number; from: "self" | string; name: string; text: string; ts: number }
  | { kind: "system"; id: number; text: string; ts: number };

export interface SyncView {
  source: VideoSource | null;
  status: PlayerStatus | "idle";
  error: string | null;
  blocked: boolean;
  /** Playing without sound until the first tap (browser autoplay policy). */
  autoMuted: boolean;
  playing: boolean;
  lastAction: (LastAction & { name: string }) | null;
}

export type RoomStatus =
  | { kind: "connecting" }
  | { kind: "alone" }
  | { kind: "ok"; watching: number }
  | { kind: "peer-reconnecting"; names: string[] }
  | { kind: "reconnecting" }
  | { kind: "offline"; attempt: number }
  | { kind: "blocked" }
  | { kind: "full" }
  | { kind: "kicked" };

interface Hello {
  type: "hello";
  name: string;
  clientId: string;
  mic: boolean;
  camera: boolean;
  screen: boolean;
  video: string | null;
  /** true when this hello answers ours; answering again would loop. */
  reply?: boolean;
}

const GHOST_MS = 20_000;
const OFFLINE_AFTER_MS = 4_000;
const MAX_CHAT = 300;

export interface RoomDeps {
  createAdapter: (source: VideoSource, events: AdapterEvents) => PlayerAdapter;
}

/**
 * Everything one participant knows about the room, as reactive state for the UI:
 * signaling (with reconnect), the WebRTC mesh, local media, chat and video sync.
 */
export class Room {
  readonly roomId: string;
  readonly clientId = clientId();

  name = $state(loadName());
  /** First visit: still "Guest 123", so the room asks what to call them (once). */
  askName = $state(!hasSavedName());
  connection = $state<ConnectionState | "full" | "kicked">("connecting");
  /** Who owns the room and who may steer the player (from the server). */
  control = $state<RoomControlState>({ owners: [], granted: [], locked: false });
  selfId = $state<string | null>(null);
  peers = $state<Peer[]>([]);
  chat = $state<ChatItem[]>([]);
  local = $state({ mic: false, camera: false, screen: false, tracks: emptyLanes() });
  mediaError = $state<string | null>(null);
  sync = $state<SyncView>({ source: null, status: "idle", error: null, blocked: false, autoMuted: false, playing: false, lastAction: null });
  /** The shared "up next" list. */
  queue = $state<QueueItem[]>([]);
  /** What this room watched in the last day, most recent first (kept by the server, topped up live). */
  history = $state<HistoryItem[]>([]);
  /** Emoji floating over the video right now. */
  reactions = $state<{ id: number; emoji: Reaction; name: string; x: number }[]>([]);
  usingTurn = $state(false);
  offlineAttempt = $state(0);
  private offlineSince = $state<number | null>(null);
  private now = $state(Date.now());

  private signaling: SignalingClient | null = null;
  private mesh: Mesh | null = null;
  private iceServers: RTCIceServer[] = [];
  private readonly media: LocalMedia;
  readonly engine: SyncEngine;
  readonly queueEngine: QueueEngine;
  private ghostTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private clock: ReturnType<typeof setInterval> | null = null;
  private chatSeq = 0;
  private lastSourceUrl: string | null = null;
  private titles = new Map<string, string>();
  private reactionSeq = 0;
  private readonly reactionLimit = new RateLimit(5, 2000);
  private everHadPeer = false;
  // Funnel bookkeeping for the end-of-visit summary.
  private readonly openedAt = Date.now();
  readonly role: "creator" | "guest";
  private maxPeers = 0;
  private reconnects = 0;
  private hadVideo = false;
  private summarySent = false;

  constructor(roomId: string, deps: RoomDeps) {
    this.roomId = roomId;
    let created: string | null = null;
    try { created = sessionStorage.getItem("2gw_created"); } catch { /* private mode */ }
    this.role = created === roomId ? "creator" : "guest";
    this.media = new LocalMedia(tracks => this.onLocalTracks(tracks));
    this.engine = new SyncEngine({
      send: (msg, to) => this.relay(msg, to),
      createAdapter: deps.createAdapter,
      onChange: () => this.refreshSync(),
      onFinished: () => this.playNext(),
      defersTo: from => !this.canControl && this.hasControl(from),
    });
    this.queueEngine = new QueueEngine({
      send: (msg, to) => this.relay(msg, to),
      onChange: () => (this.queue = [...this.queueEngine.items]),
    });
  }

  // ── Derived view state ──────────────────────────────────────────────────────
  get present(): Peer[] { return this.peers.filter(p => !p.ghost); }

  /** I own the room: I can lock the player, hand out control and remove people. */
  get isOwner(): boolean { return !!this.selfId && this.control.owners.includes(this.selfId); }
  /** I may play, pause, seek, change the video and edit the queue right now. */
  get canControl(): boolean { return this.hasControl(this.selfId); }
  isPeerOwner(id: string): boolean { return this.control.owners.includes(id); }
  isPeerGranted(id: string): boolean { return this.control.granted.includes(id); }
  hasControl(id: string | null): boolean {
    if (!this.control.locked) return true;
    return !!id && (this.control.owners.includes(id) || this.control.granted.includes(id));
  }
  /** The owner's name, for "Ayşe locked the player" hints. */
  get hostName(): string {
    const id = this.control.owners.find(o => o !== this.selfId);
    return (id && this.peers.find(p => p.id === id)?.name) || "The host";
  }

  get status(): RoomStatus {
    if (this.connection === "full") return { kind: "full" };
    if (this.connection === "kicked") return { kind: "kicked" };
    if (this.connection === "connecting" && !this.selfId) return { kind: "connecting" };
    if (this.connection === "reconnecting") {
      const since = this.offlineSince ?? this.now;
      return this.now - since > OFFLINE_AFTER_MS ? { kind: "offline", attempt: this.offlineAttempt } : { kind: "reconnecting" };
    }
    const shaky = this.peers.filter(p => p.ghost || p.link === "reconnecting").map(p => p.name);
    if (shaky.length) return { kind: "peer-reconnecting", names: shaky };
    if (this.sync.blocked) return { kind: "blocked" };
    if (this.present.length === 0) return { kind: "alone" };
    return { kind: "ok", watching: this.present.length + 1 };
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────────
  async start(): Promise<void> {
    track("room_open", { role: this.role });
    this.clock = setInterval(() => (this.now = Date.now()), 1000);
    this.iceServers = await fetchIceServers();
    this.usingTurn = hasTurn(this.iceServers);
    this.signaling = new SignalingClient({
      url: signalingUrl(window.location),
      roomId: this.roomId,
      key: browserKey(),
      onStateChange: s => this.onConnection(s),
      onMessage: m => this.onServer(m),
    });
    this.signaling.connect();
    window.addEventListener("pagehide", this.onPageHide);
  }

  destroy(): void {
    window.removeEventListener("pagehide", this.onPageHide);
    if (this.clock) clearInterval(this.clock);
    for (const t of this.ghostTimers.values()) clearTimeout(t);
    this.mesh?.close();
    this.signaling?.close();
    this.engine.destroy();
    this.queueEngine.destroy();
    this.media.stopAll();
  }

  /** Try now instead of waiting for the next backoff step. */
  retryNow(): void {
    this.signaling?.close();
    this.signaling?.connect();
  }

  // ── User actions ────────────────────────────────────────────────────────────
  async toggleMic(): Promise<void> { await this.mediaAction(() => this.media.toggleMic()); }
  async toggleCamera(): Promise<void> { await this.mediaAction(() => this.media.toggleCamera()); }
  async toggleScreen(): Promise<void> { await this.mediaAction(() => this.media.toggleScreen()); }

  /** Owner only: lock/unlock the player, give or take control, make someone else host, remove someone. */
  roomControl(action: ControlAction, peer?: string): void {
    if (!this.isOwner) return;
    this.relay(peer ? { type: "room-control", action, peer } : { type: "room-control", action });
    if (action === "lock" || action === "unlock" || action === "kick") track(`room_${action}`);
  }

  play(): void { if (this.allowed()) this.engine.play(); }
  pause(): void { if (this.allowed()) this.engine.pause(); }
  seek(time: number): void { if (this.allowed()) this.engine.seek(time); }

  /** Whether I may change the player; tells me why not when the room is locked. */
  private allowed(): boolean {
    if (this.canControl) return true;
    this.mediaError = `${this.hostName} locked the player. Ask in chat, or paste a link there to suggest it.`;
    return false;
  }

  loadVideo(source: VideoSource): void {
    if (!this.allowed()) return;
    this.hadVideo = true;
    this.engine.load(source);
    track("video_loaded", { kind: source.kind, peers: this.present.length });
  }

  /** Add a video to the end of the shared queue (its YouTube title is looked up first). */
  async addToQueue(source: VideoSource): Promise<void> {
    if (!this.allowed()) return;
    const title = await fetchTitle(source);
    if (this.queueEngine.add(source, title, this.name)) track("queue_add", { kind: source.kind, length: this.queueEngine.length });
    else this.mediaError = "The queue is full (100 videos).";
  }

  /** Play a queued video now (the next one when no id is given). */
  playNext(id?: string): void {
    if (!this.canControl) { if (id) this.allowed(); return; }
    const item = this.queueEngine.take(id);
    const source = item ? sourceFromUrl(item.url) : null;
    if (!source) return;
    this.hadVideo = true;
    this.engine.load(source, true);
  }

  removeFromQueue(id: string): void { if (this.allowed()) this.queueEngine.remove(id); }
  moveInQueue(id: string, to: number): void { if (this.allowed()) this.queueEngine.move(id, to); }

  sendChat(text: string): void {
    const clean = text.trim().slice(0, 2000);
    if (!clean) return;
    this.relay({ type: "chat", text: clean, name: this.name, ts: Date.now() });
    this.pushChat({ kind: "message", id: ++this.chatSeq, from: "self", name: this.name, text: clean, ts: Date.now() });
    track("chat_sent");
  }

  /** Send an emoji reaction that floats over everyone's video. */
  react(emoji: Reaction): void {
    if (!this.reactionLimit.allow("self")) return;
    this.relay({ type: "react", emoji });
    this.showReaction(emoji, "You");
    track("reaction", { emoji });
  }

  private showReaction(emoji: Reaction, name: string): void {
    const id = ++this.reactionSeq;
    if (this.reactions.length >= 24) this.reactions.shift();
    this.reactions.push({ id, emoji, name, x: 8 + Math.random() * 30 });
    setTimeout(() => { this.reactions = this.reactions.filter(r => r.id !== id); }, 2600);
  }

  rename(name: string): void {
    const clean = saveName(name);
    if (!clean) return;
    this.askName = false;
    if (clean === this.name) return;
    this.name = clean;
    this.broadcastHello();
  }

  leave(): void {
    track("room_leave", { peers: this.present.length });
    this.sendSummary();
    this.destroy();
  }

  /** One event per visit with the numbers the retention funnel needs. */
  private sendSummary(): void {
    if (this.summarySent) return;
    this.summarySent = true;
    track("room_session", {
      role: this.role,
      duration_s: Math.round((Date.now() - this.openedAt) / 1000),
      max_peers: this.maxPeers,
      had_video: this.hadVideo,
      reconnects: this.reconnects,
      turn_available: this.usingTurn,
    });
  }

  // ── Signaling ───────────────────────────────────────────────────────────────
  private onConnection(s: ConnectionState): void {
    if (this.connection === "full" || this.connection === "kicked") return;
    this.connection = s;
    if (s === "reconnecting") {
      this.offlineSince ??= Date.now();
      this.offlineAttempt++;
      if (this.offlineAttempt === 1) {
        this.reconnects++;
        track("signaling_reconnect");
      }
    } else if (s === "open") {
      this.offlineSince = null;
      this.offlineAttempt = 0;
    }
  }

  private onServer(msg: ServerMessage): void {
    switch (msg.kind) {
      case "room-full":
        this.connection = "full";
        track("room_full");
        break;
      case "kicked":
        this.connection = "kicked";
        track("room_kicked");
        this.mesh?.close();
        this.mesh = null;
        this.engine.destroy();
        this.media.stopAll();
        break;
      case "room-state":
        this.onControl(msg.state);
        break;
      case "self":
        this.selfId = msg.peerId;
        this.rebuildMesh(msg.peerId);
        break;
      case "peers":
        // Fresh session (first join or after our own reconnect): everyone listed keeps their id.
        this.peers = this.peers.filter(p => p.ghost || msg.peerIds.includes(p.id));
        for (const id of msg.peerIds) {
          this.upsertPeer(id);
          this.mesh?.connectTo(id);
        }
        this.broadcastHello();
        break;
      case "peer-joined":
        this.upsertPeer(msg.peerId);
        this.sendHello(msg.peerId, false);
        this.engine.sendStateTo(msg.peerId);
        this.queueEngine.sendStateTo(msg.peerId);
        break;
      case "peer-left":
        this.onPeerLeft(msg.peerId);
        break;
      case "relay":
        this.onRelay(msg.from, msg.payload);
        break;
    }
  }

  private onRelay(from: string, payload: RelayPayload): void {
    if (isRtcSignal(payload)) {
      void this.mesh?.handleSignal(from, payload);
      return;
    }
    if (isSyncMessage(payload)) {
      this.engine.handleRemote(from, payload);
      return;
    }
    if (payload.type === "history" && from === "server") {
      const items = parseHistory(payload.items);
      if (items) {
        // Anything we saw start while the list was on its way stays on top.
        let merged = items;
        for (const h of [...this.history].reverse()) merged = recordWatched(merged, h.url, h.title, h.at);
        this.history = merged;
        for (const h of this.history) void this.resolveTitle(h.url);
      }
      return;
    }
    if (isQueueMessage(payload)) {
      this.queueEngine.handleRemote(payload);
      return;
    }
    if (payload.type === "hello") {
      this.onHello(from, payload as unknown as Hello);
      return;
    }
    if (payload.type === "react") {
      if (!isReaction(payload.emoji) || !this.reactionLimit.allow(from)) return;
      this.showReaction(payload.emoji, this.peers.find(p => p.id === from)?.name ?? "Someone");
      return;
    }
    if (payload.type === "chat") {
      const text = typeof payload.text === "string" ? payload.text.slice(0, 2000) : "";
      if (!text) return;
      const peer = this.peers.find(p => p.id === from);
      const name = peer?.name ?? sanitizeName(payload.name, "Someone");
      this.pushChat({ kind: "message", id: ++this.chatSeq, from, name, text, ts: Date.now() });
    }
  }

  private onHello(from: string, h: Hello): void {
    const cid = typeof h.clientId === "string" ? h.clientId.slice(0, 64) : null;
    const peer = this.upsertPeer(from);
    const returning = cid ? this.peers.find(p => p.ghost && p.clientId === cid) : undefined;
    const wasNamed = peer.clientId !== null;

    peer.clientId = cid;
    peer.name = sanitizeName(h.name, peer.name);
    peer.mic = !!h.mic;
    peer.camera = !!h.camera;
    peer.screen = !!h.screen;
    peer.video = typeof h.video === "string" ? h.video : null;

    if (returning) {
      this.dropGhost(returning.id);
    } else if (!wasNamed) {
      this.system(`${peer.name} joined`);
      if (!this.everHadPeer) {
        this.everHadPeer = true;
        track("first_peer_joined", { role: this.role, wait_s: Math.round((Date.now() - this.openedAt) / 1000) });
      }
      this.maxPeers = Math.max(this.maxPeers, this.present.length);
    }
    // Someone arrived without a video while we have one (e.g. we were the one who
    // reconnected and the room had emptied): share ours.
    if (!h.reply && !peer.video && this.engine.source) this.engine.sendStateTo(from);
    if (!h.reply) this.sendHello(from, true);
  }

  private onControl(next: RoomControlState): void {
    const was = { locked: this.control.locked, owner: this.isOwner, can: this.canControl, known: this.control.owners.length > 0 };
    this.control = next;
    if (!was.known) return; // first state after joining: nothing changed from my point of view
    if (next.locked !== was.locked) {
      this.system(next.locked ? "The player is locked: only the host and people they choose can control it" : "The player is unlocked: anyone can control it");
    } else if (next.locked && this.canControl !== was.can && !this.isOwner) {
      this.system(this.canControl ? "You can now control the player" : "You no longer control the player");
    }
    if (this.isOwner && !was.owner) this.system("You're the host now");
  }

  private onPeerLeft(id: string): void {
    this.mesh?.removePeer(id);
    const peer = this.peers.find(p => p.id === id);
    if (!peer) return;
    if (!peer.clientId) {
      this.peers = this.peers.filter(p => p.id !== id);
      return;
    }
    // Keep a ghost: most "leaves" are reloads or network drops that come straight back.
    peer.ghost = true;
    peer.link = "reconnecting";
    peer.tracks = emptyLanes();
    this.ghostTimers.set(id, setTimeout(() => {
      this.dropGhost(id);
      this.system(`${peer.name} left`);
    }, GHOST_MS));
  }

  private dropGhost(id: string): void {
    const t = this.ghostTimers.get(id);
    if (t) clearTimeout(t);
    this.ghostTimers.delete(id);
    this.peers = this.peers.filter(p => p.id !== id);
  }

  private upsertPeer(id: string): Peer {
    let peer = this.peers.find(p => p.id === id);
    if (!peer) {
      this.peers.push({
        id, clientId: null, name: "Someone", mic: false, camera: false, screen: false,
        video: null, link: "waiting", tracks: emptyLanes(), ghost: false,
      });
      peer = this.peers[this.peers.length - 1]!; // the reactive proxy, not the raw object
    }
    return peer;
  }

  private hello(reply: boolean): Hello {
    return {
      type: "hello", name: this.name, clientId: this.clientId,
      mic: this.local.mic, camera: this.local.camera, screen: this.local.screen,
      video: this.engine.source?.url ?? null, reply,
    };
  }

  private broadcastHello(): void { this.relay({ ...this.hello(true), reply: true }); }
  private sendHello(to: string, reply: boolean): void { this.relay(this.hello(reply), to); }

  private relay(payload: object, to?: string): void {
    this.signaling?.send(to ? { ...payload, to } : payload);
  }

  // ── Mesh ────────────────────────────────────────────────────────────────────
  private rebuildMesh(selfId: string): void {
    this.mesh?.close();
    this.mesh = new Mesh({
      selfId,
      // No iceCandidatePoolSize: with a pool, Chrome sometimes never surfaces a single candidate on the
      // answering side (seen in CI: gathering stuck, ICE "new" forever), so the pair never connects.
      config: { iceServers: this.iceServers, bundlePolicy: "max-bundle" },
      send: (to, signal) => this.relay(signal, to),
      onChange: () => this.refreshLinks(),
    });
    this.mesh.setLocalTracks(this.media.tracks);
  }

  private refreshLinks(): void {
    const mesh = this.mesh;
    if (!mesh) return;
    for (const peer of this.peers) {
      const link = mesh.links.get(peer.id);
      if (!link) continue;
      if (peer.link !== link.state) {
        if (link.state === "connected" && peer.link !== "connected") void this.reportRoute(peer.id);
        if (link.state === "reconnecting") track("peer_reconnecting");
        peer.link = link.state;
      }
      peer.tracks = { ...link.remote };
    }
  }

  private async reportRoute(peerId: string): Promise<void> {
    const route = await this.mesh?.links.get(peerId)?.route().catch(() => null);
    track("peer_connected", { route: route ?? "unknown", turn_available: this.usingTurn });
  }

  // ── Media, sync, chat helpers ───────────────────────────────────────────────
  private async mediaAction(fn: () => Promise<void>): Promise<void> {
    this.mediaError = null;
    try {
      await fn();
    } catch (err) {
      this.mediaError = err instanceof MediaError ? err.message : "Something went wrong with your camera or mic.";
    }
  }

  private onLocalTracks(tracks: LaneTracks): void {
    this.local = { mic: this.media.micOn, camera: this.media.cameraOn, screen: this.media.screenOn, tracks };
    this.mesh?.setLocalTracks(tracks);
    this.broadcastHello();
  }

  private refreshSync(): void {
    const e = this.engine;
    if (e.source) this.hadVideo = true;
    if (e.source && e.source.url !== this.lastSourceUrl) {
      const url = e.source.url;
      this.history = recordWatched(this.history, url, this.titles.get(url) ?? fallbackTitle(e.source), Date.now());
      void this.resolveTitle(url);
    }
    this.lastSourceUrl = e.source?.url ?? null;
    const la = e.lastAction;
    this.sync = {
      source: e.source,
      status: e.status,
      error: e.error,
      blocked: e.blocked,
      autoMuted: e.autoMuted,
      playing: e.playing,
      lastAction: la ? { ...la, name: la.by === "self" ? "You" : this.peers.find(p => p.id === la.by)?.name ?? "Someone" } : null,
    };
  }

  /** Looks up a history entry's real title once (YouTube/Vimeo/SoundCloud oEmbed). */
  private async resolveTitle(url: string): Promise<void> {
    if (this.titles.has(url)) return this.applyTitle(url);
    const source = sourceFromUrl(url);
    if (!source) return;
    this.titles.set(url, fallbackTitle(source));
    this.titles.set(url, await fetchTitle(source));
    this.applyTitle(url);
  }

  private applyTitle(url: string): void {
    const title = this.titles.get(url);
    const h = this.history.find(i => i.url === url);
    if (title && h && h.title !== title) h.title = title;
  }

  private system(text: string): void {
    this.pushChat({ kind: "system", id: ++this.chatSeq, text, ts: Date.now() });
  }

  private pushChat(item: ChatItem): void {
    this.chat.push(item);
    if (this.chat.length > MAX_CHAT) this.chat.splice(0, this.chat.length - MAX_CHAT);
  }

  private onPageHide = (): void => {
    this.sendSummary();
    this.signaling?.close();
  };
}
