import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_RECENT, RECENT_KEY, enterRecent, forgetRecent, readRecent, updateRecent } from "./recent";

describe("recent rooms", () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const ids = () => readRecent().map(r => r.id);

  it("puts the room we enter on top and keeps what it knew about it", () => {
    enterRecent("a", 1);
    updateRecent("a", { people: ["Ayşe", "Mert", "Ayşe"], video: "Film" }, 2);
    enterRecent("b", 3);
    enterRecent("a", 4);
    expect(readRecent()).toEqual([
      { id: "a", at: 4, people: ["Ayşe", "Mert"], video: "Film" },
      { id: "b", at: 3, people: [], video: "" },
    ]);
  });

  it("an evening alone doesn't erase who was there before", () => {
    enterRecent("a", 1);
    updateRecent("a", { people: ["Ayşe"], video: "Film" }, 2);
    updateRecent("a", { people: [], video: "" }, 3);
    expect(readRecent()[0]).toEqual({ id: "a", at: 3, people: ["Ayşe"], video: "Film" });
  });

  it("drops empty rooms before ones with people or a video", () => {
    enterRecent("real", 1);
    updateRecent("real", { people: ["Ayşe"], video: "" }, 1);
    for (let i = 0; i < 6; i++) enterRecent(`try${i}`, 2 + i);
    expect(ids()).toEqual(["try5", "try4", "try3", "try2", "real"]);
  });

  it("drops the oldest when all of them were used, never the one we are in", () => {
    for (let i = 0; i < MAX_RECENT; i++) { enterRecent(`r${i}`, i); updateRecent(`r${i}`, { people: [], video: "x" }, i); }
    enterRecent("new", 99);
    expect(ids()).toEqual(["new", "r4", "r3", "r2", "r1"]);
  });

  it("a removed room isn't brought back by a tab still open in it", () => {
    enterRecent("a", 1);
    forgetRecent("a");
    updateRecent("a", { people: ["Ayşe"], video: "Film" });
    expect(readRecent()).toEqual([]);
  });

  it("survives unreadable data and blocked storage", () => {
    store.set(RECENT_KEY, "{nope");
    expect(readRecent()).toEqual([]);
    store.set(RECENT_KEY, JSON.stringify([null, 3, { id: 1 }, { id: "ok", at: 5, people: "x" }]));
    expect(readRecent()).toEqual([{ id: "ok", at: 5, people: [], video: "" }]);
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); } });
    expect(() => enterRecent("a")).not.toThrow();
  });
});
