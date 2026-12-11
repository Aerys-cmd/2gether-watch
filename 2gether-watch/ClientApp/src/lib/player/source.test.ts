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

  it.each([
    ["https://vimeo.com/76979871", { kind: "vimeo", id: "76979871", hash: null, url: "https://vimeo.com/76979871" }],
    ["vimeo.com/channels/staffpicks/76979871", { kind: "vimeo", id: "76979871", hash: null, url: "https://vimeo.com/76979871" }],
    ["https://vimeo.com/76979871/abc123def0", { kind: "vimeo", id: "76979871", hash: "abc123def0", url: "https://vimeo.com/76979871/abc123def0" }],
    ["https://player.vimeo.com/video/76979871?h=ABC123DEF0&autoplay=1", { kind: "vimeo", id: "76979871", hash: "abc123def0", url: "https://vimeo.com/76979871/abc123def0" }],
    ["https://www.twitch.tv/videos/2345678901", { kind: "twitch", video: "2345678901", channel: null, url: "https://www.twitch.tv/videos/2345678901" }],
    ["twitch.tv/SomeStreamer", { kind: "twitch", video: null, channel: "somestreamer", url: "https://www.twitch.tv/somestreamer" }],
    ["https://soundcloud.com/Artist-Name/a-track?si=x", { kind: "soundcloud", url: "https://soundcloud.com/artist-name/a-track" }],
  ])("understands %s", (input, source) => {
    const r = parseVideoInput(input);
    expect(r.ok && r.source).toEqual(source);
  });

  it.each([
    ["https://vimeo.com/channels/staffpicks", "Vimeo"],
    ["https://clips.twitch.tv/FunnyClipSlug", "clips"],
    ["https://www.twitch.tv/directory", "Twitch"],
    ["https://soundcloud.com/artist/sets/an-album", "Playlists"],
    ["https://soundcloud.com/artist", "SoundCloud"],
    ["https://www.dailymotion.com/video/x8abc", "Dailymotion"],
  ])("explains what it can't play: %s", (input, word) => {
    const r = parseVideoInput(input);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain(word);
  });
});
