import { backoffDelay, DEFAULT_BACKOFF, type BackoffOptions } from "./backoff";
import { joinMessage, parseServerMessage, type ServerMessage } from "./protocol";

export type ConnectionState = "connecting" | "open" | "reconnecting" | "closed";

export interface SignalingClientOptions {
  url: string;
  roomId: string;
  /** Secret per-browser key for the join handshake (see browserKey). */
  key?: string;
  onMessage: (msg: ServerMessage) => void;
  onStateChange?: (state: ConnectionState) => void;
  backoff?: BackoffOptions;
  /** Injected for tests. */
  createSocket?: (url: string) => WebSocket;
}

/**
 * WebSocket signaling transport with automatic reconnect.
 *
 * On every (re)connect it sends the join handshake again, so the server assigns a
 * fresh peer id and the app receives a new "self"/"peers" pair to rebuild from.
 */
export class SignalingClient {
  private socket: WebSocket | null = null;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private state: ConnectionState = "connecting";

  constructor(private readonly opts: SignalingClientOptions) {}

  get connectionState(): ConnectionState {
    return this.state;
  }

  connect(): void {
    this.stopped = false;
    this.open();
  }

  /** Permanently close; no further reconnects. */
  close(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.socket?.close();
    this.socket = null;
    this.setState("closed");
  }

  send(data: string | object): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(typeof data === "string" ? data : JSON.stringify(data));
    return true;
  }

  private open(): void {
    const create = this.opts.createSocket ?? ((url: string) => new WebSocket(url));
    const socket = create(this.opts.url);
    this.socket = socket;

    socket.onopen = () => {
      this.attempt = 0;
      socket.send(joinMessage(this.opts.roomId, this.opts.key));
      this.setState("open");
    };
    socket.onmessage = (event: MessageEvent) => {
      if (typeof event.data !== "string") return;
      const msg = parseServerMessage(event.data);
      if (!msg) return;
      if (msg.kind === "room-full" || msg.kind === "kicked") this.stopped = true; // retrying would just bounce again
      this.opts.onMessage(msg);
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.stopped) {
        this.setState("closed");
        return;
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    this.setState("reconnecting");
    const delay = backoffDelay(this.attempt++, this.opts.backoff ?? DEFAULT_BACKOFF);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) this.open();
    }, delay);
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.opts.onStateChange?.(state);
  }
}

export function signalingUrl(location: Location): string {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/ws`;
}
