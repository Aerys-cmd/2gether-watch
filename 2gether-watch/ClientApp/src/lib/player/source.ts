import { t } from "../i18n/index.svelte";
export type VideoSource =
  | { kind: "youtube"; id: string; url: string }
  | { kind: "vimeo"; id: string; hash: string | null; url: string }
  | { kind: "twitch"; video: string | null; channel: string | null; url: string }
  | { kind: "soundcloud"; url: string }
  /** A live Kick channel (live only: Kick's embed plays no past broadcasts or clips). */
  | { kind: "kick"; channel: string; url: string }
  | { kind: "html5"; url: string }
  /**
   * A file on one person's device, streamed to the others over WebRTC (never uploaded).
   * `owner` is the sharer's client id, `token` tells one pick from another.
   */
  | { kind: "file"; url: string; token: string; owner: string; name: string; duration: number };

/** Where a source plays: our own <video>, or a third-party iframe player. */
export const sourceLabel: Record<VideoSource["kind"], string> = {
  youtube: "YouTube", vimeo: "Vimeo", twitch: "Twitch", soundcloud: "SoundCloud", kick: "Kick", html5: "Video", file: "File",
};

export type ParseResult = { ok: true; source: VideoSource } | { ok: false; error: string };

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
export const isYouTubeId = (s: unknown): s is string => typeof s === "string" && YT_ID.test(s);
const YT_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtube-nocookie.com"]);

/** Turn whatever the user pasted into something we can play, or a message saying why not. */
export function parseVideoInput(raw: string): ParseResult {
  const text = raw.trim();
  if (!text) return { ok: false, error: t("src.empty") };

  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { ok: false, error: t("src.notLink") };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, error: t("src.notWeb") };

  const host = url.hostname.toLowerCase();
  if (YT_HOSTS.has(host)) {
    const id = youtubeId(url);
    if (id) return { ok: true, source: { kind: "youtube", id, url: `https://www.youtube.com/watch?v=${id}` } };
    if (url.pathname.startsWith("/@") || url.pathname.startsWith("/channel") || url.pathname.startsWith("/c/"))
      return { ok: false, error: t("src.ytChannel") };
    if (url.searchParams.has("list")) return { ok: false, error: t("src.ytPlaylist") };
    return { ok: false, error: t("src.ytOne") };
  }
  if (host === "vimeo.com" || host === "www.vimeo.com" || host === "player.vimeo.com") return vimeo(url);
  if (host === "twitch.tv" || host === "www.twitch.tv" || host === "m.twitch.tv" || host === "clips.twitch.tv") return twitch(url);
  if (host === "soundcloud.com" || host === "www.soundcloud.com" || host === "m.soundcloud.com" || host === "on.soundcloud.com") return soundcloud(url);
  if (host === "kick.com" || host === "www.kick.com" || host === "m.kick.com" || host === "player.kick.com") return kick(url);
  if (host === "dailymotion.com" || host === "www.dailymotion.com" || host === "dai.ly")
    return { ok: false, error: t("src.dailymotion") };
  if (host === "drive.google.com" || host === "docs.google.com") return googleDrive(url);
  if (host === "dropbox.com" || host === "www.dropbox.com") return dropbox(url);
  return { ok: true, source: { kind: "html5", url: url.href } };
}

const YT_LIST = /^[A-Za-z0-9_-]{10,64}$/;

/**
 * A link to a whole YouTube playlist (youtube.com/playlist?list=…, or any YouTube link with a
 * `list` and no single video in it): its list id, else null. A watch link that names a video
 * stays one video, as before.
 */
export function youtubePlaylistId(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!YT_HOSTS.has(url.hostname.toLowerCase()) || youtubeId(url)) return null;
  const list = url.searchParams.get("list");
  return list && YT_LIST.test(list) ? list : null;
}

const SC_HOSTS = new Set(["soundcloud.com", "www.soundcloud.com", "m.soundcloud.com"]);
const SC_SEGMENT = /^[A-Za-z0-9_-]{1,100}$/;
const SC_SECRET = /^s-[A-Za-z0-9]{1,40}$/;

/**
 * A link to a SoundCloud playlist or album (soundcloud.com/<artist>/sets/<name>, plus the
 * secret part of a private share link): its clean address, else null. A track link opened
 * from a playlist (`?in=…`) stays one track.
 */
export function soundcloudSetUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!SC_HOSTS.has(url.hostname.toLowerCase())) return null;
  const [artist, sets, name, secret] = url.pathname.split("/").filter(Boolean);
  if (sets !== "sets" || !artist || !name || !SC_SEGMENT.test(artist) || !SC_SEGMENT.test(name)) return null;
  const clean = `https://soundcloud.com/${artist.toLowerCase()}/sets/${name.toLowerCase()}`;
  return secret && SC_SECRET.test(secret) ? `${clean}/${secret}` : clean;
}

/** A link to a whole playlist we can put in the queue. */
export type PlaylistLink = { service: "youtube"; id: string } | { service: "soundcloud"; url: string };

export function parsePlaylistLink(raw: string): PlaylistLink | null {
  const id = youtubePlaylistId(raw);
  if (id) return { service: "youtube", id };
  const url = soundcloudSetUrl(raw);
  return url ? { service: "soundcloud", url } : null;
}

/** How many videos (or tracks) one playlist link puts in the queue. */
export const MAX_PLAYLIST = 50;

const DRIVE_ID = /^[A-Za-z0-9_-]{20,100}$/;

/**
 * Google Drive share links (drive.google.com/file/d/ID/view, open?id=ID) become the file's own
 * download address, played by our <video>. The file must be shared "Anyone with the link";
 * `confirm=t` skips the "can't scan for viruses" page Drive puts in front of big files.
 */
function googleDrive(url: URL): ParseResult {
  const parts = url.pathname.split("/").filter(Boolean);
  const i = parts.indexOf("d");
  const id = (i >= 0 ? parts[i + 1] : null) ?? url.searchParams.get("id");
  if (parts.includes("folders") || !id || !DRIVE_ID.test(id)) return { ok: false, error: t("src.driveOne") };
  return { ok: true, source: { kind: "html5", url: `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t` } };
}

/** Dropbox share links play straight from Dropbox once `raw=1` asks for the file, not its page. */
function dropbox(url: URL): ParseResult {
  const parts = url.pathname.split("/").filter(Boolean);
  const file = parts[0] === "s" || (parts[0] === "scl" && parts[1] === "fi");
  if (!file) return { ok: false, error: t("src.dropboxOne") };
  const out = new URL(`https://www.dropbox.com${url.pathname}`);
  const rlkey = url.searchParams.get("rlkey");
  if (rlkey) out.searchParams.set("rlkey", rlkey);
  out.searchParams.set("raw", "1");
  return { ok: true, source: { kind: "html5", url: out.href } };
}

function vimeo(url: URL): ParseResult {
  // vimeo.com/123, vimeo.com/123/abcdef (unlisted), vimeo.com/channels/x/123, player.vimeo.com/video/123?h=abcdef
  const parts = url.pathname.split("/").filter(Boolean);
  const i = parts.findIndex(p => /^\d{3,12}$/.test(p));
  if (i < 0) return { ok: false, error: t("src.vimeoOne") };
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
  if (url.hostname.toLowerCase() === "clips.twitch.tv" || parts[1] === "clip") return { ok: false, error: t("src.twitchClip") };
  if (parts[0] === "videos" && parts[1] && /^\d{5,12}$/.test(parts[1])) {
    return { ok: true, source: { kind: "twitch", video: parts[1], channel: null, url: `https://www.twitch.tv/videos/${parts[1]}` } };
  }
  const ch = parts[0];
  if (ch && parts.length === 1 && TWITCH_NAME.test(ch) && !TWITCH_RESERVED.has(ch.toLowerCase())) {
    const channel = ch.toLowerCase();
    return { ok: true, source: { kind: "twitch", video: null, channel, url: `https://www.twitch.tv/${channel}` } };
  }
  return { ok: false, error: t("src.twitchOne") };
}

// Kick channel slugs: letters, digits, `_` and `-` (Kick turns `_` in a username into `-`).
const KICK_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{1,24}$/;
const KICK_RESERVED = new Set([
  "browse", "categories", "category", "following", "search", "video", "videos", "clips", "clip", "dashboard", "settings",
  "privacy", "privacy-policy", "terms", "terms-of-service", "community-guidelines", "dmca-policy", "about", "careers",
  "contact", "help", "login", "signup", "register", "subscriptions", "messages", "notifications", "stream", "api",
]);

function kick(url: URL): ParseResult {
  const parts = url.pathname.split("/").filter(Boolean);
  const ch = parts[0];
  if (!ch || !KICK_NAME.test(ch) || KICK_RESERVED.has(ch.toLowerCase())) return { ok: false, error: t("src.kickOne") };
  // kick.com/<channel>/videos/<id> and ?clip=… are recordings: the embed can only play the channel live.
  if (parts.length > 1 || url.searchParams.has("clip")) return { ok: false, error: t("src.kickLive") };
  const channel = ch.toLowerCase();
  return { ok: true, source: { kind: "kick", channel, url: `https://kick.com/${channel}` } };
}

function soundcloud(url: URL): ParseResult {
  if (url.hostname.toLowerCase() === "on.soundcloud.com") return { ok: false, error: t("src.scShort") };
  const parts = url.pathname.split("/").filter(Boolean);
  const seg = /^[A-Za-z0-9_-]{1,100}$/;
  if (parts.length < 2 || !parts.slice(0, 2).every(p => seg.test(p))) return { ok: false, error: "Paste a link to one SoundCloud track." };
  if (parts[1] === "sets" || parts[1] === "likes" || parts[1] === "tracks" || parts[1] === "albums" || parts[1] === "reposts")
    return { ok: false, error: t("src.scPlaylist") };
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

const FILE_TOKEN = /^[A-Za-z0-9_-]{6,32}$/;
const FILE_OWNER = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_FILE_NAME = 120;

/** A shared local file as a sync URL: `local:<token>?by=<owner>&d=<seconds>&n=<name>`. Not a link anyone can paste. */
export function fileSource(token: string, owner: string, name: string, duration: number): VideoSource {
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX_FILE_NAME) || "video";
  const d = Number.isFinite(duration) && duration > 0 ? Math.round(duration * 10) / 10 : 0;
  const q = new URLSearchParams({ by: owner, d: String(d), n: clean });
  return { kind: "file", url: `local:${token}?${q}`, token, owner, name: clean, duration: d };
}

function parseFile(url: string): VideoSource | null {
  const m = /^local:([^?]+)\?(.*)$/.exec(url);
  if (!m || !FILE_TOKEN.test(m[1]!)) return null;
  const q = new URLSearchParams(m[2]);
  const owner = q.get("by") ?? "";
  const d = Number(q.get("d"));
  if (!FILE_OWNER.test(owner) || !Number.isFinite(d) || d < 0) return null;
  return fileSource(m[1]!, owner, q.get("n") ?? "", d);
}

export const isFileUrl = (url: string): boolean => url.startsWith("local:");

/** Accept a source from a peer only if it is one we could have produced ourselves. */
export function sourceFromUrl(url: unknown): VideoSource | null {
  if (typeof url !== "string") return null;
  if (isFileUrl(url)) return parseFile(url);
  const r = parseVideoInput(url);
  return r.ok ? r.source : null;
}
