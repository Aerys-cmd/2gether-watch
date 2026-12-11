import { parseVideoInput, type VideoSource } from "../player/source";

export type Part =
  | { kind: "text"; text: string }
  | { kind: "link"; text: string; href: string; video: VideoSource | null };

// http(s) links, or bare youtube/youtu.be links people paste without the scheme.
const URL_RE = /\b(?:https?:\/\/[^\s<>"']+|(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\/[^\s<>"']+)/gi;
const TRAILING = /[).,!?;:'"\]]+$/;

/** Split a chat message into text and links; links to videos we can play carry their source. */
export function splitLinks(text: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    let raw = m[0];
    // "watch this: https://youtu.be/x)." — the closing punctuation belongs to the sentence.
    const trail = TRAILING.exec(raw)?.[0] ?? "";
    if (trail && !(trail.startsWith(")") && raw.includes("("))) raw = raw.slice(0, raw.length - trail.length);
    const start = m.index!;
    if (start > last) parts.push({ kind: "text", text: text.slice(last, start) });
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    let safe: string | null = null;
    try {
      const u = new URL(href);
      if (u.protocol === "https:" || u.protocol === "http:") safe = u.href;
    } catch { /* not a link after all */ }
    if (safe) {
      const parsed = parseVideoInput(safe);
      parts.push({ kind: "link", text: raw, href: safe, video: parsed.ok ? parsed.source : null });
    } else {
      parts.push({ kind: "text", text: raw });
    }
    last = start + raw.length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

/** Only links to YouTube, or that end in a video file, are offered as "play"; any https page "plays" as HTML5 otherwise. */
export function isLikelyVideo(s: VideoSource): boolean {
  if (s.kind !== "html5") return true; // YouTube, Vimeo, Twitch, SoundCloud links are always playable
  try { return /\.(mp4|webm|ogv|ogg|mov|m4v|m3u8)$/i.test(new URL(s.url).pathname); } catch { return false; }
}
