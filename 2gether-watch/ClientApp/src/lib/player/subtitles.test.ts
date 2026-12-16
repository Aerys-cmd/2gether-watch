import { describe, expect, it } from "vitest";
import {
  MAX_OFFSET, OFFSET_STEP, PART_BYTES, SubtitleState, clampOffset, cueTextAt, decodeSubtitleBytes, encodeTrack, parseSubtitles, parseTimestamp,
  type Cue, type SubtitleTrack,
} from "./subtitles";

const SRT = `1
00:00:01,000 --> 00:00:03,500
<i>Merhaba</i> dünya

2
00:00:04,000 --> 00:00:06,000
İkinci satır
ve devamı
`;

const VTT = `WEBVTT

NOTE a comment

intro
00:01.000 --> 00:03.500 align:start position:10%
Hello &amp; welcome

00:00:04.000 --> 00:00:06.000
Second
`;

const ASS = `[Script Info]
Title: test

[V4+ Styles]
Format: Name, Fontname
Style: Default,Arial

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,{\\an8}Hi, there\\Nsecond line
Comment: 0,0:00:02.00,0:00:03.00,Default,,0,0,0,,not shown
Dialogue: 0,0:00:04.00,0:00:06.00,Default,,0,0,0,,Bye
`;

describe("subtitle parsing", () => {
  it("reads timestamps in every format", () => {
    expect(parseTimestamp("00:01:02,345")).toBeCloseTo(62.345);
    expect(parseTimestamp("01:02.5")).toBeCloseTo(62.5);
    expect(parseTimestamp("1:00:00.05")).toBeCloseTo(3600.05);
    expect(parseTimestamp("nope")).toBeNull();
  });

  it("parses SubRip, dropping markup and keeping line breaks", () => {
    const r = parseSubtitles(SRT.replace(/\n/g, "\r\n"), "film.srt");
    expect(r?.format).toBe("srt");
    expect(r?.cues).toEqual([
      { start: 1, end: 3.5, text: "Merhaba dünya" },
      { start: 4, end: 6, text: "İkinci satır\nve devamı" },
    ]);
  });

  it("parses WebVTT with ids, notes, short times and cue settings", () => {
    const r = parseSubtitles(VTT, "x.vtt");
    expect(r?.cues).toEqual([
      { start: 1, end: 3.5, text: "Hello & welcome" },
      { start: 4, end: 6, text: "Second" },
    ]);
  });

  it("parses ASS dialogue with commas in the text and override tags", () => {
    const r = parseSubtitles(ASS, "anime.ass");
    expect(r?.format).toBe("ass");
    expect(r?.cues).toEqual([
      { start: 1, end: 3.5, text: "Hi, there\nsecond line" },
      { start: 4, end: 6, text: "Bye" },
    ]);
  });

  it("guesses the format from the content when the name doesn't say", () => {
    expect(parseSubtitles(VTT, "subs.txt")?.format).toBe("vtt");
    expect(parseSubtitles(SRT, "")?.format).toBe("srt");
    expect(parseSubtitles("just some text", "notes.txt")).toBeNull();
    expect(parseSubtitles("", "empty.srt")).toBeNull();
  });
});

describe("decoding", () => {
  it("reads UTF-8 (with or without BOM) and UTF-16", () => {
    expect(decodeSubtitleBytes(new TextEncoder().encode("Işık"))).toBe("Işık");
    const le = new Uint8Array([0xff, 0xfe, 0x31, 0x01]); // BOM + "ı"
    expect(decodeSubtitleBytes(le)).toBe("ı");
  });

  it("reads an old Turkish (Windows-1254) file as Turkish", () => {
    // "Işık ğüzel" in Windows-1254: I=49 þ=FE ý=FD k=6B ... ğ=F0
    const bytes = new Uint8Array([0x49, 0xfe, 0xfd, 0x6b, 0x20, 0xf0, 0xfc, 0x7a, 0x65, 0x6c]);
    expect(decodeSubtitleBytes(bytes)).toBe("Işık ğüzel");
  });

  it("reads an old Western (Windows-1252) file as Western", () => {
    const bytes = new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x20, 0xfc, 0x62, 0x65, 0x72]); // "café über"
    expect(decodeSubtitleBytes(bytes)).toBe("café über");
  });
});

describe("cue lookup", () => {
  const cues: Cue[] = [
    { start: 1, end: 3, text: "a" },
    { start: 2, end: 4, text: "b" },
    { start: 10, end: 12, text: "c" },
  ];
  it("finds the active cue, stacking overlaps", () => {
    expect(cueTextAt(cues, 0.5)).toBe("");
    expect(cueTextAt(cues, 1.5)).toBe("a");
    expect(cueTextAt(cues, 2.5)).toBe("a\nb");
    expect(cueTextAt(cues, 3.5)).toBe("b");
    expect(cueTextAt(cues, 6)).toBe("");
    expect(cueTextAt(cues, 11)).toBe("c");
    expect(cueTextAt(cues, 12)).toBe("");
    expect(cueTextAt([], 1)).toBe("");
  });
});

describe("sharing", () => {
  const film = (n: number): SubtitleTrack => ({
    url: "https://www.youtube.com/watch?v=abc", name: "Film", by: "Ayşe",
    cues: Array.from({ length: n }, (_, i) => ({ start: i * 3, end: i * 3 + 2.5, text: `Satır ${i}: çok güzel bir altyazı cümlesi, biraz uzun olsun diye.` })),
  });

  it("splits a film's worth of cues into parts under the relay cap", () => {
    const msgs = encodeTrack(film(1800), 1, "x");
    expect(msgs.length).toBeGreaterThan(1);
    for (const m of msgs) expect(new TextEncoder().encode(JSON.stringify({ ...m, to: "abcdefabcdef" })).length).toBeLessThan(PART_BYTES);
    expect(msgs.flatMap(m => m.cues ?? []).length).toBe(1800);
  });

  it("puts parts back together in any order, and only once all are in", () => {
    const a = new SubtitleState("a");
    const b = new SubtitleState("b");
    const msgs = a.set(film(1500)).map(m => JSON.parse(JSON.stringify(m)));
    expect(msgs[0].live).toBe(true);
    const shuffled = [...msgs].reverse();
    for (const m of shuffled.slice(0, -1)) expect(b.receive(m)).toBe(false);
    expect(b.receive(shuffled.at(-1)!)).toBe(true);
    expect(b.track?.cues).toEqual(a.track?.cues);
    expect(b.track?.by).toBe("Ayşe");
    // The same state again (sent to a newcomer) changes nothing.
    for (const m of a.state()) expect(b.receive(m)).toBe(false);
    expect(a.state()[0]!.live).toBeUndefined();
  });

  it("lets the newest change win and removes for everyone", () => {
    const a = new SubtitleState("a");
    const b = new SubtitleState("b");
    const first = a.set(film(2));
    for (const m of first) b.receive(m);
    const removal = b.set(null);
    expect(a.receive(removal[0]!)).toBe(true);
    expect(a.track).toBeNull();
    // An old part arriving late is ignored.
    expect(a.receive(first[0]!)).toBe(false);
    expect(a.track).toBeNull();
  });

  it("ignores malformed messages", () => {
    const s = new SubtitleState("s");
    expect(s.receive({ type: "subs", rev: NaN, rid: "x" })).toBe(false);
    expect(s.receive({ type: "subs", rev: 1, rid: "x", part: 5, parts: 2, url: "u", cues: [] })).toBe(false);
    expect(s.receive({ type: "subs", rev: 1, rid: "x", part: 0, parts: 1, url: "u", cues: [[1000, 500, "bad"], [0, 1000, "ok"]] })).toBe(true);
    expect(s.track?.cues).toEqual([{ start: 0, end: 1, text: "ok" }]);
  });

  describe("timing fix", () => {
    const loaded = () => {
      const a = new SubtitleState("a");
      const b = new SubtitleState("b");
      for (const m of a.set(film(1500))) b.receive(JSON.parse(JSON.stringify(m)));
      return { a, b };
    };

    it("moves everyone's lines without sending the cues again", () => {
      const { a, b } = loaded();
      const msgs = a.shift(0.5);
      expect(msgs).toHaveLength(1);
      expect(msgs[0]!.cues).toBeUndefined();
      expect(new TextEncoder().encode(JSON.stringify(msgs[0])).length).toBeLessThan(200);
      expect(b.receive(JSON.parse(JSON.stringify(msgs[0])))).toBe(true);
      expect(b.track?.offset).toBe(0.5);
      expect(b.track?.cues).toEqual(a.track?.cues);
      // Back the other way, from the other side.
      for (const m of b.shift(-1)) expect(a.receive(m)).toBe(true);
      expect(a.track?.offset).toBe(-0.5);
      expect(b.track?.offset).toBe(-0.5);
    });

    it("keeps to tenths and within the limit, and does nothing without subtitles", () => {
      expect(clampOffset(0.1 + 0.2)).toBe(0.3);
      expect(clampOffset(10_000)).toBe(MAX_OFFSET);
      expect(clampOffset(-10_000)).toBe(-MAX_OFFSET);
      expect(clampOffset("junk")).toBe(0);
      const s = new SubtitleState("s");
      expect(s.shift(OFFSET_STEP)).toEqual([]);
      s.set(film(2));
      s.shift(MAX_OFFSET);
      expect(s.shift(OFFSET_STEP)).toEqual([]);
    });

    it("lets the newest fix win and drops a fix for other subtitles", () => {
      const { a, b } = loaded();
      const early = a.shift(1)[0]!;
      const late = a.shift(1)[0]!;
      expect(b.receive(late)).toBe(true);
      expect(b.receive(early)).toBe(false);
      expect(b.track?.offset).toBe(2);
      // Someone loads another file: fixes meant for the old one don't touch it, and it starts at 0.
      for (const m of b.set(film(3))) a.receive(m);
      expect(a.track?.offset).toBe(0);
      expect(a.receive({ ...late, orev: 99 })).toBe(false);
      expect(a.track?.offset).toBe(0);
    });

    it("hands a newcomer the current timing, even one fixed while the parts were arriving", () => {
      const { a } = loaded();
      a.shift(1.5);
      const c = new SubtitleState("c");
      for (const m of a.state()) c.receive(JSON.parse(JSON.stringify(m)));
      expect(c.track?.offset).toBe(1.5);

      const d = new SubtitleState("d");
      const parts = a.state();
      expect(parts.length).toBeGreaterThan(1);
      d.receive(parts[0]!);
      const fix = a.shift(0.5)[0]!;
      expect(d.receive(fix)).toBe(false); // not complete yet
      for (const m of parts.slice(1)) d.receive(m);
      expect(d.track?.offset).toBe(2);
      // And a fix from later on still applies.
      expect(d.receive(a.shift(-2)[0]!)).toBe(true);
      expect(d.track?.offset).toBe(0);
    });
  });
});
