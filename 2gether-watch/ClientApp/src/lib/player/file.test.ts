import { describe, expect, it, vi } from "vitest";
import { fileSource, sourceFromUrl } from "./source";
import { parseHistory } from "./history";
import { RemoteFileAdapter } from "./file";

describe("shared file sources", () => {
  it("round-trips through the sync URL", () => {
    const s = fileSource("abc12345", "client-1", "Tatil 2024 & co.mp4", 61.234);
    expect(s.url.startsWith("local:abc12345?")).toBe(true);
    expect(sourceFromUrl(s.url)).toEqual({ kind: "file", url: s.url, token: "abc12345", owner: "client-1", name: "Tatil 2024 & co.mp4", duration: 61.2 });
  });

  it("rejects malformed ones", () => {
    expect(sourceFromUrl("local:x?by=c&d=1&n=a")).toBeNull(); // token too short
    expect(sourceFromUrl("local:abc12345?by=a%20b&d=1&n=a")).toBeNull(); // bad owner
    expect(sourceFromUrl("local:abc12345?by=c&d=-1&n=a")).toBeNull();
  });

  it("cleans the name", () => {
    const s = fileSource("abc12345", "c", "\u0007" + "x".repeat(300), 1);
    expect(s.kind === "file" && s.name).toBe("x".repeat(120));
  });

  it("can't be pasted as a link and stays out of the room's history", () => {
    const s = fileSource("abc12345", "c", "a.mp4", 10);
    expect(parseHistory([{ url: s.url, at: 1 }, { url: "https://youtu.be/dQw4w9WgXcQ", at: 2 }])?.map(h => h.url))
      .toEqual(["https://www.youtube.com/watch?v=dQw4w9WgXcQ"]);
  });
});

function fakeVideo() {
  return { srcObject: null as unknown, volume: 1, muted: false, play: vi.fn(() => Promise.resolve()), pause: vi.fn() } as unknown as HTMLVideoElement;
}

describe("RemoteFileAdapter", () => {
  const source = fileSource("abc12345", "c", "a.mp4", 100);

  it("keeps a clock from play/pause/seek, capped at the length", async () => {
    let now = 0;
    const onEnded = vi.fn();
    const a = new RemoteFileAdapter(source, fakeVideo(), { onStatus: () => {}, onEnded }, () => now);
    a.seek(10);
    await a.play();
    now = 5000;
    expect(a.currentTime()).toBeCloseTo(15);
    a.pause();
    now = 9000;
    expect(a.currentTime()).toBeCloseTo(15);
    expect(a.isPlaying()).toBe(false);
    await a.play();
    now = 200_000;
    expect(a.currentTime()).toBe(100);
    expect(a.isPlaying()).toBe(false);
    await Promise.resolve();
    expect(onEnded).toHaveBeenCalledOnce();
  });

  it("reports waiting, ready and gone", () => {
    const onStatus = vi.fn();
    const video = fakeVideo();
    const a = new RemoteFileAdapter(source, video, { onStatus, onEnded: () => {} });
    expect(onStatus).toHaveBeenLastCalledWith("loading");
    a.update({ kind: "waiting" });
    expect(onStatus).toHaveBeenCalledTimes(1);
    const track = { kind: "video", id: "t1", muted: false, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaStreamTrack;
    globalThis.MediaStream ??= class { constructor(readonly tracks: MediaStreamTrack[]) {} } as unknown as typeof MediaStream;
    a.update({ kind: "streaming", video: track, audio: null });
    expect(onStatus).toHaveBeenLastCalledWith("ready", undefined, undefined);
    expect(video.srcObject).not.toBeNull();
    a.update({ kind: "gone", self: false });
    expect(onStatus).toHaveBeenLastCalledWith("error", expect.any(String), "owner_left");
    expect(video.srcObject).toBeNull();
  });
});
