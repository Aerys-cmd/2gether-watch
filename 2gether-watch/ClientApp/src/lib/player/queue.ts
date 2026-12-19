import { sourceFromUrl, type VideoSource } from "./source";

export interface QueueItem {
  id: string;
  url: string;
  title: string;
  /** Name of the person who added it, as they called themselves. */
  by: string;
}

export interface QueueMessage {
  type: "queue";
  items: QueueItem[];
  rev?: number;
  rid?: string;
}

export const MAX_QUEUE = 100;
const MAX_TITLE = 200;

export const isQueueMessage = (p: { type: string }): p is QueueMessage => p.type === "queue";

/** Accept only items we could have made ourselves; anything odd is dropped, not trusted. */
export function sanitizeItems(raw: unknown): QueueItem[] | null {
  if (!Array.isArray(raw)) return null;
  const out: QueueItem[] = [];
  const seen = new Set<string>();
  for (const r of raw.slice(0, MAX_QUEUE)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const source = sourceFromUrl(o.url);
    const id = typeof o.id === "string" ? o.id.slice(0, 40) : "";
    if (!source || !id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      url: source.url,
      title: (typeof o.title === "string" ? o.title : "").trim().slice(0, MAX_TITLE) || fallbackTitle(source),
      by: (typeof o.by === "string" ? o.by : "").trim().slice(0, 40) || "Someone",
    });
  }
  return out;
}

export function fallbackTitle(s: VideoSource): string {
  if (s.kind === "youtube") return `YouTube video ${s.id}`;
  if (s.kind === "vimeo") return `Vimeo video ${s.id}`;
  if (s.kind === "file") return s.name;
  if (s.kind === "kick") return `${s.channel} on Kick`;
  if (s.kind === "twitch") return s.channel ? `${s.channel} on Twitch` : `Twitch video ${s.video}`;
  try {
    const u = new URL(s.url);
    return decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "") || u.hostname;
  } catch {
    return s.url;
  }
}

export interface QueueOptions {
  send: (msg: QueueMessage, to?: string) => void;
  onChange: () => void;
  tag?: string;
  heartbeatMs?: number;
  setInterval?: typeof setInterval;
  clearInterval?: typeof clearInterval;
}

/**
 * The room's shared "up next" list. Everyone can add, remove, reorder or skip. Every change
 * sends the whole list with a revision (ties broken by a random tag), so concurrent edits
 * converge and a missed message heals from the periodic heartbeat.
 */
export class QueueEngine {
  items: QueueItem[] = [];
  private n = 0;
  private by = "";
  private readonly tag: string;
  private timer: ReturnType<typeof setInterval> | null;

  constructor(private readonly opts: QueueOptions) {
    this.tag = opts.tag ?? Math.random().toString(36).slice(2, 10);
    this.timer = (opts.setInterval ?? setInterval)(() => this.heartbeat(), opts.heartbeatMs ?? 8000);
  }

  get length(): number { return this.items.length; }

  add(source: VideoSource, title: string, by: string): QueueItem | null {
    if (this.items.length >= MAX_QUEUE) return null;
    const item: QueueItem = {
      id: `${this.tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      url: source.url,
      title: title.trim().slice(0, MAX_TITLE) || fallbackTitle(source),
      by: by.trim().slice(0, 40) || "Someone",
    };
    this.commit([...this.items, item]);
    return item;
  }

  /** Add several videos in one change (one message to the room). Returns how many fit. */
  addMany(entries: { source: VideoSource; title: string }[], by: string): number {
    const room = Math.max(0, MAX_QUEUE - this.items.length);
    const stamp = Date.now().toString(36);
    const added = entries.slice(0, room).map((e, k): QueueItem => ({
      id: `${this.tag}-${stamp}-${k.toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      url: e.source.url,
      title: e.title.trim().slice(0, MAX_TITLE) || fallbackTitle(e.source),
      by: by.trim().slice(0, 40) || "Someone",
    }));
    if (added.length) this.commit([...this.items, ...added]);
    return added.length;
  }

  remove(id: string): void {
    if (!this.items.some(i => i.id === id)) return;
    this.commit(this.items.filter(i => i.id !== id));
  }

  /** Move an item to a new position (clamped). */
  move(id: string, to: number): void {
    const from = this.items.findIndex(i => i.id === id);
    if (from < 0) return;
    const next = [...this.items];
    const [it] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(to, next.length)), 0, it!);
    if (next.every((x, k) => x === this.items[k])) return;
    this.commit(next);
  }

  /** Take an item out of the list to play it now (the first one when no id is given). */
  take(id?: string): QueueItem | null {
    const item = id ? this.items.find(i => i.id === id) : this.items[0];
    if (!item) return null;
    this.commit(this.items.filter(i => i !== item));
    return item;
  }

  handleRemote(msg: QueueMessage): void {
    const items = sanitizeItems(msg.items);
    if (!items) return;
    if (typeof msg.rev === "number" && Number.isFinite(msg.rev) && typeof msg.rid === "string") {
      const rid = msg.rid.slice(0, 32);
      if (!(msg.rev > this.n || (msg.rev === this.n && rid > this.by))) return;
      this.n = msg.rev;
      this.by = rid;
    }
    this.items = items;
    this.opts.onChange();
  }

  /** Bring one newcomer up to date. */
  sendStateTo(peerId: string): void {
    if (this.n > 0) this.opts.send(this.message(), peerId);
  }

  destroy(): void {
    if (this.timer) (this.opts.clearInterval ?? clearInterval)(this.timer);
    this.timer = null;
  }

  private commit(items: QueueItem[]): void {
    this.items = items;
    this.n += 1;
    this.by = this.tag;
    this.opts.send(this.message());
    this.opts.onChange();
  }

  private message(): QueueMessage {
    return { type: "queue", items: this.items, rev: this.n, rid: this.by };
  }

  private beats = 0;

  /** The author of the latest change repeats it; others only now and then, in case the author left. */
  private heartbeat(): void {
    this.beats++;
    if (this.n > 0 && (this.by === this.tag || this.beats % 4 === 0)) this.opts.send(this.message());
  }
}

/** Ask YouTube for a video's title (oEmbed allows cross-origin requests). Never throws. */
/** Public oEmbed endpoints that allow CORS; others fall back to a title from the URL. */
const OEMBED: Partial<Record<VideoSource["kind"], string>> = {
  youtube: "https://www.youtube.com/oembed",
  vimeo: "https://vimeo.com/api/oembed.json",
  soundcloud: "https://soundcloud.com/oembed",
};

export async function fetchTitle(source: VideoSource, fetcher: typeof fetch = fetch): Promise<string> {
  const endpoint = OEMBED[source.kind];
  if (!endpoint) return fallbackTitle(source);
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    const res = await fetcher(`${endpoint}?format=json&url=${encodeURIComponent(source.url)}`, { signal: ctl.signal });
    clearTimeout(t);
    if (!res.ok) return fallbackTitle(source);
    const body = (await res.json()) as { title?: unknown };
    return typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, MAX_TITLE) : fallbackTitle(source);
  } catch {
    return fallbackTitle(source);
  }
}

/** Titles for many videos, a few requests at a time, in the same order. Never throws. */
export async function fetchTitles(sources: VideoSource[], fetcher: typeof fetch = fetch, parallel = 6): Promise<string[]> {
  const out: string[] = new Array(sources.length);
  let next = 0;
  const worker = async () => {
    while (next < sources.length) {
      const i = next++;
      out[i] = await fetchTitle(sources[i]!, fetcher);
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, sources.length) }, worker));
  return out;
}
