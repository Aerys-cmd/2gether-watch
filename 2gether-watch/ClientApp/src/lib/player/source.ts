export type VideoSource = { kind: "youtube"; id: string; url: string } | { kind: "html5"; url: string };

export type ParseResult = { ok: true; source: VideoSource } | { ok: false; error: string };

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const YT_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtube-nocookie.com"]);

/** Turn whatever the user pasted into something we can play, or a message saying why not. */
export function parseVideoInput(raw: string): ParseResult {
  const text = raw.trim();
  if (!text) return { ok: false, error: "Paste a link to a video." };

  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { ok: false, error: "That doesn't look like a link." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, error: "Only web links (https://) can be played." };

  const host = url.hostname.toLowerCase();
  if (YT_HOSTS.has(host)) {
    const id = youtubeId(url);
    if (id) return { ok: true, source: { kind: "youtube", id, url: `https://www.youtube.com/watch?v=${id}` } };
    if (url.pathname.startsWith("/@") || url.pathname.startsWith("/channel") || url.pathname.startsWith("/c/"))
      return { ok: false, error: "That's a channel, not a video. Paste a link to one video." };
    if (url.searchParams.has("list")) return { ok: false, error: "Playlists aren't supported yet. Paste a link to one video." };
    return { ok: false, error: "Paste a link to one YouTube video." };
  }
  return { ok: true, source: { kind: "html5", url: url.href } };
}

function youtubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  let id: string | null | undefined = null;
  if (host === "youtu.be") id = parts[0];
  else if (parts[0] === "watch") id = url.searchParams.get("v");
  else if (parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live" || parts[0] === "v") id = parts[1];
  return id && YT_ID.test(id) ? id : null;
}

/** Accept a source from a peer only if it is one we could have produced ourselves. */
export function sourceFromUrl(url: unknown): VideoSource | null {
  if (typeof url !== "string") return null;
  const r = parseVideoInput(url);
  return r.ok ? r.source : null;
}
