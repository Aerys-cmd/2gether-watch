/**
 * Planned watch parties, with no server state: the invite link carries the start time
 * (`?at=<unix seconds>&tz=<minutes, Date#getTimezoneOffset>`). The room shows a countdown, the
 * link preview names the time in the inviter's zone, and the time can go into a calendar.
 */

const MAX_AHEAD_MS = 60 * 24 * 3600_000;
/** After the start, the plan still matters for a while ("started 20 min ago"), then it's gone. */
export const STALE_AFTER_MS = 6 * 3600_000;
const PARTY_MS = 2 * 3600_000;

/** The planned start in ms, if the link has a sensible one. */
export function readAt(search: string, now: number): number | null {
  const raw = new URLSearchParams(search).get("at");
  if (!raw || !/^\d{9,11}$/.test(raw)) return null;
  const at = Number(raw) * 1000;
  return at > now + MAX_AHEAD_MS || at < now - STALE_AFTER_MS ? null : at;
}

/** The room link with the start time added (or replaced), keeping its other parameters. */
export function withAt(link: string, at: number, tzOffsetMin: number): string {
  const u = new URL(link);
  u.searchParams.set("at", String(Math.round(at / 1000)));
  u.searchParams.set("tz", String(Math.round(tzOffsetMin)));
  return u.href;
}

export function withoutAt(link: string): string {
  const u = new URL(link);
  u.searchParams.delete("at");
  u.searchParams.delete("tz");
  return u.href;
}

/** "2026-12-18T21:00" for a datetime-local input, in local time. */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The next whole hour at least 30 minutes away: a sensible first suggestion. */
export function suggestStart(now: number): number {
  const d = new Date(now + 30 * 60_000);
  d.setMinutes(0, 0, 0);
  return d.getTime() + 3600_000;
}

export function formatWhen(at: number, lang: string): string {
  return new Intl.DateTimeFormat(lang, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(at);
}

/** Whole minutes until the start, split for "in 2 d 4 h" or "in 2 h 5 min". */
export function untilParts(at: number, now: number): { d: number; h: number; m: number } {
  const mins = Math.max(0, Math.ceil((at - now) / 60_000));
  return { d: Math.floor(mins / 1440), h: Math.floor((mins % 1440) / 60), m: mins % 60 };
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function googleCalendarUrl(title: string, at: number, link: string): string {
  const q = new URLSearchParams({ action: "TEMPLATE", text: title, dates: `${stamp(at)}/${stamp(at + PARTY_MS)}`, details: link });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** An .ics event (Apple Calendar, Outlook…). */
export function icsText(title: string, at: number, link: string, now: number): string {
  const esc = (s: string) => s.replace(/[\\;,]/g, m => `\\${m}`).replace(/\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//2gether Watch//Watch party//EN", "BEGIN:VEVENT",
    `UID:${Math.round(at / 1000)}-${Math.random().toString(36).slice(2, 10)}@2gether.watch`,
    `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(at)}`, `DTEND:${stamp(at + PARTY_MS)}`,
    `SUMMARY:${esc(title)}`, `DESCRIPTION:${esc(link)}`, `URL:${link}`,
    "BEGIN:VALARM", "TRIGGER:-PT10M", "ACTION:DISPLAY", `DESCRIPTION:${esc(title)}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}
