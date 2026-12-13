import { describe, expect, it } from "vitest";
import { googleCalendarUrl, icsText, readAt, suggestStart, untilParts, withAt, withoutAt } from "./schedule";

const NOW = Date.UTC(2026, 11, 13, 18, 10);

describe("planned watch parties", () => {
  it("reads a start time from the link, ignoring junk, far future and long past", () => {
    const at = NOW + 3 * 3600_000;
    expect(readAt(`?l=tr&at=${at / 1000}&tz=-180`, NOW)).toBe(at);
    expect(readAt("?at=abc", NOW)).toBeNull();
    expect(readAt(`?at=${(NOW + 90 * 86400_000) / 1000}`, NOW)).toBeNull();
    expect(readAt(`?at=${(NOW - 7 * 3600_000) / 1000}`, NOW)).toBeNull();
    expect(readAt(`?at=${(NOW - 3600_000) / 1000}`, NOW)).toBe(NOW - 3600_000);
  });

  it("adds and removes the time without losing the language", () => {
    const at = Date.UTC(2026, 11, 18, 18, 0);
    const link = withAt("https://x.test/room/a?l=tr", at, -180);
    expect(link).toBe(`https://x.test/room/a?l=tr&at=${at / 1000}&tz=-180`);
    expect(withoutAt(link)).toBe("https://x.test/room/a?l=tr");
  });

  it("suggests the next whole hour at least half an hour away", () => {
    expect(new Date(suggestStart(NOW)).getMinutes()).toBe(0);
    expect(suggestStart(NOW) - NOW).toBeGreaterThanOrEqual(30 * 60_000);
  });

  it("counts down in hours and minutes", () => {
    expect(untilParts(NOW + 125 * 60_000, NOW)).toEqual({ d: 0, h: 2, m: 5 });
    expect(untilParts(NOW + (2 * 1440 + 65) * 60_000, NOW)).toEqual({ d: 2, h: 1, m: 5 });
    expect(untilParts(NOW - 1000, NOW)).toEqual({ d: 0, h: 0, m: 0 });
  });

  it("makes calendar entries that point back to the room", () => {
    const at = Date.UTC(2026, 11, 18, 18, 0);
    const g = new URL(googleCalendarUrl("Film night", at, "https://x.test/room/a"));
    expect(g.searchParams.get("dates")).toBe("20261218T180000Z/20261218T200000Z");
    expect(g.searchParams.get("details")).toBe("https://x.test/room/a");
    const ics = icsText("Film; night", at, "https://x.test/room/a", NOW);
    expect(ics).toContain("DTSTART:20261218T180000Z\r\n");
    expect(ics).toContain("SUMMARY:Film\\; night\r\n");
    expect(ics).toContain("URL:https://x.test/room/a\r\n");
  });
});
