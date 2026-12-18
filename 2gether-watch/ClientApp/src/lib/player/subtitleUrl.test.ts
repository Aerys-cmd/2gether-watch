import { describe, expect, it, vi } from "vitest";
import { MAX_SUBTITLE_BYTES } from "./subtitles";
import { SubtitleLinkError, fetchSubtitleLink, nameFromLink, subtitleLink } from "./subtitleUrl";

const SRT = "1\n00:00:01,000 --> 00:00:02,000\nMerhaba\n";
const bytes = (s: string) => new TextEncoder().encode(s);

describe("subtitleLink", () => {
  it("takes http(s) links and bare host paths", () => {
    expect(subtitleLink(" https://example.com/a.srt ")?.href).toBe("https://example.com/a.srt");
    expect(subtitleLink("http://example.com/a.vtt")?.protocol).toBe("http:");
    expect(subtitleLink("example.com/film.srt")?.href).toBe("https://example.com/film.srt");
  });
  it("refuses everything else", () => {
    for (const s of ["", "film.srt", "hello world", "javascript:alert(1)", "ftp://example.com/a.srt", "file:///c:/a.srt", "https://localhost/a.srt"]) {
      expect(subtitleLink(s), s).toBeNull();
    }
  });
});

describe("nameFromLink", () => {
  it("is the file name without extension, decoded", () => {
    expect(nameFromLink(new URL("https://x.com/subs/Film%202024.tr.srt?dl=1"))).toBe("Film 2024.tr");
    expect(nameFromLink(new URL("https://x.com/"))).toBe("x.com");
  });
});

describe("fetchSubtitleLink", () => {
  const link = new URL("https://subs.example.com/film.srt");

  it("reads straight from the host when CORS allows", async () => {
    const f = vi.fn(async () => new Response(SRT));
    expect(new TextDecoder().decode(await fetchSubtitleLink(link, f as typeof fetch))).toBe(SRT);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]).toEqual([link.href, expect.objectContaining({ mode: "cors", credentials: "omit" })]);
  });

  it("falls back to our server when the direct read is refused", async () => {
    const f = vi.fn(async (url: string) => {
      if (url === link.href) throw new TypeError("Failed to fetch");
      return new Response(bytes(SRT));
    });
    await fetchSubtitleLink(link, f as unknown as typeof fetch);
    expect(f.mock.calls[1]?.[0]).toBe(`/api/subtitles?url=${encodeURIComponent(link.href)}`);
  });

  it("goes to the server for an http link on an https page", async () => {
    vi.stubGlobal("location", { protocol: "https:" });
    const f = vi.fn(async () => new Response(SRT));
    await fetchSubtitleLink(new URL("http://old.example.com/a.srt"), f as typeof fetch);
    expect(f).toHaveBeenCalledTimes(1);
    expect((f.mock.calls[0] as unknown[])[0]).toMatch(/^\/api\/subtitles\?url=http%3A/);
    vi.unstubAllGlobals();
  });

  it("names the server's refusals", async () => {
    for (const [status, reason] of [[413, "too_big"], [415, "not_subtitles"], [502, "unreachable"], [400, "unreachable"]] as const) {
      const f = vi.fn(async (url: string) => url.startsWith("/api") ? new Response(null, { status }) : new Response(null, { status: 404 }));
      await expect(fetchSubtitleLink(link, f as unknown as typeof fetch)).rejects.toEqual(new SubtitleLinkError(reason));
    }
  });

  it("refuses a body over the cap", async () => {
    const f = vi.fn(async () => new Response(new Uint8Array(MAX_SUBTITLE_BYTES + 1)));
    await expect(fetchSubtitleLink(link, f as typeof fetch)).rejects.toMatchObject({ reason: "too_big" });
  });
});
