/**
 * Subtitles shared with the whole room: parse an .srt / .vtt / .ass file locally, send its cues
 * over the relay in parts small enough for the server's 64 KB message cap, and look up the cue
 * for the current playback time. Our own overlay draws them, so they work over any player.
 */

export interface Cue {
  /** Seconds. */
  start: number;
  end: number;
  text: string;
}

export type SubtitleFormat = "srt" | "vtt" | "ass";

export interface SubtitleTrack {
  /** The video these subtitles belong to (shown only while it is the one playing). */
  url: string;
  /** File name, for the menu. */
  name: string;
  /** Who loaded them. */
  by: string;
  cues: Cue[];
}

/** Largest file we read; a two-hour film is ~100 KB. */
export const MAX_SUBTITLE_BYTES = 2_000_000;
export const MAX_CUES = 6000;
const MAX_CUE_CHARS = 400;
/** Payload budget per relay message (bytes of JSON), leaving room for the envelope. */
export const PART_BYTES = 48_000;

// ── Decoding ──────────────────────────────────────────────────────────────────
/**
 * Text from the file's bytes. Most files are UTF-8; older ones (very common for Turkish films)
 * are Windows-1254 or -1252, which differ only in six letters: ĞğİıŞş in 1254 are ÐðÝýÞþ in 1252,
 * letters that Spanish, Portuguese, German and French text never uses. So a legacy file that
 * decodes to any of those is read as Turkish.
 */
export function decodeSubtitleBytes(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch { /* not UTF-8 */ }
  const western = new TextDecoder("windows-1252").decode(bytes);
  return /[ÐðÝýÞþ]/.test(western) ? new TextDecoder("windows-1254").decode(bytes) : western;
}

// ── Parsing ───────────────────────────────────────────────────────────────────
/** "01:02:03,456", "02:03.456" (WebVTT may leave out the hours) or ASS "1:02:03.45", in seconds. */
export function parseTimestamp(s: string): number | null {
  const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?\s*$/.exec(s);
  if (!m) return null;
  const frac = m[4] ? Number(m[4]) / 10 ** m[4].length : 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac;
}

/** Plain text: markup (<i>, <font>, {\an8}) dropped, entities a subtitle may use decoded, lines trimmed. */
function clean(text: string): string {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/\{[^}]*\}/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .split("\n").map(l => l.trim()).filter(Boolean).join("\n")
    .slice(0, MAX_CUE_CHARS);
}

function finish(cues: Cue[]): Cue[] {
  return cues
    .filter(c => c.text && c.end > c.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .slice(0, MAX_CUES);
}

/** SubRip and WebVTT: blocks of an optional id, a "start --> end" line, then text. */
function parseBlocks(text: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split("\n");
    const at = lines.findIndex(l => l.includes("-->"));
    if (at < 0 || at > 1) continue; // header, NOTE, STYLE, REGION or junk
    const [a, rest = ""] = lines[at]!.split("-->");
    const start = parseTimestamp(a!);
    const end = parseTimestamp(rest.trim().split(/\s+/)[0] ?? "");
    if (start === null || end === null) continue;
    cues.push({ start, end, text: clean(lines.slice(at + 1).join("\n")) });
  }
  return cues;
}

/** Advanced SubStation Alpha: "Dialogue:" lines in [Events], fields named by its "Format:" line. */
function parseAss(text: string): Cue[] {
  const cues: Cue[] = [];
  let fields = ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];
  let inEvents = false;
  for (const line of text.split("\n")) {
    const l = line.trim();
    if (l.startsWith("[")) { inEvents = l.toLowerCase() === "[events]"; continue; }
    if (!inEvents) continue;
    if (/^format:/i.test(l)) { fields = l.slice(7).split(",").map(f => f.trim().toLowerCase()); continue; }
    if (!/^dialogue:/i.test(l)) continue;
    const parts = l.slice(9).split(",");
    // The text is the last field and may itself contain commas.
    const values = [...parts.slice(0, fields.length - 1), parts.slice(fields.length - 1).join(",")];
    const get = (name: string) => values[fields.indexOf(name)] ?? "";
    const start = parseTimestamp(get("start"));
    const end = parseTimestamp(get("end"));
    if (start === null || end === null) continue;
    const body = get("text").replace(/\\[Nn]/g, "\n").replace(/\\h/g, " ");
    cues.push({ start, end, text: clean(body) });
  }
  return cues;
}

export function subtitleFormat(fileName: string, text: string): SubtitleFormat | null {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase();
  if (ext === "srt" || ext === "vtt") return ext;
  if (ext === "ass" || ext === "ssa") return "ass";
  if (/^\s*WEBVTT/.test(text)) return "vtt";
  if (/^\s*\[Script Info\]/i.test(text)) return "ass";
  if (/-->/.test(text)) return "srt";
  return null;
}

/** Cues from a subtitle file's text, sorted by start; null when it isn't one we can read. */
export function parseSubtitles(raw: string, fileName = ""): { format: SubtitleFormat; cues: Cue[] } | null {
  const text = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const format = subtitleFormat(fileName, text);
  if (!format) return null;
  const cues = finish(format === "ass" ? parseAss(text) : parseBlocks(text));
  return cues.length ? { format, cues } : null;
}

// ── Lookup ────────────────────────────────────────────────────────────────────
/** The text to show at `time` (overlapping cues stacked, earliest first), or "". */
export function cueTextAt(cues: readonly Cue[], time: number): string {
  // Last cue that has started.
  let lo = 0, hi = cues.length - 1, last = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid]!.start <= time) { last = mid; lo = mid + 1; } else hi = mid - 1;
  }
  const shown: string[] = [];
  // Overlaps are rare and short; looking back a few cues is enough.
  for (let i = last; i >= 0 && i > last - 8; i--) {
    const c = cues[i]!;
    if (c.end > time) shown.unshift(c.text);
  }
  return shown.join("\n");
}

// ── Sharing over the relay ────────────────────────────────────────────────────
export interface SubsMessage {
  type: "subs";
  /** Revision: a newer load (or removal) wins; ties broken by `rid`. */
  rev: number;
  rid: string;
  /** Removal for everyone. */
  clear?: boolean;
  /** Just loaded (not a newcomer catching up): worth telling people. */
  live?: boolean;
  url?: string;
  name?: string;
  by?: string;
  part?: number;
  parts?: number;
  /** [start ms, end ms, text] */
  cues?: [number, number, string][];
}

export const isSubsMessage = (p: { type: string }): p is SubsMessage => p.type === "subs";

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** The track as one or more relay messages, each under {@link PART_BYTES}. */
export function encodeTrack(track: SubtitleTrack, rev: number, rid: string, live = false, partBytes = PART_BYTES): SubsMessage[] {
  const base = { type: "subs" as const, rev, rid, ...(live ? { live } : {}), url: track.url, name: track.name.slice(0, 120), by: track.by.slice(0, 40) };
  const overhead = bytes(JSON.stringify({ ...base, part: 9999, parts: 9999, cues: [] })) + 64;
  const groups: [number, number, string][][] = [[]];
  let size = overhead;
  for (const c of track.cues) {
    const row: [number, number, string] = [Math.round(c.start * 1000), Math.round(c.end * 1000), c.text];
    const n = bytes(JSON.stringify(row)) + 1;
    if (size + n > partBytes && groups.at(-1)!.length) { groups.push([]); size = overhead; }
    groups.at(-1)!.push(row);
    size += n;
  }
  return groups.map((cues, part) => ({ ...base, part, parts: groups.length, cues }));
}

interface Rev { n: number; by: string }
const newer = (a: Rev, b: Rev) => a.n > b.n || (a.n === b.n && a.by > b.by);

/**
 * The room's subtitles as everyone agrees on them: local loads, removals, and parts arriving
 * from peers (put back together; a part of an older revision is dropped).
 */
export class SubtitleState {
  track: SubtitleTrack | null = null;
  rev: Rev = { n: 0, by: "" };
  private pending: { rev: Rev; parts: (SubsMessage["cues"] | undefined)[]; head: SubsMessage } | null = null;
  readonly tag: string;

  constructor(tag = Math.random().toString(36).slice(2, 10)) { this.tag = tag; }

  /** We loaded (or removed, with null) subtitles: returns the messages to broadcast. */
  set(track: SubtitleTrack | null): SubsMessage[] {
    this.rev = { n: this.rev.n + 1, by: this.tag };
    this.track = track;
    this.pending = null;
    return track ? encodeTrack(track, this.rev.n, this.tag, true) : [{ type: "subs", rev: this.rev.n, rid: this.tag, clear: true }];
  }

  /** What to send a newcomer, if we have anything. */
  state(): SubsMessage[] {
    return this.track ? encodeTrack(this.track, this.rev.n, this.rev.by) : [];
  }

  /** A message from a peer. True when the room's subtitles changed (a multi-part track: once its last part is in). */
  receive(msg: SubsMessage): boolean {
    if (!Number.isFinite(msg.rev) || typeof msg.rid !== "string") return false;
    const rev = { n: msg.rev, by: msg.rid.slice(0, 32) };
    if (!newer(rev, this.rev)) return false;
    if (msg.clear) {
      this.rev = rev;
      this.track = null;
      this.pending = null;
      return true;
    }
    const parts = Math.min(64, Math.max(1, Math.floor(Number(msg.parts) || 0)));
    const part = Math.floor(Number(msg.part));
    if (!(part >= 0 && part < parts) || !Array.isArray(msg.cues) || typeof msg.url !== "string") return false;
    if (!this.pending || this.pending.rev.n !== rev.n || this.pending.rev.by !== rev.by || this.pending.parts.length !== parts)
      this.pending = { rev, parts: new Array(parts).fill(undefined), head: msg };
    this.pending.parts[part] = msg.cues;
    if (this.pending.parts.some(p => !p)) return false;
    const cues: Cue[] = [];
    for (const rows of this.pending.parts) for (const r of rows!) {
      if (!Array.isArray(r) || typeof r[2] !== "string") continue;
      const start = Number(r[0]) / 1000, end = Number(r[1]) / 1000;
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) cues.push({ start, end, text: r[2].slice(0, MAX_CUE_CHARS) });
    }
    const head = this.pending.head;
    this.pending = null;
    this.rev = rev;
    this.track = {
      url: head.url!.slice(0, 2048),
      name: typeof head.name === "string" ? head.name.slice(0, 120) : "",
      by: typeof head.by === "string" ? head.by.slice(0, 40) : "",
      cues: finish(cues),
    };
    return true;
  }
}

// ── This listener's preferences ──────────────────────────────────────────────
export type SubtitleSize = "s" | "m" | "l";
export interface SubtitlePrefs { on: boolean; size: SubtitleSize }
const PREFS_KEY = "2gw_subs";

export function loadSubtitlePrefs(): SubtitlePrefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}");
    return { on: p.on !== false, size: p.size === "s" || p.size === "l" ? p.size : "m" };
  } catch {
    return { on: true, size: "m" };
  }
}

export function saveSubtitlePrefs(p: SubtitlePrefs): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* private mode */ }
}
