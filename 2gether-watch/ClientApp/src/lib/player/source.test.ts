import { describe, expect, it } from "vitest";
import { parseVideoInput } from "./source";

describe("parseVideoInput", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "dQw4w9WgXcQ"],
    ["youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://m.youtube.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
  ])("finds the YouTube id in %s", (input, id) => {
    const r = parseVideoInput(input);
    expect(r.ok && r.source.kind === "youtube" && r.source.id).toBe(id);
  });

  it("explains channel links", () => {
    const r = parseVideoInput("youtube.com/@somechannel");
    expect(r).toEqual({ ok: false, error: expect.stringContaining("channel") });
  });

  it("accepts direct video links", () => {
    const r = parseVideoInput("https://example.com/movie.mp4");
    expect(r.ok && r.source).toEqual({ kind: "html5", url: "https://example.com/movie.mp4" });
  });

  it("rejects non-web schemes and empty input", () => {
    expect(parseVideoInput("javascript:alert(1)").ok).toBe(false);
    expect(parseVideoInput("  ").ok).toBe(false);
  });
});
