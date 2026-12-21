// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pipElement, pipSupported, routePipControls, togglePip } from "./pip";

type Handler = ((d: { action: string; seekOffset?: number }) => void) | null;

/** A fake of the browser's PiP: one floating element per document, events on enter/leave. */
function fakePip() {
  const doc = document as unknown as Record<string, unknown>;
  let floating: Element | null = null;
  Object.defineProperty(doc, "pictureInPictureEnabled", { value: true, configurable: true });
  Object.defineProperty(doc, "pictureInPictureElement", { get: () => floating, configurable: true });
  doc.exitPictureInPicture = async () => {
    const was = floating;
    floating = null;
    was?.dispatchEvent(new Event("leavepictureinpicture"));
  };
  const proto = HTMLVideoElement.prototype as unknown as Record<string, unknown>;
  proto.requestPictureInPicture = async function (this: HTMLVideoElement) {
    if (floating && floating !== this) await (doc.exitPictureInPicture as () => Promise<void>)();
    floating = this;
    this.dispatchEvent(new Event("enterpictureinpicture"));
    return {};
  };
  return {
    cleanup() {
      delete doc.pictureInPictureEnabled;
      delete doc.pictureInPictureElement;
      delete doc.exitPictureInPicture;
      delete proto.requestPictureInPicture;
    },
  };
}

function fakeSession() {
  const handlers = new Map<string, Handler>();
  const session = {
    playbackState: "none" as string,
    setActionHandler: (a: string, h: Handler) => { if (h) handlers.set(a, h); else handlers.delete(a); },
  };
  Object.defineProperty(navigator, "mediaSession", { value: session, configurable: true });
  return { session, handlers };
}

/** A room that says yes, or (locked) no, to play/pause. */
function room(allowed = true) {
  let playing = false;
  const calls: string[] = [];
  return {
    calls,
    set playing(v: boolean) { playing = v; },
    controls: {
      isPlaying: () => playing,
      play: () => { calls.push("play"); if (allowed) playing = true; },
      pause: () => { calls.push("pause"); if (allowed) playing = false; },
      seekBy: (s: number) => calls.push(`seek ${s}`),
    },
  };
}

let pip: ReturnType<typeof fakePip>;
beforeEach(() => { pip = fakePip(); });
afterEach(() => { pip.cleanup(); document.body.replaceChildren(); vi.restoreAllMocks(); });

describe("pipSupported / togglePip", () => {
  it("knows when the browser can float a video", () => {
    expect(pipSupported()).toBe(true);
    pip.cleanup();
    expect(pipSupported()).toBe(false);
  });

  it("floats the video, then brings it back", async () => {
    const v = document.createElement("video");
    expect(await togglePip(v)).toBe(true);
    expect(pipElement()).toBe(v);
    expect(await togglePip(v)).toBe(false);
    expect(pipElement()).toBeNull();
  });

  it("swaps another floating video for this one", async () => {
    const a = document.createElement("video"), b = document.createElement("video");
    await togglePip(a);
    expect(await togglePip(b)).toBe(true);
    expect(pipElement()).toBe(b);
  });

  it("a refusal leaves things as they were", async () => {
    const v = document.createElement("video");
    (v as unknown as { requestPictureInPicture: () => Promise<never> }).requestPictureInPicture = () => Promise.reject(new DOMException("no", "NotAllowedError"));
    expect(await togglePip(v)).toBe(false);
    expect(pipElement()).toBeNull();
  });
});

describe("routePipControls", () => {
  it("sends the floating window's buttons to the room through Media Session (Chrome)", async () => {
    const { session, handlers } = fakeSession();
    const v = document.createElement("video");
    const r = room();
    const route = routePipControls(v, r.controls);
    expect(handlers.size).toBe(0); // nothing until it floats
    await togglePip(v);
    expect([...handlers.keys()].sort()).toEqual(["pause", "play", "seekbackward", "seekforward"]);
    expect(session.playbackState).toBe("paused");

    handlers.get("play")!({ action: "play" });
    handlers.get("seekforward")!({ action: "seekforward" });
    handlers.get("seekbackward")!({ action: "seekbackward", seekOffset: 5 });
    handlers.get("pause")!({ action: "pause" });
    expect(r.calls).toEqual(["play", "seek 10", "seek -5", "pause"]);

    r.playing = true;
    route.refresh();
    expect(session.playbackState).toBe("playing");

    await togglePip(v);
    expect(handlers.size).toBe(0); // back on the page: the handlers go
    route.dispose();
  });

  it("no seek buttons for a screen share", async () => {
    const { handlers } = fakeSession();
    const v = document.createElement("video");
    const { seekBy: _, ...noSeek } = room().controls;
    routePipControls(v, noSeek);
    await togglePip(v);
    expect([...handlers.keys()].sort()).toEqual(["pause", "play"]);
  });

  it("turns the window toggling the video itself (Safari, Firefox) into room actions", async () => {
    fakeSession();
    const v = document.createElement("video");
    const r = room();
    routePipControls(v, r.controls);
    await togglePip(v);
    v.dispatchEvent(new Event("play"));
    expect(r.calls).toEqual(["play"]);
    v.dispatchEvent(new Event("pause"));
    expect(r.calls).toEqual(["play", "pause"]);
    // The room's own play/pause also fires these events: already in step, nothing more is sent.
    v.dispatchEvent(new Event("pause"));
    expect(r.calls).toEqual(["play", "pause"]);
  });

  it("puts the video back when a locked room says no", async () => {
    fakeSession();
    const v = document.createElement("video");
    const r = room(false);
    r.playing = true;
    const play = vi.spyOn(v, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(v, "pause").mockImplementation(() => {});
    routePipControls(v, r.controls);
    await togglePip(v);
    v.dispatchEvent(new Event("pause"));
    expect(r.calls).toEqual(["pause"]);
    expect(play).toHaveBeenCalled();
    r.playing = false;
    v.dispatchEvent(new Event("play"));
    expect(pause).toHaveBeenCalled();
  });

  it("leaves the video alone while it isn't floating", () => {
    fakeSession();
    const v = document.createElement("video");
    const r = room();
    routePipControls(v, r.controls);
    v.dispatchEvent(new Event("play"));
    v.dispatchEvent(new Event("pause"));
    expect(r.calls).toEqual([]);
  });
});
