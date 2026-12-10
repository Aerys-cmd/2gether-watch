import { describe, expect, it, vi } from "vitest";
import type { AdapterEvents, PlayerAdapter } from "./adapter";
import type { VideoSource } from "./source";
import { SyncEngine, type SyncMessage } from "./sync";

class FakeAdapter implements PlayerAdapter {
  t = 0;
  playing = false;
  allowPlay = true;
  destroyed = false;
  constructor(readonly source: VideoSource, readonly events: AdapterEvents) {}
  async play() { if (this.allowPlay) this.playing = true; return this.allowPlay; }
  pause() { this.playing = false; }
  seek(s: number) { this.t = s; }
  currentTime() { return this.t; }
  duration() { return 100; }
  isPlaying() { return this.playing; }
  setVolume() {}
  destroy() { this.destroyed = true; }
}

function setup() {
  const sent: { msg: SyncMessage; to?: string }[] = [];
  const adapters: FakeAdapter[] = [];
  let tick: () => void = () => {};
  const engine = new SyncEngine({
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
    expect(sent.map(s => [s.msg.action, s.msg.time])).toEqual([["load", 0], ["play", 12], ["pause", 12]]);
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

  it("sends ticks only while actually playing", () => {
    const { engine, sent, adapters, tick } = setup();
    engine.load({ kind: "html5", url: "https://example.com/a.mp4" });
    tick();
    adapters[0]!.t = 5;
    engine.play();
    tick();
    expect(sent.filter(s => s.msg.action === "tick").map(s => s.msg.time)).toEqual([5]);
  });

  it("sends a targeted snapshot to a newcomer", () => {
    const { engine, sent, adapters } = setup();
    engine.load({ kind: "youtube", id: "dQw4w9WgXcQ", url: YT });
    adapters[0]!.t = 33;
    engine.play();
    engine.sendStateTo("new");
    expect(sent.at(-1)).toEqual({ to: "new", msg: { type: "sync", action: "load", url: YT, time: 33, playing: true } });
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
