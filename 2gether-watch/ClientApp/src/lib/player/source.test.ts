import { describe, expect, it } from "vitest";
import { parsePlaylistLink, parseVideoInput, soundcloudSetUrl, youtubePlaylistId } from "./source";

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

  it.each([
    ["https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing", "https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345&export=download&confirm=t"],
    ["https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345", "https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345&export=download&confirm=t"],
    ["https://www.dropbox.com/scl/fi/abc123/film.mp4?rlkey=k9z&dl=0", "https://www.dropbox.com/scl/fi/abc123/film.mp4?rlkey=k9z&raw=1"],
    ["https://dropbox.com/s/abc123/film.mp4?dl=0", "https://www.dropbox.com/s/abc123/film.mp4?raw=1"],
  ])("plays %s straight from the file", (input, url) => {
    const r = parseVideoInput(input);
    expect(r.ok && r.source).toEqual({ kind: "html5", url });
    // Peers re-check every URL they receive: the converted one must come back unchanged.
    const again = parseVideoInput(url);
    expect(again.ok && again.source).toEqual({ kind: "html5", url });
  });

  it("explains Drive and Dropbox folder links", () => {
    expect(parseVideoInput("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz012345").ok).toBe(false);
    expect(parseVideoInput("https://www.dropbox.com/scl/fo/abc123/xyz?rlkey=k").ok).toBe(false);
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
    ["https://kick.com/SomeStreamer", { kind: "kick", channel: "somestreamer", url: "https://kick.com/somestreamer" }],
    ["kick.com/big-ex?ref=share", { kind: "kick", channel: "big-ex", url: "https://kick.com/big-ex" }],
    ["https://www.kick.com/some_one/", { kind: "kick", channel: "some_one", url: "https://kick.com/some_one" }],
    ["https://player.kick.com/somestreamer?autoplay=true", { kind: "kick", channel: "somestreamer", url: "https://kick.com/somestreamer" }],
  ])("understands %s", (input, source) => {
    const r = parseVideoInput(input);
    expect(r.ok && r.source).toEqual(source);
  });

  it.each([
    ["https://vimeo.com/channels/staffpicks", "Vimeo"],
    ["https://clips.twitch.tv/FunnyClipSlug", "clips"],
    ["https://www.twitch.tv/directory", "Twitch"],
    ["https://soundcloud.com/artist/sets/an-album", "SoundCloud"],
    ["https://soundcloud.com/artist", "SoundCloud"],
    ["https://www.dailymotion.com/video/x8abc", "Dailymotion"],
    ["https://kick.com/somestreamer/videos/0b6f1d2a-1c2d-4e5f-8a9b-0c1d2e3f4a5b", "live"],
    ["https://kick.com/somestreamer?clip=clip_01HXYZ", "live"],
    ["https://kick.com/browse", "Kick"],
    ["https://kick.com/", "Kick"],
    ["https://kick.com/a", "Kick"],
  ])("explains what it can't play: %s", (input, word) => {
    const r = parseVideoInput(input);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain(word);
  });
});

describe("youtubePlaylistId", () => {
  it.each([
    ["https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI", "PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI"],
    ["youtube.com/playlist?list=PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i&si=abc", "PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i"],
    ["https://music.youtube.com/playlist?list=OLAK5uy_kXyz0123456789", "OLAK5uy_kXyz0123456789"],
    ["  https://m.youtube.com/playlist?list=PLabcdefghij  ", "PLabcdefghij"],
  ])("reads the list id from %s", (input, id) => {
    expect(youtubePlaylistId(input)).toBe(id);
  });

  it.each([
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI", // one video stays one video
    "https://www.youtube.com/playlist?list=short",
    "https://www.youtube.com/playlist?list=PL<script>alert(1)",
    "https://www.youtube.com/playlist",
    "https://example.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI",
    "not a link at all",
    "",
  ])("ignores %s", input => {
    expect(youtubePlaylistId(input)).toBeNull();
  });

  it("still tells a pasted playlist apart from a single video for other callers", () => {
    const r = parseVideoInput("https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI");
    expect(r.ok).toBe(false);
  });
});

describe("soundcloudSetUrl", () => {
  it.each([
    ["https://soundcloud.com/forss/sets/soulhack", "https://soundcloud.com/forss/sets/soulhack"],
    ["soundcloud.com/Forss/sets/Soulhack?si=abc&utm_source=clipboard", "https://soundcloud.com/forss/sets/soulhack"],
    ["  https://m.soundcloud.com/forss/sets/soulhack/  ", "https://soundcloud.com/forss/sets/soulhack"],
    ["https://soundcloud.com/forss/sets/mine/s-AbC123xyz", "https://soundcloud.com/forss/sets/mine/s-AbC123xyz"],
  ])("reads the set from %s", (input, url) => {
    expect(soundcloudSetUrl(input)).toBe(url);
  });

  it.each([
    "https://soundcloud.com/forss/flickermood",
    "https://soundcloud.com/forss/flickermood?in=forss/sets/soulhack", // one track stays one track
    "https://soundcloud.com/forss/sets",
    "https://soundcloud.com/forss/likes",
    "https://soundcloud.com/forss/sets/a%20b",
    "https://example.com/forss/sets/soulhack",
    "not a link at all",
    "",
  ])("ignores %s", input => {
    expect(soundcloudSetUrl(input)).toBeNull();
  });
});

describe("parsePlaylistLink", () => {
  it("knows which service a playlist link belongs to", () => {
    expect(parsePlaylistLink("https://www.youtube.com/playlist?list=PLabcdefghij")).toEqual({ service: "youtube", id: "PLabcdefghij" });
    expect(parsePlaylistLink("https://soundcloud.com/forss/sets/soulhack")).toEqual({ service: "soundcloud", url: "https://soundcloud.com/forss/sets/soulhack" });
    expect(parsePlaylistLink("https://soundcloud.com/forss/flickermood")).toBeNull();
  });
});
