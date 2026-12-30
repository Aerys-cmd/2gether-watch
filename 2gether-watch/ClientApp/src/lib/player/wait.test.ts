import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdapterEvents, PlayerAdapter } from "./adapter";
import type { VideoSource } from "./source";
import { SyncEngine, type SyncMessage } from "./sync";
import { GRACE_MS, MAX_WAIT_MS, WaitEngine, isStallMessage, isWaitMessage, type StallMessage, type WaitMessage } from "./wait";

/** Time moves only while it plays; `stuck` is a player that ran out of data. */
class ClockAdapter implements PlayerAdapter {
  base = 0;
  since: number | null = null;
  stuck = false;
  constructor(readonly source: VideoSource, readonly events: AdapterEvents) { events.onStatus("loading"); }
  private running() { return this.since !== null && !this.stuck; }
  async play() { if (this.since === null) this.since = Date.now(); return true; }
  pause() { this.base = this.currentTime(); this.since = null; }
  seek(s: number) { this.base = s; if (this.since !== null) this.since = Date.now(); }
  currentTime() { return this.base + (this.running() ? (Date.now() - this.since!) / 1000 : 0); }
  duration() { return 1000; }
  isPlaying() { return this.since !== null; }
  setVolume() {}
  destroy() {}
  stall() { this.base = this.currentTime(); this.stuck = true; this.events.onStatus("buffering"); }
  recover() { this.stuck = false; if (this.since !== null) this.since = Date.now(); this.events.onStatus("ready"); }
}

type Msg = SyncMessage | StallMessage | WaitMessage;

/** Peers wired together directly, each with the real sync and wait engines. */
class Net {
  peers = new Map<string, Peer>();
  locked = new Set<string>();
  add(id: string, autoReady = true): Peer {
    const p = new Peer(id, this, autoReady);
    this.peers.set(id, p);
    for (const q of this.peers.values()) if (q !== p) { q.engine.sendStateTo(id); q.wait.sendStateTo(id); q.wait.update(); }
    p.wait.update();
    return p;
  }
  remove(id: string) {
    this.peers.get(id)!.destroy();
    this.peers.delete(id);
    for (const q of this.peers.values()) q.wait.update();
  }
  send(from: string, msg: Msg, to?: string) {
    for (const [id, p] of this.peers) if (id !== from && (!to || to === id)) p.receive(from, structuredClone(msg));
  }
}

class Peer {
  adapter!: ClockAdapter;
  skipped: string[] = [];
  engine: SyncEngine;
  wait: WaitEngine;
  constructor(readonly id: string, readonly net: Net, autoReady: boolean) {
    this.engine = new SyncEngine({
      tag: id,
      send: (m, to) => net.send(id, m, to),
      createAdapter: (s, e) => {
        this.adapter = new ClockAdapter(s, e);
        if (autoReady) setTimeout(() => e.onStatus("ready"), 0);
        return this.adapter;
      },
      onChange: () => this.wait?.update(),
      waitsForMe: () => this.wait.waitsForMe,
    });
    this.wait = new WaitEngine({
      tag: id,
      send: (m, to) => net.send(id, m, to),
      onChange: () => {},
      selfId: () => id,
      here: () => [...net.peers.keys()].filter(k => k !== id),
      mayControl: p => !net.locked.has(p),
      player: {
        url: () => this.engine.waitUrl, playing: () => this.engine.playing, stall: () => this.engine.stall,
        state: () => this.engine.state, hold: (on, back) => this.engine.hold(on, back), leftBehind: () => this.engine.leftBehind(),
      },
      onSkipped: ids => this.skipped.push(...ids),
    });
  }
  receive(from: string, m: Msg) {
    if (isStallMessage(m) || isWaitMessage(m)) this.wait.handle(from, m);
    else this.engine.handleRemote(from, m as SyncMessage);
  }
  destroy() { this.engine.destroy(); this.wait.destroy(); }
  get t() { return this.adapter.currentTime(); }
}

const FILM: VideoSource = { kind: "html5", url: "https://example.com/a.mp4" };
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

let net: Net;
beforeEach(() => { vi.useFakeTimers(); net = new Net(); });
afterEach(() => { for (const p of net.peers.values()) p.destroy(); vi.useRealTimers(); });

async function watching(...ids: string[]) {
  const peers = ids.map(id => net.add(id));
  peers[0]!.engine.load(FILM);
  await wait(10);
  peers[0]!.engine.play();
  await wait(20_000);
  return peers;
}

describe("wait for everyone", () => {
  it("holds the others while one buffers, and goes on from where they stopped", async () => {
    const [a, b, c] = await watching("a", "b", "c") as [Peer, Peer, Peer];
    const at = b.t;
    b.adapter.stall();
    await wait(GRACE_MS + 10);
    expect([a.engine.held, c.engine.held, b.engine.held]).toEqual([true, true, false]);
    expect(a.wait.waitingFor).toEqual(["b"]);
    expect(b.wait.heldUp).toBe(true);
    expect(a.engine.playing).toBe(true); // the room is still playing, this is not a pause
    await wait(5000); // heartbeats go by: nobody jumps
    expect(a.t).toBeCloseTo(at, 1);
    expect(b.t).toBeCloseTo(at, 1);
    b.adapter.recover();
    await wait(3000);
    for (const p of [a, b, c]) expect(p.t).toBeCloseTo(at + 3, 1);
    expect(a.wait.waitingFor).toEqual([]);
  });

  it("doesn't stop for a hiccup", async () => {
    const [a, b] = await watching("a", "b") as [Peer, Peer];
    b.adapter.stall();
    await wait(GRACE_MS - 100);
    b.adapter.recover();
    await wait(GRACE_MS);
    expect(a.engine.held).toBe(false);
    expect(a.t).toBeGreaterThan(20.8);
  });

  it("starts a new video only once everyone has it", async () => {
    const a = net.add("a");
    const b = net.add("b", false);
    a.engine.load(FILM, true);
    await wait(6000);
    expect(a.engine.held).toBe(true);
    expect(a.t).toBeLessThan(0.1);
    b.adapter.events.onStatus("ready");
    await wait(2000);
    expect(a.t).toBeCloseTo(2, 1);
    expect(b.t).toBeCloseTo(2, 1);
  });

  it("gives up after a while, once per video, and the slow one catches up", async () => {
    const [a, b] = await watching("a", "b") as [Peer, Peer];
    b.adapter.stall();
    await wait(GRACE_MS + MAX_WAIT_MS + 100);
    expect(a.engine.held).toBe(false);
    expect(a.skipped).toEqual(["b"]);
    expect(b.skipped).toEqual(["b"]);
    await wait(10_000);
    b.adapter.recover();
    await wait(5000);
    expect(Math.abs(a.t - b.t)).toBeLessThan(2);
    b.adapter.stall();
    await wait(3000);
    expect(a.engine.held).toBe(false); // not waited for again in this video
    b.adapter.recover();
    a.engine.load({ kind: "html5", url: "https://example.com/b.mp4" }, true);
    await wait(5000);
    b.adapter.stall();
    await wait(3000);
    expect(a.engine.held).toBe(true); // a new video, a new chance
  });

  it("a video that never loaded in time starts where the room is, not ahead of it", async () => {
    const a = net.add("a");
    const b = net.add("b", false);
    a.engine.load(FILM, true);
    await wait(MAX_WAIT_MS + 5000);
    expect(a.t).toBeCloseTo(5, 0);
    b.adapter.events.onStatus("ready");
    await wait(100);
    expect(b.t).toBeCloseTo(a.t, 0);
    expect(b.t).toBeLessThan(a.t + 1);
  });

  it("goes on without them when someone says so, but only someone who may", async () => {
    const [a, b, c] = await watching("a", "b", "c") as [Peer, Peer, Peer];
    b.adapter.stall();
    await wait(2000);
    net.locked.add("c");
    net.send("c", { type: "wait", skip: ["b"], url: FILM.url });
    expect(a.engine.held).toBe(true);
    a.wait.skip();
    expect([a.engine.held, c.engine.held]).toEqual([false, false]);
    expect(b.wait.heldUp).toBe(false);
  });

  it("lets go when the slow one leaves", async () => {
    const [a, b] = await watching("a", "b") as [Peer, Peer];
    b.adapter.stall();
    await wait(2000);
    expect(a.engine.held).toBe(true);
    net.remove("b");
    expect(a.engine.held).toBe(false);
  });

  it("two people stalled at once don't block each other", async () => {
    const [a, b, c] = await watching("a", "b", "c") as [Peer, Peer, Peer];
    a.adapter.stall();
    b.adapter.stall();
    await wait(3000);
    a.adapter.recover();
    await wait(1000);
    expect(a.engine.held).toBe(true);
    const at = a.t;
    b.adapter.recover();
    await wait(2000);
    for (const p of [a, b, c]) expect(p.t).toBeCloseTo(at + 2, 0);
  });

  it("a pause or play while waiting still counts", async () => {
    const [a, b] = await watching("a", "b") as [Peer, Peer];
    b.adapter.stall();
    await wait(2000);
    a.engine.pause();
    b.adapter.recover();
    await wait(1000);
    const at = a.t;
    await wait(3000);
    expect(a.t).toBe(at);
    a.engine.play();
    await wait(2000);
    expect(a.t).toBeCloseTo(at + 2, 1);
  });

  it("someone arriving mid-film catches up without stopping the room", async () => {
    const [a] = await watching("a", "b") as [Peer, Peer];
    const late = net.add("late", false);
    await wait(3000);
    expect(a.engine.held).toBe(false);
    late.adapter.events.onStatus("ready");
    await wait(5000);
    expect(Math.abs(a.t - late.t)).toBeLessThan(2);
  });

  it("the setting is the room's: it reaches everyone, newcomers too, and off means nobody waits", async () => {
    const [a, b] = await watching("a", "b") as [Peer, Peer];
    a.wait.setOn(false);
    expect(b.wait.on).toBe(false);
    b.adapter.stall();
    await wait(3000);
    expect(a.engine.held).toBe(false);
    a.wait.setOn(true); // turned on mid-stall: it applies at once
    expect(a.engine.held).toBe(true);
    b.wait.setOn(false);
    expect([a.wait.on, a.engine.held]).toEqual([false, false]);
    expect(net.add("late").wait.on).toBe(false);
  });

  it("never waits on live streams or shared files", async () => {
    const [a, b] = await watching("a", "b") as [Peer, Peer];
    b.engine.load({ kind: "file", token: "abcdefgh", owner: "x", name: "f.mp4", duration: 60, url: "local:abcdefgh?by=x&d=60&n=f.mp4" });
    expect(b.engine.waitUrl).toBeNull();
    expect(a.engine.waitUrl).toBeNull();
  });
});
