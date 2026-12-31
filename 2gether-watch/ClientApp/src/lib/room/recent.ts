/**
 * The last few rooms opened in this browser, for "Your rooms" on the homepage (`Pages/Index.cshtml`
 * reads the same localStorage entry). Never leaves the browser.
 */
export interface RecentRoom {
  id: string;
  /** Last time we were in it (ms since epoch). */
  at: number;
  /** Who else was there the last time someone was. */
  people: string[];
  /** Title of the room's last video, or "". */
  video: string;
}

export const RECENT_KEY = "2gw_rooms";
export const MAX_RECENT = 5;
const MAX_PEOPLE = 9; // a full room, minus us
const MAX_TITLE = 120;

export function readRecent(): RecentRoom[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((r: Partial<RecentRoom> | null) =>
      r && typeof r.id === "string" && typeof r.at === "number"
        ? [{
            id: r.id,
            at: r.at,
            people: Array.isArray(r.people) ? r.people.filter(p => typeof p === "string") : [],
            video: typeof r.video === "string" ? r.video : "",
          }]
        : []);
  } catch { return []; }
}

function write(rooms: RecentRoom[]): void {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(rooms)); } catch { /* private mode */ }
}

/** We got into this room: it goes to the top, keeping what we knew about it. */
export function enterRecent(id: string, now = Date.now()): void {
  const rooms = readRecent();
  const known = rooms.find(r => r.id === id);
  const next = [{ ...(known ?? { id, people: [], video: "" }), at: now }, ...rooms.filter(r => r.id !== id)];
  while (next.length > MAX_RECENT) {
    // Rooms where nothing happened make way first, so a few empty tries don't push out a real one.
    const empty = next.map((r, i) => i > 0 && !r.people.length && !r.video).lastIndexOf(true);
    next.splice(empty > 0 ? empty : next.length - 1, 1);
  }
  write(next);
}

/** Fills in who is there and what plays. A room taken off the list meanwhile stays off. */
export function updateRecent(id: string, seen: { people: string[]; video: string }, now = Date.now()): void {
  const rooms = readRecent();
  const room = rooms.find(r => r.id === id);
  if (!room) return;
  room.at = now;
  if (seen.people.length) room.people = [...new Set(seen.people)].slice(0, MAX_PEOPLE);
  if (seen.video) room.video = seen.video.slice(0, MAX_TITLE);
  write(rooms);
}

export function forgetRecent(id: string): void {
  write(readRecent().filter(r => r.id !== id));
}
