import { describe, expect, it } from "vitest";
import { isLikelyVideo, splitLinks } from "./links";
import type { VideoSource } from "../player/source";
import { RateLimit, isReaction } from "./reactions";

describe("chat links", () => {
  it("finds links, trims sentence punctuation and spots playable videos", () => {
    const parts = splitLinks("watch this: youtu.be/aqz-KE-bpKQ, or https://example.com/page.");
    expect(parts.map(p => p.kind)).toEqual(["text", "link", "text", "link", "text"]);
    const [, yt, , page] = parts;
    expect(yt).toMatchObject({ text: "youtu.be/aqz-KE-bpKQ", video: { kind: "youtube", id: "aqz-KE-bpKQ" } });
    expect(page).toMatchObject({ href: "https://example.com/page" });
    expect(parts.at(-1)).toEqual({ kind: "text", text: "." });
  });

  it("keeps a closing parenthesis that is part of the link", () => {
    const [link] = splitLinks("https://en.wikipedia.org/wiki/Film_(disambiguation)");
    expect(link).toMatchObject({ href: "https://en.wikipedia.org/wiki/Film_(disambiguation)" });
  });

  it("never turns javascript: or plain text into links", () => {
    expect(splitLinks("javascript:alert(1)").every(p => p.kind === "text")).toBe(true);
    expect(splitLinks("hello there")).toEqual([{ kind: "text", text: "hello there" }]);
  });

  it("offers play only for YouTube and video files", () => {
    const v = (t: string) => (splitLinks(t)[0] as { video: VideoSource }).video;
    expect(isLikelyVideo(v("https://youtu.be/aqz-KE-bpKQ"))).toBe(true);
    expect(isLikelyVideo(v("https://cdn.example.com/a/film.mp4"))).toBe(true);
    expect(isLikelyVideo(v("https://example.com/page"))).toBe(false);
    expect(isLikelyVideo(v("https://vimeo.com/76979871"))).toBe(true);
    expect(isLikelyVideo(v("https://soundcloud.com/forss/flickermood"))).toBe(true);
    expect(isLikelyVideo(v("https://www.twitch.tv/somechan"))).toBe(true);
  });
});

describe("reactions", () => {
  it("accept only the fixed set", () => {
    expect(isReaction("🔥")).toBe(true);
    expect(isReaction("<img>")).toBe(false);
    expect(isReaction(undefined)).toBe(false);
  });

  it("are rate limited per sender", () => {
    let t = 0;
    const rl = new RateLimit(3, 1000, () => t);
    expect([1, 2, 3, 4].map(() => rl.allow("a"))).toEqual([true, true, true, false]);
    expect(rl.allow("b")).toBe(true);
    t = 1001;
    expect(rl.allow("a")).toBe(true);
  });
});
