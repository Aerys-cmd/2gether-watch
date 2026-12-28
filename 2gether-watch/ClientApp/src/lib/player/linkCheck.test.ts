import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LINK_CHECK_MS, checkVideoLink } from "./linkCheck";

class FakeVideo {
  preload = ""; muted = false; src = "";
  error: { code: number } | null = null;
  onloadedmetadata: (() => void) | null = null;
  onerror: (() => void) | null = null;
  loads = 0;
  load() { this.loads++; }
  removeAttribute(name: string) { if (name === "src") this.src = ""; }
}

let video: FakeVideo;
beforeEach(() => {
  vi.useFakeTimers();
  video = new FakeVideo();
  vi.stubGlobal("document", { createElement: () => video });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("checkVideoLink", () => {
  it("accepts a link that opens, and lets go of it", async () => {
    const check = checkVideoLink("https://a.test/film.mp4");
    expect([video.src, video.preload, video.muted]).toEqual(["https://a.test/film.mp4", "metadata", true]);
    video.onloadedmetadata!();
    expect(await check).toEqual({ result: "ok" });
    expect([video.src, video.onerror, video.loads]).toEqual(["", null, 2]);
  });

  it("refuses one the browser can't open, with the reason", async () => {
    const check = checkVideoLink("https://a.test/page");
    video.error = { code: 4 };
    video.onerror!();
    expect(await check).toEqual({ result: "bad", reason: "unsupported" });
  });

  it("doesn't refuse a host that is only slow", async () => {
    const check = checkVideoLink("https://slow.test/film.mp4");
    await vi.advanceTimersByTimeAsync(LINK_CHECK_MS);
    expect(await check).toEqual({ result: "unknown" });
  });
});
