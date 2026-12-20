/**
 * Subtitles from a link: read straight from the host when it allows it (CORS), otherwise through
 * our server (`/api/subtitles`, guarded: public hosts only, 2 MB, 10 s). The bytes then go through
 * the same decode/parse as a file from the device.
 */
import { MAX_SUBTITLE_BYTES } from "./subtitles";

/** An http(s) link, or null. Bare "example.com/film.srt" (with a path) is taken as https. */
export function subtitleLink(raw: string): URL | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s);
  if (!hasScheme && !s.includes("/")) return null; // "film.srt" is a file name, not a host
  try {
    const u = new URL(hasScheme ? s : `https://${s}`);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname.includes(".") && !u.hostname.includes(":")) return null;
    return u;
  } catch {
    return null;
  }
}

/** "Film.2024.tr" from ".../Film.2024.tr.srt?dl=1"; the host when the path has no name. */
export function nameFromLink(u: URL): string {
  let last = u.pathname.split("/").filter(Boolean).pop() ?? "";
  try { last = decodeURIComponent(last); } catch { /* keep as is */ }
  return last.replace(/\.[^.]+$/, "").slice(0, 120) || u.hostname;
}

export type LinkFailure = "too_big" | "unreachable" | "not_subtitles";
export class SubtitleLinkError extends Error {
  constructor(readonly reason: LinkFailure) { super(reason); }
}

async function readCapped(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length"));
  if (declared > MAX_SUBTITLE_BYTES) throw new SubtitleLinkError("too_big");
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > MAX_SUBTITLE_BYTES) throw new SubtitleLinkError("too_big");
  return buf;
}

/**
 * The file's bytes. A direct read is tried first (no load on our server, and the host sees the
 * viewer as usual); a CORS or mixed-content refusal falls back to the server.
 */
export async function fetchSubtitleLink(u: URL, fetchImpl: typeof fetch = fetch, timeoutMs = 12_000): Promise<Uint8Array> {
  const signal = () => AbortSignal.timeout(timeoutMs);
  const direct = globalThis.location?.protocol === "https:" && u.protocol === "http:"
    ? null // would be blocked as mixed content anyway
    : await fetchImpl(u.href, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer", signal: signal() }).catch(() => null);
  if (direct?.ok) return readCapped(direct);
  const res = await fetchImpl(`/api/subtitles?url=${encodeURIComponent(u.href)}`, { signal: signal() }).catch(() => null);
  if (!res) throw new SubtitleLinkError("unreachable");
  if (res.status === 413) throw new SubtitleLinkError("too_big");
  if (res.status === 415) throw new SubtitleLinkError("not_subtitles");
  if (!res.ok) throw new SubtitleLinkError("unreachable");
  return readCapped(res);
}
