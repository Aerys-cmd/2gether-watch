declare global {
  interface Window { gtag?: (...args: unknown[]) => void }
}

export type Param = string | number | boolean;

/** GA4 event when the page has GA configured; a no-op otherwise. Never send names, chat text or links. */
export function track(event: string, params: Record<string, Param> = {}): void {
  try {
    // Beacon transport so events sent while the page unloads still arrive.
    window.gtag?.("event", event, { ...params, transport_type: "beacon" });
  } catch {
    /* analytics must never break the room */
  }
}

/** Counts kept in this browser only (localStorage), so GA can tell new from returning people. */
export interface VisitorStats {
  /** Room visits, this one included. */
  visits: number;
  /** Visits where someone else was in the room. */
  together: number;
  /** Days since the first room visit in this browser. */
  days: number;
}

const STATS_KEY = "2gw_stats";

interface Stored { visits: number; together: number; first: number }

function readStats(): Stored | null {
  try {
    const raw = JSON.parse(localStorage.getItem(STATS_KEY) ?? "null") as Partial<Stored> | null;
    if (!raw || typeof raw.visits !== "number" || typeof raw.first !== "number") return null;
    return { visits: raw.visits, together: typeof raw.together === "number" ? raw.together : 0, first: raw.first };
  } catch { return null; }
}

function writeStats(s: Stored): void {
  try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch { /* private mode */ }
}

/** Records this room visit and returns the counts, including it. */
export function noteRoomVisit(now = Date.now()): VisitorStats {
  const prev = readStats();
  const next: Stored = prev ? { ...prev, visits: prev.visits + 1 } : { visits: 1, together: 0, first: now };
  writeStats(next);
  return { visits: next.visits, together: next.together, days: Math.floor((now - next.first) / 86_400_000) };
}

/** Records that this visit had company; call once per visit. Returns the new total. */
export function noteTogetherVisit(): number {
  const prev = readStats();
  if (!prev) return 0;
  const next = { ...prev, together: prev.together + 1 };
  writeStats(next);
  return next.together;
}

/** Small fixed buckets keep GA reports readable and the numbers coarse. */
export function bucket(n: number): string {
  if (n <= 1) return String(Math.max(0, n));
  if (n <= 3) return "2-3";
  if (n <= 9) return "4-9";
  return "10+";
}

/** User-scoped properties for retention reports: returning vs new, and whether they ever watched with someone. */
export function setVisitorProperties(s: VisitorStats): void {
  try {
    window.gtag?.("set", "user_properties", {
      room_visits: bucket(s.visits),
      watched_together: s.together > 0 ? "yes" : "no",
    });
  } catch { /* see track */ }
}

/** Minutes of watching together that earn a `watch_together` event. */
export const WATCH_MILESTONES = [1, 5, 15, 30, 60, 120] as const;

/** Milestones crossed when the together-watching time goes from `before` to `after` seconds. */
export function crossedMilestones(before: number, after: number): number[] {
  return WATCH_MILESTONES.filter(m => before < m * 60 && after >= m * 60);
}

/** Where a video change came from, for `video_loaded`. */
export type VideoVia = "picker" | "pick" | "homepage" | "chat" | "history" | "queue" | "auto_next" | "file";
