import { describe, expect, it } from "vitest";
import { PICKS, pickSource } from "./picks";
import { sourceFromUrl } from "./source";

describe("picks", () => {
  it("are sources a peer accepts from the relay", () => {
    for (const p of PICKS) expect(sourceFromUrl(pickSource(p).url)).toEqual(pickSource(p));
  });

  it("lists each video once, with a length", () => {
    expect(new Set(PICKS.map(p => p.id)).size).toBe(PICKS.length);
    for (const p of PICKS) expect(p.minutes).toBeGreaterThan(0);
  });
});
