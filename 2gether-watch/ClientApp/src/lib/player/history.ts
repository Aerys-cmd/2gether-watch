import { t } from "../i18n/index.svelte";
import { fallbackTitle } from "./queue";
import { sourceFromUrl } from "./source";

/** A video the room watched; most recent first in lists. */
export interface HistoryItem {
  url: string;
  title: string;
  /** When it was last started (ms since epoch). */
  at: number;
}

export const MAX_HISTORY = 50;

/** Reads the server's {"type":"history"} list, dropping anything we would not play. */
export function parseHistory(value: unknown): HistoryItem[] | null {
  if (!Array.isArray(value)) return null;
  const out: HistoryItem[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) continue;
    const r = raw as Record<string, unknown>;
    const source = typeof r.url === "string" ? sourceFromUrl(r.url) : null;
    if (!source || source.kind === "file" || seen.has(source.url)) continue;
    seen.add(source.url);
    const at = typeof r.at === "number" && Number.isFinite(r.at) ? r.at : 0;
    out.push({ url: source.url, title: fallbackTitle(source), at });
    if (out.length >= MAX_HISTORY) break;
  }
  return out;
}

/** Puts a video at the top of the list (moving it if it was there already). */
export function recordWatched(list: HistoryItem[], url: string, title: string, at: number): HistoryItem[] {
  if (list[0]?.url === url) return list;
  return [{ url, title, at }, ...list.filter(h => h.url !== url)].slice(0, MAX_HISTORY);
}

/** "just now", "5 min ago", "2 h ago", "yesterday". */
export function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return t("ago.justNow");
  const m = Math.round(s / 60);
  if (m < 60) return t("ago.min", { n: m });
  const h = Math.round(m / 60);
  return h < 24 ? t("ago.hour", { n: h }) : t("ago.yesterday");
}
