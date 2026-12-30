import { t } from "../i18n/index.svelte";
import { SignalingClient, signalingUrl, type ConnectionState } from "../signaling/client";
import type { ControlAction, RelayPayload, RoomControlState, ServerMessage } from "../signaling/protocol";
import { Mesh, isRtcSignal } from "../rtc/mesh";
import { emptyLanes, type LaneTracks, type LinkState } from "../rtc/peer-link";
import { fetchIceServers, hasTurn } from "../rtc/ice";
import { LocalMedia, MediaError, type MediaKind } from "../media/local";
import { SyncEngine, isSyncMessage, type LastAction } from "../player/sync";
import { MAX_QUEUE, QueueEngine, fallbackTitle, fetchTitle, fetchTitles, isQueueMessage, type QueueItem } from "../player/queue";
import { readSoundCloudSet } from "../player/soundcloud";
import { readYouTubePlaylist } from "../player/youtube";
import { MAX_PLAYLIST, fileSource, isFileUrl, sourceFromUrl, type PlaylistLink } from "../player/source";
import { LocalFileAdapter, RemoteFileAdapter, canShareFile, probeFile, type RemoteFileState } from "../player/file";
import { errorKey } from "../player/html5";
import { checkVideoLink } from "../player/linkCheck";
import { parseHistory, recordWatched, type HistoryItem } from "../player/history";
import { SubtitleLinkError, fetchSubtitleLink, nameFromLink, subtitleLink } from "../player/subtitleUrl";
import { MAX_SUBTITLE_BYTES, SubtitleState, decodeSubtitleBytes, isSubsMessage, parseSubtitles, type SubtitleTrack } from "../player/subtitles";
import { WaitEngine, isStallMessage, isWaitMessage } from "../player/wait";
import { RateLimit, isReaction, type Reaction } from "../chat/reactions";
import type { AdapterEvents, PlayerAdapter, PlayerStatus } from "../player/adapter";
import type { VideoSource } from "../player/source";
import { browserKey, clientId, hasSavedName, loadName, sanitizeName, saveName } from "./identity";
import {
  bucket, crossedMilestones, noteRoomVisit, noteTogetherVisit, setVisitorProperties, track,
  type VideoVia, type VisitorStats,
} from "./analytics";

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
  /** Playing, but standing still while the room waits for someone. */
  held: boolean;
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
/** A peer whose link hasn't connected after this long is reported as a connection failure. */
const CONNECT_FAIL_MS = 20_000;

export interface RoomDeps {
  createAdapter: (source: VideoSource, events: AdapterEvents) => PlayerAdapter;
  /** The <video> a shared file plays in (the Stage's own). */
  videoElement?: () => HTMLVideoElement | null;
}

/** Why sharing a file didn't start, for the message and analytics. */
export type FileShareFailure = "unsupported" | "cant_play";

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
  /** A short "it worked" line (e.g. a playlist went into the queue); clears itself. */
  notice = $state<string | null>(null);
  /** A pasted link turned out not to be a video: why. The room stays on what it was watching. */
  badLink = $state<string | null>(null);
  /** A direct link is being tried out before the room gets it (set only once it takes a moment). */
  linkChecking = $state(false);
  /** A playlist link is being read. */
  playlistLoading = $state(false);
  sync = $state<SyncView>({ source: null, status: "idle", error: null, blocked: false, autoMuted: false, playing: false, held: false, lastAction: null });
  /** The room's setting: hold the video while someone's is loading or buffering. */
  waitForAll = $state(true);
  /** The peers the video is held for right now. */
  private waitingIds = $state<string[]>([]);
  /** The others are holding the video for us. */
  holdingUp = $state(false);
  /** The shared "up next" list. */
  queue = $state<QueueItem[]>([]);
  /** What this room watched in the last day, most recent first (kept by the server, topped up live). */
  history = $state<HistoryItem[]>([]);
  /** Subtitles someone loaded for the current video (shown only while that video plays). */
  subtitles = $state.raw<SubtitleTrack | null>(null);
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
  readonly wait: WaitEngine;
  private ghostTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private clock: ReturnType<typeof setInterval> | null = null;
  private chatSeq = 0;
  private lastSourceUrl: string | null = null;
  private titles = new Map<string, string>();
  private reactionSeq = 0;
  private readonly reactionLimit = new RateLimit(5, 2000);
  private everHadPeer = false;
  /** Who was already in the room when we arrived: they are "here", not "joined". */
  private foundOnArrival = new Set<string>();
  // Funnel bookkeeping for the end-of-visit summary.
  private readonly openedAt = Date.now();
  readonly role: "creator" | "guest";
  private maxPeers = 0;
  private reconnects = 0;
  private hadVideo = false;
  private summarySent = false;
  private visitor: VisitorStats | null = null;
  /** Seconds a video played while someone else was here (the number that matters most). */
  private togetherS = 0;
  /** Seconds a video played at all, alone or not. */
  private watchS = 0;
  private videosLoaded = 0;
  private chatsSent = 0;
  private reactionsSent = 0;
  private lastTick = Date.now();
  /** When each not-yet-connected peer first showed up, for the connect timer and `connect_s`. */
  private linkSince = new Map<string, number>();
  private linkFailReported = new Set<string>();
  private lastError: string | null = null;
  private wasBlocked = false;
  private mediaUsed = new Set<MediaKind>();
  /** Files picked in this page, by token (the object URL dies with the page, so a reload loses them). */
  private files = new Map<string, string>();
  private fileAdapter: RemoteFileAdapter | null = null;
  private readonly subs = new SubtitleState();

  constructor(roomId: string, deps: RoomDeps) {
    this.roomId = roomId;
    let created: string | null = null;
    try { created = sessionStorage.getItem("2gw_created"); } catch { /* private mode */ }
    this.role = created === roomId ? "creator" : "guest";
    this.media = new LocalMedia(tracks => this.onLocalTracks(tracks));
    this.engine = new SyncEngine({
      send: (msg, to) => this.relay(msg, to),
      createAdapter: (source, events) => this.createAdapter(deps, source, events),
      onChange: () => this.refreshSync(),
      onFinished: () => this.onVideoFinished(),
      defersTo: from => !this.canControl && this.hasControl(from),
      waitsForMe: () => this.wait.waitsForMe,
    });
    this.wait = new WaitEngine({
      send: (msg, to) => this.relay(msg, to),
      onChange: () => this.refreshWait(),
      selfId: () => this.selfId,
      here: () => this.present.map(p => p.id),
      mayControl: id => this.hasControl(id),
      player: {
        url: () => this.engine.waitUrl,
        playing: () => this.engine.playing,
        stall: () => this.engine.stall,
        state: () => this.engine.state,
        hold: (on, backTo) => this.engine.hold(on, backTo),
        leftBehind: () => this.engine.leftBehind(),
      },
      onSkipped: (ids, why) => this.onWentOn(ids, why),
    });
    this.queueEngine = new QueueEngine({
      send: (msg, to) => this.relay(msg, to),
      onChange: () => (this.queue = [...this.queueEngine.items]),
      voter: this.clientId,
      canEdit: () => this.canControl,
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
    return (id && this.peers.find(p => p.id === id)?.name) || t("theHost");
  }

  /** Names of the people the playing video is held for; empty when it isn't. */
  get waitingFor(): string[] {
    if (!this.sync.playing) return [];
    return this.present.filter(p => this.waitingIds.includes(p.id)).map(p => p.name);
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

  /**
   * People we couldn't open a direct connection to for {@link CONNECT_FAIL_MS} while one of us
   * has a camera or mic on: their camera and voice won't reach us (strict NAT, no TURN), but
   * video sync and chat go through the server and keep working. Say so instead of a silent tile.
   */
  get noCall(): string[] {
    const someoneOn = this.local.mic || this.local.camera;
    return this.present
      .filter(p => p.link !== "connected" && (someoneOn || p.mic || p.camera))
      .filter(p => { const since = this.linkSince.get(p.id); return since !== undefined && this.now - since >= CONNECT_FAIL_MS; })
      .map(p => p.name);
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────────
  async start(): Promise<void> {
    this.visitor = noteRoomVisit();
    setVisitorProperties(this.visitor);
    track("room_open", {
      role: this.role,
      visits: bucket(this.visitor.visits),
      returning: this.visitor.visits > 1,
      days_since_first: this.visitor.days,
    });
    this.clock = setInterval(() => this.tick(), 1000);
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
    if (this.finishTimer) clearTimeout(this.finishTimer);
    for (const t of this.ghostTimers.values()) clearTimeout(t);
    this.mesh?.close();
    this.signaling?.close();
    this.engine.destroy();
    this.queueEngine.destroy();
    this.wait.destroy();
    this.media.stopAll();
    for (const url of this.files.values()) URL.revokeObjectURL(url);
    this.files.clear();
  }

  /** Try now instead of waiting for the next backoff step. */
  retryNow(): void {
    this.signaling?.close();
    this.signaling?.connect();
  }

  // ── User actions ────────────────────────────────────────────────────────────
  async toggleMic(): Promise<void> { await this.mediaAction("mic", () => this.media.toggleMic()); }
  async toggleCamera(): Promise<void> { await this.mediaAction("camera", () => this.media.toggleCamera()); }
  async toggleScreen(): Promise<void> { await this.mediaAction("screen", () => this.media.toggleScreen()); }

  /** Owner only: lock/unlock the player, give or take control, make someone else host, remove someone. */
  roomControl(action: ControlAction, peer?: string): void {
    if (!this.isOwner) return;
    this.relay(peer ? { type: "room-control", action, peer } : { type: "room-control", action });
    track(`room_${action}`);
  }

  /**
   * Play a file from this device for everyone: it streams from here over the peer connections
   * (the screen-share lanes), nothing is uploaded. Returns why not, if it didn't start.
   */
  async shareFile(file: File): Promise<FileShareFailure | null> {
    if (!this.allowed()) return null;
    this.newPick();
    this.mediaError = null;
    const fail = (reason: FileShareFailure): FileShareFailure => {
      this.mediaError = t(reason === "unsupported" ? "file.unsupported" : "file.cantPlay");
      track("file_share_failed", { reason });
      return reason;
    };
    if (!canShareFile()) return fail("unsupported");
    const url = URL.createObjectURL(file);
    const probe = await probeFile(url);
    if (!probe.ok) { URL.revokeObjectURL(url); return fail("cant_play"); }
    // One file at a time: the previous pick (if any) stops when this one loads.
    for (const old of this.files.values()) URL.revokeObjectURL(old);
    this.files.clear();
    const token = Math.random().toString(36).slice(2, 12).padEnd(8, "0");
    this.files.set(token, url);
    const source = fileSource(token, this.clientId, file.name, probe.duration);
    this.hadVideo = true;
    this.engine.load(source);
    this.trackVideo(source, "file");
    track("file_shared", { peers: this.present.length, length_min: Math.round(probe.duration / 60), size_mb: Math.round(file.size / 1_048_576) });
    return null;
  }

  private createAdapter(deps: RoomDeps, source: VideoSource, events: AdapterEvents): PlayerAdapter {
    this.fileAdapter = null;
    if (source.kind !== "file") {
      this.media.setFile(null, null);
      return deps.createAdapter(source, events);
    }
    const video = deps.videoElement?.();
    if (!video) throw new Error("Stage is not mounted");
    const objectUrl = source.owner === this.clientId ? this.files.get(source.token) : undefined;
    if (objectUrl) return new LocalFileAdapter(source, objectUrl, video, events, f => this.media.setFile(f.video, f.audio));
    this.media.setFile(null, null);
    const adapter = new RemoteFileAdapter(source, video, events);
    this.fileAdapter = adapter;
    queueMicrotask(() => this.feedFile());
    return adapter;
  }

  /** Points the shared-file player at the sharer's stream, or says why there is none. */
  private feedFile(): void {
    const a = this.fileAdapter;
    if (!a || this.engine.player !== a) return;
    a.update(this.fileState(a.source.owner));
  }

  private fileState(owner: string): RemoteFileState {
    if (owner === this.clientId) return { kind: "gone", self: true };
    const sharer = this.peers.find(p => p.clientId === owner && !p.ghost);
    if (!sharer) {
      // Still learning who is who (hellos on their way), or they dropped and may come back.
      const unsure = this.peers.some(p => p.clientId === null || (p.ghost && p.clientId === owner));
      return unsure || this.connection !== "open" ? { kind: "waiting" } : { kind: "gone", self: false };
    }
    if (sharer.screen || sharer.link !== "connected") return { kind: "waiting" };
    return { kind: "streaming", video: sharer.tracks.screen, audio: sharer.tracks.screenAudio };
  }

  /**
   * Show a subtitle file over the current video for everyone. It is read here and its cues go
   * to the others over the relay; nothing is uploaded. False (and a message) when it can't be read.
   */
  async loadSubtitles(file: File): Promise<boolean> {
    if (!this.allowed()) return false;
    this.mediaError = null;
    if (!this.engine.source?.url) return this.subtitlesFailed("subs.noVideo", "no_video");
    if (file.size > MAX_SUBTITLE_BYTES) return this.subtitlesFailed("subs.tooBig", "too_big");
    return this.useSubtitleBytes(new Uint8Array(await file.arrayBuffer()), file.name, file.name.replace(/\.[^.]+$/, ""), "file");
  }

  /** Subtitles from a pasted link (`.srt` / `.vtt` / `.ass`), for everyone. */
  async loadSubtitleLink(raw: string): Promise<boolean> {
    if (!this.allowed()) return false;
    this.mediaError = null;
    if (!this.engine.source?.url) return this.subtitlesFailed("subs.noVideo", "no_video");
    const link = subtitleLink(raw);
    if (!link) return this.subtitlesFailed("subs.badLink", "bad_link");
    let bytes: Uint8Array;
    try {
      bytes = await fetchSubtitleLink(link);
    } catch (e) {
      const reason = e instanceof SubtitleLinkError ? e.reason : "unreachable";
      if (reason === "too_big") return this.subtitlesFailed("subs.tooBig", "too_big");
      if (reason === "not_subtitles") return this.subtitlesFailed("subs.unreadable", "unreadable");
      return this.subtitlesFailed("subs.linkFailed", "unreachable");
    }
    // The file name decides the format only when the text doesn't (an .ass link served as text).
    const file = link.pathname.split("/").pop() ?? "";
    return this.useSubtitleBytes(bytes, file, nameFromLink(link), "link");
  }

  private subtitlesFailed(key: "subs.tooBig" | "subs.unreadable" | "subs.noVideo" | "subs.badLink" | "subs.linkFailed", reason: string): false {
    this.mediaError = t(key);
    track("subtitles_failed", { reason });
    return false;
  }

  private useSubtitleBytes(bytes: Uint8Array, fileName: string, name: string, via: "file" | "link"): boolean {
    // The video may have changed while a link was downloading: the subtitles go with the one playing now.
    const url = this.engine.source?.url;
    if (!url) return this.subtitlesFailed("subs.noVideo", "no_video");
    const parsed = parseSubtitles(decodeSubtitleBytes(bytes), fileName);
    if (!parsed) return this.subtitlesFailed("subs.unreadable", "unreadable");
    for (const m of this.subs.set({ url, name, by: this.name, cues: parsed.cues })) this.relay(m);
    this.subtitles = this.subs.track;
    track("subtitles_loaded", { format: parsed.format, peers: this.present.length, kind: this.engine.source?.kind ?? "none", via });
    return true;
  }

  /** Move everyone's subtitle lines `delta` seconds later (negative: earlier), for a file that is a bit off. */
  shiftSubtitles(delta: number): void {
    if (!this.allowed() || !this.subtitles) return;
    const msgs = this.subs.shift(delta);
    if (!msgs.length) return;
    for (const m of msgs) this.relay(m);
    this.subtitles = this.subs.track;
    this.trackShift();
  }

  /** One analytics event per burst of timing presses (people tap several times in a row). */
  private shiftTimer: ReturnType<typeof setTimeout> | null = null;
  private trackShift(): void {
    if (this.shiftTimer) clearTimeout(this.shiftTimer);
    this.shiftTimer = setTimeout(() => {
      this.shiftTimer = null;
      const offset = this.subtitles?.offset ?? 0;
      track("subtitles_shifted", { direction: offset > 0 ? "later" : offset < 0 ? "earlier" : "reset", seconds: Math.abs(offset) });
    }, 3000);
  }

  /** Take the subtitles off for everyone. */
  clearSubtitles(): void {
    if (!this.allowed() || !this.subtitles) return;
    for (const m of this.subs.set(null)) this.relay(m);
    this.subtitles = null;
  }

  /** One tap on a ready suggestion: it starts for everyone, unlike a pasted link, which waits for play. */
  playPick(source: VideoSource): void {
    if (!this.allowed()) return;
    this.loadVideo(source, "pick");
    this.engine.play();
  }

  play(): void { if (this.allowed()) this.engine.play(); }
  pause(): void { if (this.allowed()) this.engine.pause(); }
  seek(time: number): void { if (this.allowed()) this.engine.seek(time); }

  /** Whether the room holds the video when someone's falls behind (for everyone). */
  setWaitForAll(on: boolean): void {
    if (!this.allowed() || on === this.wait.on) return;
    this.wait.setOn(on);
    track("wait_set", { on });
  }

  /** Stop waiting for whoever we are waiting for, for the rest of this video. */
  goOnWithout(): void { if (this.allowed()) this.wait.skip(); }

  private onWentOn(ids: string[], why: "skip" | "timeout"): void {
    if (this.selfId && ids.includes(this.selfId)) {
      this.reportWait(why === "skip" ? "skipped" : "timeout");
      this.system(t("wait.wentOnYou"));
    }
    const names = this.peers.filter(p => ids.includes(p.id)).map(p => p.name);
    if (names.length) this.system(t("wait.wentOn", { names: names.join(", ") }));
  }

  /** When the others began to wait for us, for the one event that says how it went. */
  private heldUpSince: number | null = null;
  private reportWait(outcome: "ready" | "skipped" | "timeout"): void {
    if (this.heldUpSince === null) return;
    const seconds = Math.round((Date.now() - this.heldUpSince) / 1000);
    this.heldUpSince = null;
    if (seconds >= 1) track("room_waited", { kind: this.engine.source?.kind ?? "none", seconds, outcome, peers: this.present.length });
  }

  private refreshWait(): void {
    this.waitForAll = this.wait.on;
    this.waitingIds = [...this.wait.waitingFor];
    this.holdingUp = this.wait.heldUp && this.engine.playing;
    if (this.holdingUp) this.heldUpSince ??= Date.now();
    else this.reportWait("ready");
  }

  /** Whether I may change the player; tells me why not when the room is locked. */
  private allowed(): boolean {
    if (this.canControl) return true;
    this.mediaError = t("err.lockedLoad", { host: this.hostName });
    return false;
  }

  /** `via` says where the pick came from (the video box, a chat link, history…), for analytics only. */
  loadVideo(source: VideoSource, via: VideoVia = "picker"): void {
    if (!this.allowed()) return;
    const pick = this.newPick();
    if (source.kind !== "html5") { this.startVideo(source, via); return; }
    void this.linkPlays(source.url, via, "play", () => pick === this.pickSeq).then(plays => {
      if (plays && this.allowed()) this.startVideo(source, via);
    });
  }

  private startVideo(source: VideoSource, via: VideoVia): void {
    this.hadVideo = true;
    this.engine.load(source);
    this.trackVideo(source, via);
  }

  /** Counts what this person chose to watch, so a link still being tried gives way to a newer choice. */
  private pickSeq = 0;
  private newPick(): number {
    this.badLink = null;
    return ++this.pickSeq;
  }

  private slowChecks = 0;
  /**
   * Any web address can be pasted as a "video link", and one that isn't a video would stop the
   * whole room. So a direct link is tried here first; if it doesn't open, only this person hears.
   * `current` says whether the answer still matters.
   */
  private async linkPlays(url: string, via: VideoVia, action: "play" | "queue", current: () => boolean = () => true): Promise<boolean> {
    let slow = false;
    const timer = setTimeout(() => { slow = true; this.slowChecks++; this.linkChecking = true; }, 400);
    const check = await checkVideoLink(url);
    clearTimeout(timer);
    if (slow) this.linkChecking = --this.slowChecks > 0;
    if (!current()) return false;
    if (check.result !== "bad") return true;
    const key = errorKey(url);
    this.badLink = t(key === "err.html5" ? "link.notVideo" : key);
    track("link_rejected", { via, action, reason: check.reason });
    return false;
  }

  /** Add a video to the end of the shared queue (its YouTube title is looked up first). */
  async addToQueue(source: VideoSource, via: VideoVia = "picker"): Promise<void> {
    if (!this.allowed()) return;
    this.badLink = null;
    // Two links added in a row keep their order, however long each one takes to look up.
    const before = this.lastAdd;
    let added = () => {};
    this.lastAdd = new Promise<void>(resolve => (added = resolve));
    try {
      const [plays, title] = await Promise.all([source.kind !== "html5" || this.linkPlays(source.url, via, "queue"), fetchTitle(source), before]);
      if (plays && this.allowed()) this.enqueue(source, title, via);
    } finally {
      added();
    }
  }
  private lastAdd: Promise<void> = Promise.resolve();

  private enqueue(source: VideoSource, title: string, via: VideoVia): void {
    if (this.queueEngine.add(source, title, this.name)) track("queue_add", { kind: source.kind, length: this.queueEngine.length, via });
    else this.mediaError = t("queue.full");
  }

  /**
   * A YouTube playlist or SoundCloud set link: its videos or tracks (up to 50) go to the end of the queue. With
   * `playFirst` (nothing playing yet, or "Play now") the first one plays right away instead.
   */
  async addPlaylist(list: PlaylistLink, playFirst: boolean, via: VideoVia = "picker"): Promise<void> {
    if (!this.allowed() || this.playlistLoading) return;
    this.mediaError = null;
    this.playlistLoading = true;
    try {
      const music = list.service === "soundcloud";
      // SoundCloud hands over the titles with the list; YouTube's are looked up below.
      const entries: { source: VideoSource; title?: string }[] = music
        ? await readSoundCloudSet(list.url)
        : (await readYouTubePlaylist(list.id)).map(id => ({ source: { kind: "youtube", id, url: `https://www.youtube.com/watch?v=${id}` } }));
      if (!entries.length) { this.mediaError = t(music ? "playlist.scEmpty" : "playlist.empty"); return; }
      if (!this.canControl) return;
      const first = playFirst ? entries.shift()! : null;
      if (first) this.loadVideo(first.source, via);
      const space = Math.min(MAX_PLAYLIST, MAX_QUEUE - this.queueEngine.length);
      const rest = entries.slice(0, Math.max(0, space));
      const titles = music ? rest.map(e => e.title ?? "") : await fetchTitles(rest.map(e => e.source));
      const added = this.canControl ? this.queueEngine.addMany(rest.map(({ source }, i) => ({ source, title: titles[i]! })), this.name) : 0;
      if (rest.length && !added) { this.mediaError = t("queue.full"); return; }
      track("playlist_add", { count: added + (first ? 1 : 0), played: first ? "yes" : "no", via });
      if (added && music) this.showNotice(t(first ? "playlist.scReady" : "playlist.scAdded", { n: added }));
      else if (added) this.showNotice(t(first ? "playlist.ready" : "playlist.added", { n: added }));
    } finally {
      this.playlistLoading = false;
    }
  }

  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private showNotice(text: string): void {
    this.notice = text;
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => (this.notice = null), 5000);
  }

  /**
   * The video ended here. It ends for everyone at about the same moment, and if every peer
   * took the next item at once the queue would lose one (two peers each take a different
   * "first" item as their updates cross). So one peer moves the room on: the lowest id among
   * those who may control the player goes first, each other waits its turn and steps in only
   * if the room is still on the finished video (that peer left or lagged).
   */
  private onVideoFinished(): void {
    const ended = this.engine.source?.url;
    if (!ended || !this.selfId || !this.canControl || this.queueEngine.length === 0) return;
    const ids = [this.selfId, ...this.present.map(p => p.id).filter(id => this.hasControl(id))].sort();
    const turn = this.finishTimer;
    if (turn) clearTimeout(turn);
    this.finishTimer = setTimeout(() => {
      this.finishTimer = null;
      if (this.engine.source?.url === ended && !this.engine.playing) this.playNext(undefined, true);
    }, ids.indexOf(this.selfId) * Room.FINISH_TURN_MS);
  }
  private finishTimer: ReturnType<typeof setTimeout> | null = null;
  static readonly FINISH_TURN_MS = 1500;

  /** Play a queued video now (the next one when no id is given; `auto` when the last one ended). */
  playNext(id?: string, auto = false): void {
    if (!this.canControl) { if (id) this.allowed(); return; }
    const item = this.queueEngine.take(id);
    const source = item ? sourceFromUrl(item.url) : null;
    if (!source) return;
    if (!auto) this.newPick();
    this.hadVideo = true;
    this.engine.load(source, true);
    this.trackVideo(source, auto ? "auto_next" : "queue");
  }

  private trackVideo(source: VideoSource, via: VideoVia): void {
    this.videosLoaded++;
    track("video_loaded", { kind: source.kind, peers: this.present.length, via, nth: this.videosLoaded });
  }

  removeFromQueue(id: string): void { if (this.allowed()) this.queueEngine.remove(id); }
  moveInQueue(id: string, to: number): void { if (this.allowed()) this.queueEngine.move(id, to); }
  /** Vote for a queued video to play sooner (or take the vote back); most votes go first. */
  voteInQueue(id: string, on: boolean): void {
    if (!this.allowed()) return;
    this.queueEngine.vote(id, on);
    const item = this.queueEngine.items.find(i => i.id === id);
    track("queue_vote", { on, votes: item?.votes?.length ?? 0, length: this.queueEngine.length });
  }

  sendChat(text: string): void {
    const clean = text.trim().slice(0, 2000);
    if (!clean) return;
    this.relay({ type: "chat", text: clean, name: this.name, ts: Date.now() });
    this.pushChat({ kind: "message", id: ++this.chatSeq, from: "self", name: this.name, text: clean, ts: Date.now() });
    this.chatsSent++;
    track("chat_sent", { peers: this.present.length, has_link: /https?:\/\//i.test(clean) });
  }

  /** Send an emoji reaction that floats over everyone's video. */
  react(emoji: Reaction): void {
    if (!this.reactionLimit.allow("self")) return;
    this.relay({ type: "react", emoji });
    this.showReaction(emoji, t("you"));
    this.reactionsSent++;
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
    track("name_set", { from_prompt: this.askName });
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
      together_s: this.togetherS,
      watch_s: this.watchS,
      videos: this.videosLoaded,
      chats: this.chatsSent,
      reactions: this.reactionsSent,
      returning: (this.visitor?.visits ?? 1) > 1,
    });
  }

  /** Once a second: the clock for the UI, watch time, and peers that never connect. */
  private tick(): void {
    const now = Date.now();
    this.now = now;
    // Count whole seconds only while the page is actually running (a sleeping laptop doesn't watch).
    const step = Math.min(5, Math.round((now - this.lastTick) / 1000));
    this.lastTick = now;
    if (step <= 0) return;
    if (this.engine.playing && !this.engine.held && this.engine.source) {
      this.watchS += step;
      if (this.present.some(p => p.link === "connected")) {
        const before = this.togetherS;
        this.togetherS += step;
        for (const minutes of crossedMilestones(before, this.togetherS))
          track("watch_together", { minutes, kind: this.engine.source.kind, peers: this.present.length, role: this.role });
      }
    }
    for (const [id, since] of this.linkSince) {
      if (now - since < CONNECT_FAIL_MS || this.linkFailReported.has(id)) continue;
      this.linkFailReported.add(id);
      track("peer_connect_failed", { turn_available: this.usingTurn, peers: this.present.length });
    }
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
      if (this.offlineSince !== null) track("signaling_reconnected", { offline_s: Math.round((Date.now() - this.offlineSince) / 1000) });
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
        if (!this.everHadPeer) this.foundOnArrival = new Set(msg.peerIds);
        for (const id of msg.peerIds) {
          this.upsertPeer(id);
          this.mesh?.connectTo(id);
        }
        this.broadcastHello();
        this.wait.update();
        this.wait.sendStateTo();
        break;
      case "peer-joined":
        this.upsertPeer(msg.peerId);
        this.sendHello(msg.peerId, false);
        this.engine.sendStateTo(msg.peerId);
        this.queueEngine.sendStateTo(msg.peerId);
        this.sendSubtitlesTo(msg.peerId);
        this.wait.sendStateTo(msg.peerId);
        this.wait.update();
        break;
      case "peer-left":
        this.onPeerLeft(msg.peerId);
        this.wait.update();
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
      // The server's memory of the room can't bring back a file: it lived in someone's (old) page.
      if (from === "server" && typeof payload.url === "string" && isFileUrl(payload.url)) return;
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
    if (isSubsMessage(payload)) {
      if (!this.subs.receive(payload)) return;
      this.subtitles = this.subs.track;
      // Catching up as a newcomer is silent; someone adding them while we're here is worth a line.
      if (this.subtitles && payload.live) this.system(t("subs.added", { name: this.peers.find(p => p.id === from)?.name ?? t("someone") }));
      return;
    }
    if (isStallMessage(payload) || isWaitMessage(payload)) {
      if (from !== "server") this.wait.handle(from, payload);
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
      this.showReaction(payload.emoji, this.peers.find(p => p.id === from)?.name ?? t("someone"));
      return;
    }
    if (payload.type === "chat") {
      const text = typeof payload.text === "string" ? payload.text.slice(0, 2000) : "";
      if (!text) return;
      const peer = this.peers.find(p => p.id === from);
      const name = peer?.name ?? sanitizeName(payload.name, t("someone"));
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

    if (peer.link !== "connected" && !this.linkSince.has(from)) this.linkSince.set(from, Date.now());
    if (returning) {
      this.dropGhost(returning.id);
    } else if (!wasNamed) {
      this.system(t(this.foundOnArrival.has(from) ? "chat.here" : "chat.joined", { name: peer.name }));
      if (!this.everHadPeer) {
        this.everHadPeer = true;
        track("first_peer_joined", { role: this.role, wait_s: Math.round((Date.now() - this.openedAt) / 1000) });
        const together = noteTogetherVisit();
        if (this.visitor) setVisitorProperties({ ...this.visitor, together });
      }
      this.maxPeers = Math.max(this.maxPeers, this.present.length);
    }
    // Someone arrived without a video while we have one (e.g. we were the one who
    // reconnected and the room had emptied): share ours.
    if (!h.reply && !peer.video && this.engine.source) this.engine.sendStateTo(from);
    if (!h.reply) this.sendHello(from, true);
    this.feedFile();
  }

  private onControl(next: RoomControlState): void {
    const was = { locked: this.control.locked, owner: this.isOwner, can: this.canControl, known: this.control.owners.length > 0 };
    this.control = next;
    if (!was.known) return; // first state after joining: nothing changed from my point of view
    if (next.locked !== was.locked) {
      this.system(next.locked ? t("chat.locked") : t("chat.unlocked"));
    } else if (next.locked && this.canControl !== was.can && !this.isOwner) {
      this.system(this.canControl ? t("chat.gotControl") : t("chat.lostControl"));
    }
    if (this.isOwner && !was.owner) this.system(t("chat.nowHost"));
  }

  private onPeerLeft(id: string): void {
    this.mesh?.removePeer(id);
    this.linkSince.delete(id);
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
    this.feedFile();
    this.ghostTimers.set(id, setTimeout(() => {
      this.dropGhost(id);
      this.system(t("chat.left", { name: peer.name }));
    }, GHOST_MS));
  }

  private dropGhost(id: string): void {
    this.linkSince.delete(id);
    const t = this.ghostTimers.get(id);
    if (t) clearTimeout(t);
    this.ghostTimers.delete(id);
    this.peers = this.peers.filter(p => p.id !== id);
    this.feedFile();
  }

  private upsertPeer(id: string): Peer {
    let peer = this.peers.find(p => p.id === id);
    if (!peer) {
      this.peers.push({
        id, clientId: null, name: t("someone"), mic: false, camera: false, screen: false,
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

  /**
   * A newcomer gets the room's subtitles from one of us, not from all (a film's worth is ~100 KB):
   * whoever has the lowest id among those already here.
   */
  private sendSubtitlesTo(peerId: string): void {
    if (!this.subs.track || !this.selfId) return;
    const here = [this.selfId, ...this.present.map(p => p.id).filter(id => id !== peerId)].sort();
    if (here[0] !== this.selfId) return;
    for (const m of this.subs.state()) this.relay(m, peerId);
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
        if (link.state === "connected" && peer.link !== "connected") {
          const since = this.linkSince.get(peer.id);
          this.linkSince.delete(peer.id);
          void this.reportRoute(peer.id, since);
        }
        if (link.state === "reconnecting") track("peer_reconnecting");
        peer.link = link.state;
      }
      peer.tracks = { ...link.remote };
    }
    this.feedFile();
  }

  private async reportRoute(peerId: string, since: number | undefined): Promise<void> {
    const route = await this.mesh?.links.get(peerId)?.route().catch(() => null);
    const params: Record<string, string | number | boolean> = { route: route ?? "unknown", turn_available: this.usingTurn };
    if (since !== undefined) params.connect_s = Math.round((Date.now() - since) / 1000);
    // Connected after we already counted it as failed: the timer was too short, not the network.
    if (this.linkFailReported.has(peerId)) params.late = true;
    track("peer_connected", params);
  }

  // ── Media, sync, chat helpers ───────────────────────────────────────────────
  private async mediaAction(kind: MediaKind, fn: () => Promise<void>): Promise<void> {
    this.mediaError = null;
    const wasOn = this.local[kind];
    try {
      await fn();
      if (!wasOn && this.local[kind] && !this.mediaUsed.has(kind)) {
        this.mediaUsed.add(kind);
        track("media_on", { kind, peers: this.present.length });
      }
    } catch (err) {
      this.mediaError = err instanceof MediaError ? err.message : t("media.generic");
      track("media_error", { kind, reason: err instanceof MediaError ? err.reason : "other" });
    }
  }

  private onLocalTracks(tracks: LaneTracks): void {
    this.local = { mic: this.media.micOn, camera: this.media.cameraOn, screen: this.media.screenOn, tracks };
    this.mesh?.setLocalTracks(tracks);
    this.broadcastHello();
  }

  private refreshSync(): void {
    this.showSync();
    // The player's state decides whether the room waits, and a hold in turn changes the player.
    this.wait.update();
    this.refreshWait();
  }

  private showSync(): void {
    const e = this.engine;
    if (e.source) this.hadVideo = true;
    if (e.source && e.source.url !== this.lastSourceUrl && e.source.kind !== "file") {
      const url = e.source.url;
      this.history = recordWatched(this.history, url, this.titles.get(url) ?? fallbackTitle(e.source), Date.now());
      void this.resolveTitle(url);
    }
    this.lastSourceUrl = e.source?.url ?? null;
    if (e.error && e.error !== this.lastError && e.source) track("player_error", { kind: e.source.kind, reason: e.errorReason ?? "unknown" });
    this.lastError = e.error;
    if (e.blocked && !this.wasBlocked && e.source) track("autoplay_blocked", { kind: e.source.kind });
    this.wasBlocked = e.blocked;
    const la = e.lastAction;
    this.sync = {
      source: e.source,
      status: e.status,
      error: e.error,
      blocked: e.blocked,
      autoMuted: e.autoMuted,
      playing: e.playing,
      held: e.held && e.playing,
      lastAction: la ? { ...la, name: la.by === "self" ? t("you") : this.peers.find(p => p.id === la.by)?.name ?? t("someone") } : null,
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
