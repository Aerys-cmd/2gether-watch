import { describe, expect, it } from "vitest";
import { TalkGate, rms } from "./voice";

describe("TalkGate", () => {
  it("ignores a single click, then holds through short pauses", () => {
    const g = new TalkGate({ threshold: 0.05, attackFrames: 2, holdMs: 700 });
    expect(g.update(0.3, 0)).toBe(false);     // one loud frame: a click
    expect(g.update(0.0, 100)).toBe(false);
    expect(g.update(0.2, 200)).toBe(false);
    expect(g.update(0.2, 300)).toBe(true);    // two in a row: talking
    expect(g.update(0.0, 600)).toBe(true);    // a pause between words
    expect(g.update(0.0, 900)).toBe(true);
    expect(g.update(0.0, 1001)).toBe(false); // silent past the hold
  });

  it("measures silence as zero and a full-scale square wave as one", () => {
    expect(rms(new Uint8Array(64).fill(128))).toBe(0);
    expect(rms(Uint8Array.from({ length: 64 }, (_, i) => (i % 2 ? 0 : 255)))).toBeGreaterThan(0.99);
  });
});
