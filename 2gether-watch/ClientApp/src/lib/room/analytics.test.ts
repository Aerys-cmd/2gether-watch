import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bucket, crossedMilestones, noteRoomVisit, noteTogetherVisit, setVisitorProperties, track } from "./analytics";

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: k => m.get(k) ?? null,
    key: i => [...m.keys()][i] ?? null,
    removeItem: k => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

describe("analytics", () => {
  const calls: unknown[][] = [];
  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("window", { gtag: (...args: unknown[]) => calls.push(args) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends events with beacon transport, and never throws without gtag", () => {
    track("x", { a: 1 });
    expect(calls).toEqual([["event", "x", { a: 1, transport_type: "beacon" }]]);
    vi.stubGlobal("window", {});
    expect(() => track("y")).not.toThrow();
  });

  it("counts room visits and together visits per browser", () => {
    const day = 86_400_000;
    expect(noteRoomVisit(1000)).toEqual({ visits: 1, together: 0, days: 0 });
    expect(noteTogetherVisit()).toBe(1);
    expect(noteRoomVisit(1000 + 3 * day)).toEqual({ visits: 2, together: 1, days: 3 });
  });

  it("starts over when the stored stats are unreadable", () => {
    localStorage.setItem("2gw_stats", "{not json");
    expect(noteRoomVisit(5)).toEqual({ visits: 1, together: 0, days: 0 });
  });

  it("sets coarse user properties", () => {
    setVisitorProperties({ visits: 5, together: 0, days: 2 });
    expect(calls).toEqual([["set", "user_properties", { room_visits: "4-9", watched_together: "no" }]]);
  });

  it("buckets counts", () => {
    expect([0, 1, 2, 3, 4, 9, 10, 50].map(bucket)).toEqual(["0", "1", "2-3", "2-3", "4-9", "4-9", "10+", "10+"]);
  });

  it("reports each watch milestone once, even when a step skips past several", () => {
    expect(crossedMilestones(59, 60)).toEqual([1]);
    expect(crossedMilestones(60, 61)).toEqual([]);
    expect(crossedMilestones(0, 16 * 60)).toEqual([1, 5, 15]);
  });
});
