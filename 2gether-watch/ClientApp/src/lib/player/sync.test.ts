import { describe, expect, it, vi } from "vitest";
import type { AdapterEvents, PlayerAdapter } from "./adapter";
import type { VideoSource } from "./source";
import { SyncEngine, type SyncMessage } from "./sync";

class FakeAdapter implements PlayerAdapter {
  t = 0;
  playing = false;
  allowPlay = true;
  /** Browser autoplay policy before the first tap: only muted playback may start. */
  mutedOnly = false;
  muted = false;
  playCalls = 0;
  destroyed = false;
  constructor(readonly source: VideoSource, readonly events: AdapterEvents) {}
  async play() {
    this.playCalls++;
    const ok = this.allowPlay && (!this.mutedOnly || this.muted);
    if (ok) this.playing = true;
    return ok;
  }
  pause() { this.playing = false; }
  seek(s: number) { this.t = s; }
  currentTime() { return this.t; }
  duration() { return 100; }
  isPlaying() { return this.playing; }
  setVolume(_v: number, muted: boolean) { this.muted = muted; }
  destroy() { this.destroyed = true; }
}

function setup() {
  const sent: { msg: SyncMessage; to?: string }[] = [];
  const adapters: FakeAdapter[] = [];
  let tick: () => void = () => {};
  const engine = new SyncEngine({
    tag: "me",
    send: (msg, to) => sent.push({ msg, to }),
    createAdapter: (s, e) => { const a = new FakeAdapter(s, e); adapters.push(a); return a; },
    onChange: () => {},
    setInterval: ((fn: () => void) => { tick = fn; return 1; }) as unknown as typeof setInterval,
    clearInterval: (() => {}) as unknown as typeof clearInterval,
  });
  return { engine, sent, adapters, tick: () => tick() };
}

const YT = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const flush = () => new Promise(r => setTimeout(r, 0));

describe("SyncEngine", () => {
  it("broadcasts local load, play and pause with positions", () => {
    const { engine, sent, adapters } = setup();
    engine.load({ kind: "youtube", id: "dQw4w9WgXcQ", url: YT });
    adapters[0]!.t = 12;
    engine.play();
    engine.pause();
    expect(sent.map(s => [s.msg.action, s.msg.time, s.msg.rev])).toEqual([["load", 0, 1], ["play", 12, 2], ["pause", 12, 3]]);
  });

  it("applies a newcomer snapshot: loads, seeks and plays", async () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT, time: 300, playing: true });
    await flush();
    expect(adapters[0]!.t).toBe(300);
    expect(adapters[0]!.playing).toBe(true);
    expect(engine.lastAction).toEqual({ by: "p1", action: "load", time: 300 });
  });

  it("ignores sources it would not have produced", () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: "javascript:alert(1)" });
    expect(adapters).toHaveLength(0);
  });

  it("only seeks on remote play when drift exceeds the tolerance", () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT });
    adapters[0]!.t = 10;
    engine.handleRemote("p1", { type: "sync", action: "play", time: 11 });
    expect(adapters[0]!.t).toBe(10);
    engine.handleRemote("p1", { type: "sync", action: "play", time: 20 });
    expect(adapters[0]!.t).toBe(20);
  });

  it("catches up on ticks from someone ahead but never rewinds", () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT, time: 0, playing: true });
    adapters[0]!.t = 50;
    engine.handleRemote("p2", { type: "sync", action: "tick", time: 40 });
    expect(adapters[0]!.t).toBe(50);
    engine.handleRemote("p2", { type: "sync", action: "tick", time: 55 });
    expect(adapters[0]!.t).toBe(55);
  });

  it("reports a blocked autoplay and recovers on unblock", async () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT });
    adapters[0]!.allowPlay = false;
    engine.handleRemote("p1", { type: "sync", action: "play", time: 0 });
    await flush();
    expect(engine.blocked).toBe(true);
    adapters[0]!.allowPlay = true;
    engine.unblock();
    await flush();
    expect(engine.blocked).toBe(false);
  });

  it("sends a heartbeat with its full state once the player is ready, paused or playing", () => {
    const { engine, sent, adapters, tick } = setup();
    engine.load({ kind: "html5", url: "https://example.com/a.mp4" });
    tick(); // still loading: nothing to report yet
    adapters[0]!.events.onStatus("ready");
    tick();
    adapters[0]!.t = 5;
    engine.play();
    tick();
    expect(sent.filter(s => s.msg.action === "tick").map(s => [s.msg.time, s.msg.playing, s.msg.url, s.msg.rev]))
      .toEqual([[0, false, "https://example.com/a.mp4", 1], [5, true, "https://example.com/a.mp4", 2]]);
  });

  it("keeps the error category for analytics and clears it with the next video", () => {
    const { engine, adapters } = setup();
    engine.load({ kind: "html5", url: "https://example.com/a.mp4" });
    adapters[0]!.events.onStatus("error", "nope", "unsupported");
    expect([engine.error, engine.errorReason]).toEqual(["nope", "unsupported"]);
    adapters[0]!.events.onStatus("ready");
    expect(engine.errorReason).toBeNull();
    adapters[0]!.events.onStatus("error", "nope");
    expect(engine.errorReason).toBeNull();
    engine.load({ kind: "html5", url: "https://example.com/b.mp4" });
    expect([engine.error, engine.errorReason]).toEqual([null, null]);
  });

  it("sends a targeted snapshot to a newcomer", () => {
    const { engine, sent, adapters } = setup();
    engine.load({ kind: "youtube", id: "dQw4w9WgXcQ", url: YT });
    adapters[0]!.t = 33;
    engine.play();
    engine.sendStateTo("new");
    expect(sent.at(-1)).toEqual({ to: "new", msg: { type: "sync", action: "load", url: YT, time: 33, playing: true, rev: 2, rid: "me" } });
  });
});

describe("SyncEngine late joiner", () => {
  it("adds the loading time to a playing snapshot once the player is ready", () => {
    vi.useFakeTimers();
    try {
      const { engine, adapters } = setup();
      engine.handleRemote("p1", { type: "sync", action: "load", url: YT, time: 100, playing: true });
      vi.advanceTimersByTime(3000);
      adapters[0]!.events.onStatus("ready");
      expect(adapters[0]!.t).toBeCloseTo(103, 1);
    } finally {
      vi.useRealTimers();
    }
  });
});

// Regressions for "the video started for the person who shared it but not for the other one".
describe("SyncEngine keeps everyone playing", () => {
  it("starts muted instead of stalling when the browser refuses sound before the first tap", async () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT, rev: 1, rid: "p1" });
    const a = adapters[0]!;
    a.mutedOnly = true;
    engine.handleRemote("p1", { type: "sync", action: "play", time: 0, rev: 2, rid: "p1" });
    await flush(); await flush();
    expect(a.playing).toBe(true);
    expect(a.muted).toBe(true);
    expect(engine.autoMuted).toBe(true);
    expect(engine.blocked).toBe(false);

    engine.userGesture();
    expect(engine.autoMuted).toBe(false);
  });

  it("asks for a tap only when even muted playback is refused, and any tap starts it", async () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT, time: 0, playing: true, rev: 1, rid: "p1" });
    adapters[0]!.allowPlay = false;
    await flush(); await flush();
    // The first attempt was already queued before allowPlay flipped; force a fresh one.
    engine.handleRemote("p1", { type: "sync", action: "play", time: 0, rev: 2, rid: "p1" });
    await flush(); await flush();
    expect(engine.blocked || adapters[0]!.playing).toBe(true);
    adapters[0]!.playing = false;
    adapters[0]!.allowPlay = false;
    engine.unblock();
    await flush();
    expect(engine.blocked).toBe(true);
    adapters[0]!.allowPlay = true;
    engine.userGesture();
    await flush();
    expect(engine.blocked).toBe(false);
    expect(adapters[0]!.playing).toBe(true);
  });

  it("heals a missed play from the next heartbeat", async () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT, time: 0, playing: false, rev: 1, rid: "p1" });
    // The "play" (rev 2) was lost while our socket reconnected; only the heartbeat arrives.
    engine.handleRemote("p1", { type: "sync", action: "tick", url: YT, time: 8, playing: true, rev: 2, rid: "p1" });
    await flush();
    expect(adapters[0]!.playing).toBe(true);
    expect(adapters[0]!.t).toBe(8);
    expect(engine.playing).toBe(true);
  });

  it("heals a missed load from the next heartbeat", async () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "tick", url: YT, time: 30, playing: true, rev: 3, rid: "p1" });
    await flush();
    expect(engine.source?.url).toBe(YT);
    expect(adapters[0]!.playing).toBe(true);
  });

  it("heals a missed pause from the next heartbeat", async () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT, time: 0, playing: true, rev: 2, rid: "p1" });
    await flush();
    engine.handleRemote("p1", { type: "sync", action: "tick", url: YT, time: 10, playing: false, rev: 3, rid: "p1" });
    expect(adapters[0]!.playing).toBe(false);
    expect(engine.playing).toBe(false);
  });

  it("in a locked room, gives up a pause the server refused once the host's heartbeat says otherwise", async () => {
    const sent: SyncMessage[] = [];
    const adapters: FakeAdapter[] = [];
    let host = "p1";
    const engine = new SyncEngine({
      tag: "me",
      send: msg => sent.push(msg),
      createAdapter: (src, e) => { const ad = new FakeAdapter(src, e); adapters.push(ad); return ad; },
      onChange: () => {},
      defersTo: from => from === host,
      setInterval: (() => 1) as unknown as typeof setInterval,
      clearInterval: (() => {}) as unknown as typeof clearInterval,
    });
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT, time: 0, playing: true, rev: 2, rid: "p1" });
    await flush();
    engine.pause(); // rev 3 by us: dropped by the server, the room keeps playing
    expect(adapters[0]!.playing).toBe(false);
    engine.handleRemote("p2", { type: "sync", action: "tick", url: YT, time: 5, playing: true, rev: 2, rid: "p1" });
    expect(adapters[0]!.playing).toBe(false); // not the host: no say
    engine.handleRemote("p1", { type: "sync", action: "tick", url: YT, time: 5, playing: true, rev: 2, rid: "p1" });
    await flush();
    expect(adapters[0]!.playing).toBe(true);
    expect(engine.playing).toBe(true);
    host = "nobody";
    engine.handleRemote("p1", { type: "sync", action: "tick", url: YT, time: 6, playing: false, rev: 1, rid: "p1" });
    expect(engine.playing).toBe(true); // an old heartbeat still can't rewind a state we didn't make
  });

  it("ignores an action that crossed with a later one, so two presses converge", async () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT, time: 0, playing: false, rev: 1, rid: "p1" });
    adapters[0]!.events.onStatus("ready");
    engine.play(); // rev 2 by "me"
    await flush();
    // p1 paused at the same moment, also rev 2, but its tag "a1" < "me": ours wins everywhere.
    engine.handleRemote("p1", { type: "sync", action: "pause", time: 0, rev: 2, rid: "a1" });
    expect(adapters[0]!.playing).toBe(true);
    // A stale heartbeat from before either press changes nothing either.
    engine.handleRemote("p1", { type: "sync", action: "tick", url: YT, time: 0, playing: false, rev: 1, rid: "p1" });
    expect(adapters[0]!.playing).toBe(true);
  });

  it("retries when the room is playing but our player sits still", async () => {
    const { engine, adapters, tick } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT, time: 0, playing: true, rev: 1, rid: "p1" });
    const a = adapters[0]!;
    a.events.onStatus("ready");
    await flush(); await flush();
    // Reported as started, but the player stopped (e.g. YouTube buffered, then autoplay kicked in).
    a.playing = false;
    const calls = a.playCalls;
    tick();
    expect(a.playCalls).toBe(calls); // one quiet tick may just be a hiccup
    tick();
    await flush();
    expect(a.playCalls).toBeGreaterThan(calls);
    expect(a.playing).toBe(true);
  });

  it("still applies messages from clients that predate revisions", async () => {
    const { engine, adapters } = setup();
    engine.handleRemote("p1", { type: "sync", action: "load", url: YT, time: 5, playing: true });
    await flush();
    engine.handleRemote("p1", { type: "sync", action: "pause", time: 6 });
    expect(adapters[0]!.playing).toBe(false);
  });
});

describe("SyncEngine and the queue", () => {
  it("tells the room when a playing video finishes, not when a paused one is at its end", () => {
    let finished = 0;
    const engine = new SyncEngine({
      tag: "me", send: () => {}, onChange: () => {}, onFinished: () => finished++,
      createAdapter: (s, e) => new FakeAdapter(s, e),
      setInterval: (() => 1) as unknown as typeof setInterval, clearInterval: (() => {}) as unknown as typeof clearInterval,
    });
    engine.load({ kind: "youtube", id: "dQw4w9WgXcQ", url: YT });
    engine.onEnded();
    expect(finished).toBe(0);
    engine.play();
    engine.onEnded();
    expect(finished).toBe(1);
  });

  it("can load the next video already playing, for everyone", async () => {
    const { engine, sent, adapters } = setup();
    engine.load({ kind: "youtube", id: "dQw4w9WgXcQ", url: YT }, true);
    await flush();
    expect(adapters[0]!.playing).toBe(true);
    expect(sent.at(-1)!.msg).toMatchObject({ action: "load", playing: true, time: 0 });
  });
});
