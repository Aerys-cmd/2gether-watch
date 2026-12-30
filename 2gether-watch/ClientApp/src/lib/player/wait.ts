import type { Stall } from "./sync";

/**
 * "Wait for everyone": while someone's video is still loading or has run out of buffer, the
 * others hold theirs, so nobody misses a part and a new video starts together.
 *
 * Each peer says when it is stalled and when it is back (`stall`); everyone works out from that
 * whether to hold. The room's play state stays "playing" throughout: a hold is local, so a missed
 * message can't leave the room paused. Nobody is waited for longer than {@link MAX_WAIT_MS}: after
 * that (or "go on without them", a `wait` message with `skip`) the room plays on and doesn't wait
 * for that person again during this video. The room's on/off setting travels as a `wait` message
 * with a revision, like the subtitle timing.
 */
export interface StallMessage {
  type: "stall";
  /** The video that is stalled; absent when the sender is back. */
  url?: string;
  /** Where it stopped (buffering only), and at which room state, so the others can step back to it. */
  time?: number;
  at?: string;
}
export interface WaitMessage {
  type: "wait";
  on?: boolean;
  rev?: number;
  rid?: string;
  /** Peers to go on without, for this video. */
  skip?: string[];
  url?: string;
}

export const isStallMessage = (p: { type: string }): p is StallMessage => p.type === "stall";
export const isWaitMessage = (p: { type: string }): p is WaitMessage => p.type === "wait";

/** Buffering shorter than this is a hiccup, not worth stopping everyone. */
export const GRACE_MS = 1000;
/** The longest the room waits for one person. */
export const MAX_WAIT_MS = 15_000;

export interface WaitEngineOptions {
  send: (msg: StallMessage | WaitMessage, to?: string) => void;
  onChange: () => void;
  selfId: () => string | null;
  /** Peers in the room right now. */
  here: () => string[];
  mayControl: (peerId: string) => boolean;
  player: {
    /** The video that can be waited for: null for none, live streams and shared files. */
    url: () => string | null;
    playing: () => boolean;
    stall: () => Stall | null;
    /** A tag for the current room state; positions from another state don't compare. */
    state: () => string;
    hold: (on: boolean, backTo?: number) => void;
    /** The room stopped waiting for us: from now on its clock runs without us. */
    leftBehind: () => void;
  };
  /** The room gave up on these peers (may include ourselves). */
  onSkipped?: (peerIds: string[], why: "skip" | "timeout") => void;
  tag?: string;
}

export class WaitEngine {
  /** The room's setting. */
  on = true;
  /** Peers we are holding for. */
  waitingFor: string[] = [];
  /** The room is holding for us. */
  heldUp = false;

  private rev = { n: 0, by: "" };
  private readonly tag: string;
  private readonly stalls = new Map<string, StallMessage>();
  /** Who the room went on without, and for which video. */
  private readonly skipped = new Map<string, string>();
  /** What we last told the others about ourselves. */
  private said: StallMessage | null = null;
  private grace: ReturnType<typeof setTimeout> | null = null;
  private graceOver = false;
  private limit: ReturnType<typeof setTimeout> | null = null;
  private updating = false;

  constructor(private readonly opts: WaitEngineOptions) {
    this.tag = opts.tag ?? Math.random().toString(36).slice(2, 10);
  }

  /** The room would wait for us if we stalled now, so there is no need to jump ahead to catch up. */
  get waitsForMe(): boolean {
    const self = this.opts.selfId();
    return this.on && !!self && !this.isSkipped(self) && this.opts.here().length > 0;
  }

  setOn(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.rev = { n: this.rev.n + 1, by: this.tag };
    this.opts.send(this.setting());
    this.update();
    this.opts.onChange();
  }

  /** "Go on without them": for everyone, for the rest of this video. */
  skip(): void {
    const url = this.opts.player.url();
    if (!url || !this.waitingFor.length) return;
    const ids = [...this.waitingFor];
    this.opts.send({ type: "wait", skip: ids, url });
    this.giveUp(ids, url, "skip");
  }

  handle(from: string, msg: StallMessage | WaitMessage): void {
    if (msg.type === "stall") {
      if (typeof msg.url === "string") {
        this.stalls.set(from, {
          type: "stall", url: msg.url,
          ...(typeof msg.time === "number" && Number.isFinite(msg.time) && msg.time >= 0 && typeof msg.at === "string" ? { time: msg.time, at: msg.at } : {}),
        });
      } else this.stalls.delete(from);
      this.update();
      return;
    }
    if (!this.opts.mayControl(from)) return;
    if (Array.isArray(msg.skip) && typeof msg.url === "string") {
      this.giveUp(msg.skip.filter(id => typeof id === "string").slice(0, 16), msg.url, "skip");
      return;
    }
    if (typeof msg.on !== "boolean" || typeof msg.rev !== "number" || !Number.isFinite(msg.rev) || typeof msg.rid !== "string") return;
    const rid = msg.rid.slice(0, 32);
    if (msg.rev < this.rev.n || (msg.rev === this.rev.n && rid <= this.rev.by)) return;
    this.rev = { n: msg.rev, by: rid };
    this.on = msg.on;
    this.update();
    this.opts.onChange();
  }

  /** Tell a newcomer (or, after our own reconnect, everyone) the setting and whether we are stalled. */
  sendStateTo(peerId?: string): void {
    if (this.rev.n > 0) this.opts.send(this.setting(), peerId);
    if (this.said) this.opts.send(this.said, peerId);
  }

  /** Look again: our player, the room's video or who is here changed. */
  update(): void {
    if (this.updating) return; // hold() reports back through the player's own change event
    this.updating = true;
    try {
      this.announce();
      this.decide();
    } finally {
      this.updating = false;
    }
  }

  destroy(): void {
    if (this.grace) clearTimeout(this.grace);
    if (this.limit) clearTimeout(this.limit);
    this.grace = this.limit = null;
  }

  private setting(): WaitMessage { return { type: "wait", on: this.on, rev: this.rev.n, rid: this.rev.by }; }

  private isSkipped(id: string): boolean {
    const url = this.opts.player.url();
    return !!url && this.skipped.get(id) === url;
  }

  /** Say so when our own player stalls, and when it is back. */
  private announce(): void {
    const { player } = this.opts;
    const url = player.url();
    const stall = url ? player.stall() : null;
    if (stall?.kind !== "buffering") {
      if (this.grace) clearTimeout(this.grace);
      this.grace = null;
      this.graceOver = false;
    } else if (stall.first) {
      this.graceOver = true; // starting together: say so before the others have run ahead
    } else if (!this.graceOver) {
      this.grace ??= setTimeout(() => { this.grace = null; this.graceOver = true; this.update(); }, GRACE_MS);
    }
    const stalled = !!url && !!stall && (stall.kind === "loading" || this.graceOver);
    if (stalled ? this.said?.url === url : !this.said) return;
    this.said = !stalled ? null
      : stall!.kind === "buffering" ? { type: "stall", url: url!, time: stall!.time, at: player.state() }
      : { type: "stall", url: url! };
    this.opts.send(this.said ?? { type: "stall" });
  }

  /** Hold or let go, and keep the time limit running while the room really waits. */
  private decide(): void {
    const { player } = this.opts;
    const url = player.url();
    const here = this.opts.here();
    for (const id of this.stalls.keys()) if (!here.includes(id)) this.stalls.delete(id);
    for (const [id, u] of this.skipped) if (u !== url) this.skipped.delete(id);

    const waitingFor = this.on && url ? here.filter(id => this.stalls.get(id)?.url === url && !this.isSkipped(id)) : [];
    const heldUp = this.waitsForMe && !!this.said;
    // Whoever is furthest back sets the point everyone goes on from.
    const behind = waitingFor.map(id => this.stalls.get(id)!).filter(s => s.time !== undefined && s.at === player.state()).map(s => s.time!);
    player.hold(waitingFor.length > 0, behind.length ? Math.min(...behind) : undefined);

    const waiting = player.playing() && (waitingFor.length > 0 || heldUp);
    if (!waiting && this.limit) { clearTimeout(this.limit); this.limit = null; }
    if (waiting) this.limit ??= setTimeout(() => this.timeUp(), MAX_WAIT_MS);

    const changed = heldUp !== this.heldUp || waitingFor.join() !== this.waitingFor.join();
    this.waitingFor = waitingFor;
    this.heldUp = heldUp;
    if (changed) this.opts.onChange();
  }

  private timeUp(): void {
    this.limit = null;
    const url = this.opts.player.url();
    if (!url) return;
    const ids = [...this.waitingFor];
    const self = this.opts.selfId();
    if (this.heldUp && self) ids.push(self);
    // Everyone's clock runs out at about the same moment; whoever is first takes the others along.
    if (self && ids.length && this.opts.mayControl(self)) this.opts.send({ type: "wait", skip: ids, url });
    this.giveUp(ids, url, "timeout");
  }

  private giveUp(ids: string[], url: string, why: "skip" | "timeout"): void {
    if (url !== this.opts.player.url()) return;
    const self = this.opts.selfId();
    const known = [self, ...this.opts.here()];
    const fresh = ids.filter(id => known.includes(id) && !this.isSkipped(id));
    if (!fresh.length) return;
    for (const id of fresh) this.skipped.set(id, url);
    if (self && fresh.includes(self)) this.opts.player.leftBehind();
    this.opts.onSkipped?.(fresh, why);
    this.update();
  }
}
