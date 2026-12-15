import { describe, expect, it } from "vitest";
import { MAX_QUEUE, QueueEngine, fetchTitle, fetchTitles, sanitizeItems, type QueueMessage } from "./queue";
import type { VideoSource } from "./source";

const yt = (id: string): VideoSource => ({ kind: "youtube", id, url: `https://www.youtube.com/watch?v=${id}` });
const A = yt("aaaaaaaaaaa"), B = yt("bbbbbbbbbbb"), C = yt("ccccccccccc");

function setup(tag = "me") {
  const sent: { msg: QueueMessage; to?: string }[] = [];
  let beat: () => void = () => {};
  const q = new QueueEngine({
    tag,
    send: (msg, to) => sent.push({ msg: structuredClone(msg), to }),
    onChange: () => {},
    setInterval: ((fn: () => void) => { beat = fn; return 1; }) as unknown as typeof setInterval,
    clearInterval: (() => {}) as unknown as typeof clearInterval,
  });
  return { q, sent, beat: () => beat() };
}

describe("QueueEngine", () => {
  it("adds, reorders, removes and takes, broadcasting the whole list each time", () => {
    const { q, sent } = setup();
    const a = q.add(A, "First", "Deniz")!;
    const b = q.add(B, "", "Deniz")!;
    const c = q.add(C, "Third", "Ayşe")!;
    expect(b.title).toBe("YouTube video bbbbbbbbbbb");
    q.move(c.id, 0);
    expect(q.items.map(i => i.title)).toEqual(["Third", "First", "YouTube video bbbbbbbbbbb"]);
    q.remove(a.id);
    expect(q.take()?.id).toBe(c.id);
    expect(q.items.map(i => i.id)).toEqual([b.id]);
    expect(sent.map(s => s.msg.rev)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(sent.at(-1)!.msg.items.map(i => i.id)).toEqual([b.id]);
  });

  it("takes a specific item to play it now", () => {
    const { q } = setup();
    q.add(A, "A", "x"); const b = q.add(B, "B", "x")!;
    expect(q.take(b.id)?.title).toBe("B");
    expect(q.items.map(i => i.title)).toEqual(["A"]);
    expect(q.take("nope")).toBeNull();
  });

  it("adopts newer lists from others and ignores stale or crossed ones", () => {
    const { q } = setup("me");
    q.add(A, "A", "x"); // rev 1 by "me"
    q.handleRemote({ type: "queue", items: [{ id: "z", url: B.url, title: "B", by: "Ayşe" }], rev: 1, rid: "aa" });
    expect(q.items.map(i => i.title)).toEqual(["A"]); // same rev, smaller tag loses
    q.handleRemote({ type: "queue", items: [{ id: "z", url: B.url, title: "B", by: "Ayşe" }], rev: 2, rid: "aa" });
    expect(q.items.map(i => i.title)).toEqual(["B"]);
    q.handleRemote({ type: "queue", items: [], rev: 1, rid: "zz" });
    expect(q.items).toHaveLength(1);
  });

  it("heals a missed change from the heartbeat, and only its author repeats it every beat", () => {
    const author = setup("me");
    author.q.add(A, "A", "x");
    author.beat();
    expect(author.sent.at(-1)!.msg.rev).toBe(1);

    const other = setup("zz");
    other.q.handleRemote(author.sent.at(-1)!.msg);
    other.beat(); other.beat(); other.beat();
    expect(other.sent).toHaveLength(0);
    other.beat();
    expect(other.sent).toHaveLength(1);
  });

  it("sends its list to a newcomer only once there is one", () => {
    const { q, sent } = setup();
    q.sendStateTo("new");
    expect(sent).toHaveLength(0);
    q.add(A, "A", "x");
    q.sendStateTo("new");
    expect(sent.at(-1)!.to).toBe("new");
  });
});

describe("queue items from others", () => {
  it("are rebuilt from links we could have produced, capped and de-duplicated", () => {
    const items = sanitizeItems([
      { id: "1", url: "https://youtu.be/aaaaaaaaaaa", title: "x".repeat(500), by: "Deniz" },
      { id: "1", url: A.url },
      { id: "2", url: "javascript:alert(1)" },
      { id: "3", url: "https://youtube.com/@channel" },
      "junk",
      { url: A.url },
    ])!;
    expect(items).toHaveLength(1);
    expect(items[0]!.url).toBe(A.url);
    expect(items[0]!.title).toHaveLength(200);
    expect(sanitizeItems({})).toBeNull();
    expect(sanitizeItems(Array.from({ length: 500 }, (_, k) => ({ id: `i${k}`, url: A.url })))).toHaveLength(100);
  });
});

describe("fetchTitle", () => {
  it("uses YouTube's title, and falls back on any failure", async () => {
    const ok = (async () => new Response(JSON.stringify({ title: "Big Buck Bunny" }))) as typeof fetch;
    const bad = (async () => { throw new Error("offline"); }) as typeof fetch;
    expect(await fetchTitle(A, ok)).toBe("Big Buck Bunny");
    expect(await fetchTitle(A, bad)).toBe("YouTube video aaaaaaaaaaa");
    expect(await fetchTitle({ kind: "html5", url: "https://cdn.example.com/films/my%20movie.mp4" }, ok)).toBe("my movie.mp4");
  });

  it("asks Vimeo and SoundCloud oEmbed, and names Twitch from the URL", async () => {
    const seen: string[] = [];
    const ok = (async (u: string) => { seen.push(u); return new Response(JSON.stringify({ title: "T" })); }) as unknown as typeof fetch;
    expect(await fetchTitle({ kind: "vimeo", id: "76979871", hash: null, url: "https://vimeo.com/76979871" }, ok)).toBe("T");
    expect(await fetchTitle({ kind: "soundcloud", url: "https://soundcloud.com/forss/flickermood" }, ok)).toBe("T");
    expect(seen[0]).toMatch(/^https:\/\/vimeo\.com\/api\/oembed\.json\?/);
    expect(seen[1]).toMatch(/^https:\/\/soundcloud\.com\/oembed\?/);
    expect(await fetchTitle({ kind: "twitch", channel: "somechan", video: null, url: "https://www.twitch.tv/somechan" }, ok)).toBe("somechan on Twitch");
    expect(seen).toHaveLength(2);
  });
});

describe("QueueEngine.addMany", () => {
  it("adds every video in one change and one message", () => {
    const { q, sent } = setup();
    q.add(A, "First", "Ada");
    const n = q.addMany([{ source: B, title: "Bee" }, { source: C, title: "  " }], "Ada");
    expect(n).toBe(2);
    expect(q.items.map(i => i.title)).toEqual(["First", "Bee", "YouTube video ccccccccccc"]);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.msg.items).toHaveLength(3);
    expect(new Set(q.items.map(i => i.id)).size).toBe(3);
    // A peer accepts what we sent.
    expect(sanitizeItems(sent[1]!.msg.items)).toHaveLength(3);
  });

  it("stops at the queue's limit and sends nothing when nothing fits", () => {
    const { q, sent } = setup();
    const many = Array.from({ length: MAX_QUEUE + 5 }, (_, i) => ({ source: yt(`v${String(i).padStart(10, "0")}`), title: `#${i}` }));
    expect(q.addMany(many, "Ada")).toBe(MAX_QUEUE);
    expect(q.length).toBe(MAX_QUEUE);
    expect(q.addMany([{ source: A, title: "A" }], "Ada")).toBe(0);
    expect(sent).toHaveLength(1);
  });
});

describe("fetchTitles", () => {
  it("keeps the order and limits how many requests run at once", async () => {
    let running = 0, peak = 0;
    const fetcher = (async (url: string) => {
      running++; peak = Math.max(peak, running);
      await new Promise(r => setTimeout(r, 5));
      running--;
      const id = /v%3D([\w-]{11})/.exec(url)![1];
      return new Response(JSON.stringify({ title: `T-${id}` }));
    }) as unknown as typeof fetch;
    const sources = Array.from({ length: 10 }, (_, i) => yt(`x${String(i).padStart(10, "0")}`));
    const titles = await fetchTitles(sources, fetcher, 3);
    expect(titles).toEqual(sources.map(s => `T-${(s as { id: string }).id}`));
    expect(peak).toBe(3);
  });

  it("falls back to a plain title when a lookup fails", async () => {
    const fetcher = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await fetchTitles([A], fetcher)).toEqual(["YouTube video aaaaaaaaaaa"]);
    expect(await fetchTitles([], fetcher)).toEqual([]);
  });
});
