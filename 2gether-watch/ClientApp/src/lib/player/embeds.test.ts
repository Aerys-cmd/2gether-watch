// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdapterEvents, PlayerStatus } from "./adapter";
import { VimeoAdapter } from "./vimeo";
import { TwitchAdapter } from "./twitch";
import { SoundCloudAdapter } from "./soundcloud";
import { KickAdapter, kickPlayerUrl } from "./kick";

const flush = async (n = 5) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 0)); };

function events() {
  const statuses: (PlayerStatus | string)[] = [];
  let ended = 0;
  const e: AdapterEvents = { onStatus: (s, d) => statuses.push(d ? `${s}:${d}` : s), onEnded: () => ended++ };
  return { e, statuses, ended: () => ended };
}

afterEach(() => {
  delete (window as { Vimeo?: unknown }).Vimeo;
  delete (window as { Twitch?: unknown }).Twitch;
  delete (window as { SC?: unknown }).SC;
  vi.useRealTimers();
});

describe("VimeoAdapter", () => {
  function fakeVimeo(opts: { refuseAutoplay?: boolean } = {}) {
    const handlers: Record<string, (d: object) => void> = {};
    const calls: string[] = [];
    const player = {
      play: vi.fn(async () => { calls.push("play"); if (opts.refuseAutoplay) throw Object.assign(new Error("x"), { name: "NotAllowedError" }); handlers.play?.({}); }),
      pause: vi.fn(async () => { calls.push("pause"); handlers.pause?.({}); }),
      setCurrentTime: vi.fn(async (s: number) => { calls.push(`seek ${s}`); return s; }),
      getDuration: vi.fn(async () => 120),
      setVolume: vi.fn(async (v: number) => v), setMuted: vi.fn(async (m: boolean) => m),
      on: (ev: string, cb: (d: object) => void) => { handlers[ev] = cb; },
      ready: async () => {}, destroy: vi.fn(async () => {}),
    };
    let ctorOpts: Record<string, unknown> = {};
    (window as unknown as { Vimeo: unknown }).Vimeo = { Player: function (_el: HTMLElement, o: Record<string, unknown>) { ctorOpts = o; return player; } };
    return { player, handlers, calls, opts: () => ctorOpts };
  }

  it("plays the canonical URL, tracks time from events and reports ended", async () => {
    const v = fakeVimeo();
    const ev = events();
    const a = new VimeoAdapter({ kind: "vimeo", id: "1", hash: "abc123", url: "https://vimeo.com/1/abc123" }, document.createElement("div"), ev.e);
    await flush();
    expect(v.opts()).toMatchObject({ url: "https://vimeo.com/1/abc123", controls: false, autoplay: false, dnt: true });
    v.handlers.loaded!({});
    await flush();
    expect(ev.statuses).toEqual(["loading", "ready"]);
    expect(a.duration()).toBe(120);
    expect(await a.play()).toBe(true);
    expect(a.isPlaying()).toBe(true);
    v.handlers.timeupdate!({ seconds: 42.5, duration: 120 });
    expect(a.currentTime()).toBe(42.5);
    a.seek(60);
    a.pause();
    await flush();
    expect(v.calls).toEqual(["play", "seek 60", "pause"]);
    v.handlers.ended!({});
    expect(ev.ended()).toBe(1);
  });

  it("reports an autoplay refusal as a blocked play, not an error", async () => {
    const v = fakeVimeo({ refuseAutoplay: true });
    const ev = events();
    const a = new VimeoAdapter({ kind: "vimeo", id: "1", hash: null, url: "https://vimeo.com/1" }, document.createElement("div"), ev.e);
    await flush();
    expect(await a.play()).toBe(false);
    v.handlers.error!({ name: "NotAllowedError" });
    expect(ev.statuses.some(s => s.startsWith("error"))).toBe(false);
    v.handlers.error!({ name: "PrivacyError" });
    expect(ev.statuses.at(-1)).toContain("private");
  });
});

describe("TwitchAdapter", () => {
  function fakeTwitch() {
    const handlers: Record<string, () => void> = {};
    let paused = true, t = 0, ctor: { id: string; o: Record<string, unknown> } | null = null;
    const player = {
      play: vi.fn(() => { paused = false; }), pause: vi.fn(() => { paused = true; }), seek: vi.fn((s: number) => { t = s; }),
      getCurrentTime: () => t, getDuration: () => 3600, isPaused: () => paused, getEnded: () => false,
      setVolume: vi.fn(), setMuted: vi.fn(),
      addEventListener: (e: string, cb: () => void) => { handlers[e] = cb; },
    };
    const Player = Object.assign(function (id: string, o: Record<string, unknown>) { ctor = { id, o }; return player; },
      { READY: "ready", PLAYING: "playing", ENDED: "ended", OFFLINE: "offline" });
    (window as unknown as { Twitch: unknown }).Twitch = { Player };
    return { player, handlers, ctor: () => ctor! };
  }

  it("embeds a VOD for this site and syncs position", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const tw = fakeTwitch();
    const host = document.createElement("div");
    const a = new TwitchAdapter({ kind: "twitch", video: "123456", channel: null, url: "https://www.twitch.tv/videos/123456" }, host, events().e);
    await vi.waitFor(() => expect(tw.ctor()).not.toBeNull());
    expect(tw.ctor().o).toMatchObject({ video: "v123456", parent: [location.hostname], autoplay: false });
    expect(a.live).toBe(false);
    a.seek(90); // queued until ready
    const playing = a.play();
    tw.handlers.ready!();
    expect(tw.player.seek).toHaveBeenCalledWith(90);
    vi.advanceTimersByTime(1500);
    expect(await playing).toBe(true);
    a.destroy();
    expect(host.children).toHaveLength(0);
  });

  it("treats a channel as live: no seeking, no duration", async () => {
    const tw = fakeTwitch();
    const a = new TwitchAdapter({ kind: "twitch", video: null, channel: "someone", url: "https://www.twitch.tv/someone" }, document.createElement("div"), events().e);
    await vi.waitFor(() => expect(tw.ctor()).not.toBeNull());
    tw.handlers.ready!();
    expect(tw.ctor().o).toMatchObject({ channel: "someone" });
    expect(a.live).toBe(true);
    a.seek(500);
    expect(tw.player.seek).not.toHaveBeenCalled();
    expect(a.duration()).toBe(0);
  });
});

describe("SoundCloudAdapter", () => {
  it("drives the widget in milliseconds and mutes with volume 0", async () => {
    const handlers: Record<string, (e?: { currentPosition?: number }) => void> = {};
    const widget = {
      play: vi.fn(() => handlers.play?.()), pause: vi.fn(), seekTo: vi.fn(), setVolume: vi.fn(),
      getDuration: (cb: (ms: number) => void) => cb(200_000),
      bind: (e: string, cb: (x?: { currentPosition?: number }) => void) => { handlers[e] = cb; }, unbind: vi.fn(),
    };
    (window as unknown as { SC: unknown }).SC = {
      Widget: Object.assign(() => widget, { Events: { READY: "ready", PLAY: "play", PAUSE: "pause", FINISH: "finish", PLAY_PROGRESS: "playProgress", ERROR: "error" } }),
    };
    const host = document.createElement("div");
    const ev = events();
    const a = new SoundCloudAdapter({ kind: "soundcloud", url: "https://soundcloud.com/a/b" }, host, ev.e);
    expect((host.firstElementChild as HTMLIFrameElement).src).toContain(encodeURIComponent("https://soundcloud.com/a/b"));
    await vi.waitFor(() => expect(handlers.ready).toBeDefined());
    handlers.ready!();
    expect(a.duration()).toBe(200);
    expect(await a.play()).toBe(true);
    handlers.playProgress!({ currentPosition: 12_500 });
    expect(a.currentTime()).toBe(12.5);
    a.seek(30);
    expect(widget.seekTo).toHaveBeenCalledWith(30_000);
    a.setVolume(1, true);
    expect(widget.setVolume).toHaveBeenLastCalledWith(0);
    handlers.finish!();
    expect(ev.ended()).toBe(1);
    a.destroy();
    expect(host.children).toHaveLength(0);
  });
});

describe("KickAdapter", () => {
  const source = { kind: "kick" as const, channel: "somestreamer", url: "https://kick.com/somestreamer" };
  const frameOf = (host: HTMLElement) => host.querySelector("iframe")!;

  it("shows the channel paused, plays by loading it with autoplay, and pauses by loading it again", async () => {
    const host = document.createElement("div");
    const ev = events();
    const a = new KickAdapter(source, host, ev.e);
    expect(a.live).toBe(true);
    expect(frameOf(host).src).toBe(kickPlayerUrl("somestreamer", false, false));
    expect(frameOf(host).getAttribute("allow")).toContain("autoplay");
    expect(ev.statuses).toEqual(["loading"]);
    frameOf(host).dispatchEvent(new Event("load"));
    expect(ev.statuses.at(-1)).toBe("ready");

    expect(await a.play()).toBe(true);
    expect(a.isPlaying()).toBe(true);
    expect(frameOf(host).src).toBe("https://player.kick.com/somestreamer?autoplay=true&muted=false");
    await a.play(); // already playing: no reload
    expect(ev.statuses.filter(s => s === "loading")).toHaveLength(2);

    a.pause();
    expect(a.isPlaying()).toBe(false);
    expect(frameOf(host).src).toBe("https://player.kick.com/somestreamer?autoplay=false&muted=false");
    a.seek(); // live: nothing to do
    expect(a.duration()).toBe(0);
    a.destroy();
    expect(host.querySelector("iframe")).toBeNull();
  });

  it("applies mute by reloading the player, and only when it changes", async () => {
    const host = document.createElement("div");
    const ev = events();
    const a = new KickAdapter(source, host, ev.e);
    await a.play();
    a.setVolume(0.8, false);
    expect(ev.statuses.filter(s => s === "loading")).toHaveLength(2);
    a.setVolume(1, true);
    expect(frameOf(host).src).toBe("https://player.kick.com/somestreamer?autoplay=true&muted=true");
    a.setVolume(0.5, true);
    expect(ev.statuses.filter(s => s === "loading")).toHaveLength(3);
    a.setVolume(0.5, false);
    expect(frameOf(host).src).toBe("https://player.kick.com/somestreamer?autoplay=true&muted=false");
    a.destroy();
  });

  it("reports a player that never loads (blocked or offline)", () => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    const ev = events();
    const a = new KickAdapter(source, host, ev.e);
    vi.advanceTimersByTime(20_000);
    expect(ev.statuses.at(-1)).toMatch(/^error:.*Kick/);
    a.destroy();
  });
});
