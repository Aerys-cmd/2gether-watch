import { describe, expect, it } from "vitest";
import { ago, MAX_HISTORY, parseHistory, recordWatched } from "./history";

const A = "https://www.youtube.com/watch?v=aaaaaaaaaaa";
const B = "https://example.com/film.mp4";

describe("watch history", () => {
  it("reads the server's list, keeping only playable links, each once", () => {
    const items = parseHistory([
      { url: A, at: 2000 }, { url: "javascript:alert(1)", at: 1 }, "junk", { url: A, at: 1500 }, { url: B },
    ])!;
    expect(items.map(i => i.url)).toEqual([A, B]);
    expect(items[0]!.title).toBe("YouTube video aaaaaaaaaaa");
    expect(items[1]!.at).toBe(0);
    expect(parseHistory({})).toBeNull();
    expect(parseHistory(Array.from({ length: 80 }, (_, k) => ({ url: `https://example.com/${k}.mp4` })))).toHaveLength(MAX_HISTORY);
  });

  it("moves a re-watched video to the top", () => {
    let list = recordWatched([], A, "a", 1);
    list = recordWatched(list, B, "b", 2);
    const same = recordWatched(list, B, "b", 3);
    expect(same).toBe(list);
    list = recordWatched(list, A, "a", 4);
    expect(list.map(i => [i.url, i.at])).toEqual([[A, 4], [B, 2]]);
  });

  it("says how long ago, roughly", () => {
    expect(ago(0, 30_000)).toBe("just now");
    expect(ago(0, 5 * 60_000)).toBe("5 min ago");
    expect(ago(0, 3 * 3600_000)).toBe("3 h ago");
    expect(ago(0, 30 * 3600_000)).toBe("yesterday");
  });
});
