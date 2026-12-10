import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backoffDelay } from "./backoff";
import { SignalingClient, type ConnectionState } from "./client";

class FakeSocket {
  static readonly OPEN = 1;
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  send(data: string) { this.sent.push(data); }
  close() { this.readyState = 3; this.onclose?.(); }
  serverOpen() { this.readyState = 1; this.onopen?.(); }
  serverSend(data: string) { this.onmessage?.({ data }); }
  serverDrop() { this.readyState = 3; this.onclose?.(); }
}

describe("backoffDelay", () => {
  it("grows exponentially and caps", () => {
    const noJitter = { baseMs: 500, maxMs: 4000, jitter: 0 };
    expect([0, 1, 2, 3, 4].map(a => backoffDelay(a, noJitter))).toEqual([500, 1000, 2000, 4000, 4000]);
  });

  it("keeps jitter within bounds", () => {
    const opts = { baseMs: 1000, maxMs: 10_000, jitter: 0.5 };
    expect(backoffDelay(0, opts, () => 0)).toBe(500);
    expect(backoffDelay(0, opts, () => 1)).toBe(1500);
  });
});

describe("SignalingClient", () => {
  let sockets: FakeSocket[];
  let states: ConnectionState[];
  let client: SignalingClient;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
    sockets = [];
    states = [];
    client = new SignalingClient({
      url: "ws://test/ws",
      roomId: "r1",
      onMessage: () => {},
      onStateChange: s => states.push(s),
      backoff: { baseMs: 100, maxMs: 1000, jitter: 0 },
      createSocket: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s as unknown as WebSocket;
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("joins on open and rejoins after a drop", () => {
    client.connect();
    sockets[0]!.serverOpen();
    expect(sockets[0]!.sent).toEqual(["join:r1"]);

    sockets[0]!.serverDrop();
    expect(states.at(-1)).toBe("reconnecting");
    vi.advanceTimersByTime(100);
    expect(sockets).toHaveLength(2);

    sockets[1]!.serverOpen();
    expect(sockets[1]!.sent).toEqual(["join:r1"]);
    expect(states.at(-1)).toBe("open");
  });

  it("does not reconnect after close() or room-full", () => {
    client.connect();
    sockets[0]!.serverOpen();
    sockets[0]!.serverSend("error:room-full");
    sockets[0]!.serverDrop();
    vi.advanceTimersByTime(5000);
    expect(sockets).toHaveLength(1);
    expect(states.at(-1)).toBe("closed");
  });
});
