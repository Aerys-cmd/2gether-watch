export type VideoSource =
  | { kind: "youtube"; id: string; url: string }
  | { kind: "vimeo"; id: string; hash: string | null; url: string }
  | { kind: "twitch"; video: string | null; channel: string | null; url: string }
  | { kind: "soundcloud"; url: string }
  | { kind: "html5"; url: string };

/** Where a source plays: our own <video>, or a third-party iframe player. */
export const sourceLabel: Record<VideoSource["kind"], string> = {
  youtube: "YouTube", vimeo: "Vimeo", twitch: "Twitch", soundcloud: "SoundCloud", html5: "Video",
};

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
  if (host === "vimeo.com" || host === "www.vimeo.com" || host === "player.vimeo.com") return vimeo(url);
  if (host === "twitch.tv" || host === "www.twitch.tv" || host === "m.twitch.tv" || host === "clips.twitch.tv") return twitch(url);
  if (host === "soundcloud.com" || host === "www.soundcloud.com" || host === "m.soundcloud.com" || host === "on.soundcloud.com") return soundcloud(url);
  if (host === "dailymotion.com" || host === "www.dailymotion.com" || host === "dai.ly")
    return { ok: false, error: "Dailymotion isn't supported yet. Try YouTube, Vimeo, Twitch or SoundCloud." };
  return { ok: true, source: { kind: "html5", url: url.href } };
}

function vimeo(url: URL): ParseResult {
  // vimeo.com/123, vimeo.com/123/abcdef (unlisted), vimeo.com/channels/x/123, player.vimeo.com/video/123?h=abcdef
  const parts = url.pathname.split("/").filter(Boolean);
  const i = parts.findIndex(p => /^\d{3,12}$/.test(p));
  if (i < 0) return { ok: false, error: "Paste a link to one Vimeo video." };
  const id = parts[i]!;
  const next = parts[i + 1];
  const hash = url.searchParams.get("h") ?? (next && /^[0-9a-f]{6,20}$/i.test(next) ? next : null);
  const safeHash = hash && /^[0-9a-f]{6,20}$/i.test(hash) ? hash.toLowerCase() : null;
  return { ok: true, source: { kind: "vimeo", id, hash: safeHash, url: `https://vimeo.com/${id}${safeHash ? `/${safeHash}` : ""}` } };
}

const TWITCH_NAME = /^[A-Za-z0-9_]{3,25}$/;
const TWITCH_RESERVED = new Set(["directory", "videos", "settings", "search", "downloads", "jobs", "p", "turbo", "subscriptions", "inventory", "wallet", "friends", "messages", "following"]);

function twitch(url: URL): ParseResult {
  const parts = url.pathname.split("/").filter(Boolean);
  if (url.hostname.toLowerCase() === "clips.twitch.tv" || parts[1] === "clip") return { ok: false, error: "Twitch clips can't be synced yet. Paste a video (VOD) or channel link." };
  if (parts[0] === "videos" && parts[1] && /^\d{5,12}$/.test(parts[1])) {
    return { ok: true, source: { kind: "twitch", video: parts[1], channel: null, url: `https://www.twitch.tv/videos/${parts[1]}` } };
  }
  const ch = parts[0];
  if (ch && parts.length === 1 && TWITCH_NAME.test(ch) && !TWITCH_RESERVED.has(ch.toLowerCase())) {
    const channel = ch.toLowerCase();
    return { ok: true, source: { kind: "twitch", video: null, channel, url: `https://www.twitch.tv/${channel}` } };
  }
  return { ok: false, error: "Paste a Twitch channel or video (VOD) link." };
}

function soundcloud(url: URL): ParseResult {
  if (url.hostname.toLowerCase() === "on.soundcloud.com") return { ok: false, error: "Open the short link first and paste the full soundcloud.com address." };
  const parts = url.pathname.split("/").filter(Boolean);
  const seg = /^[A-Za-z0-9_-]{1,100}$/;
  if (parts.length < 2 || !parts.slice(0, 2).every(p => seg.test(p))) return { ok: false, error: "Paste a link to one SoundCloud track." };
  if (parts[1] === "sets" || parts[1] === "likes" || parts[1] === "tracks" || parts[1] === "albums" || parts[1] === "reposts")
    return { ok: false, error: "Playlists aren't supported yet. Paste a link to one SoundCloud track." };
  return { ok: true, source: { kind: "soundcloud", url: `https://soundcloud.com/${parts[0]!.toLowerCase()}/${parts[1]!.toLowerCase()}` } };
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
