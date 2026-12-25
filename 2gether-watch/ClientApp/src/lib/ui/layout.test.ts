import { describe, expect, it } from "vitest";
import { clampBox, clampSide, fitTiles, parsePrefs, peopleColumns, SIDE_DEFAULT, SIDE_MAX, SIDE_MIN } from "./layout";

describe("side panel width", () => {
  it("stays between its limits and leaves room for the video", () => {
    expect(clampSide(100, 1600)).toBe(SIDE_MIN);
    expect(clampSide(9999, 1600)).toBe(SIDE_MAX);
    expect(clampSide(500, 900)).toBe(900 - 420);
    expect(clampSide(Number.NaN, 1600)).toBe(SIDE_DEFAULT);
    // A tiny window still gets the minimum panel rather than a negative one.
    expect(clampSide(400, 500)).toBe(SIDE_MIN);
  });

  it("fits more people per row as it widens", () => {
    expect([260, 320, 480].map(w => peopleColumns(w))).toEqual([1, 2, 3]);
    // A short side panel: three people in a 320 px panel need 2 rows of big tiles (~280 px);
    // with only 200 px to spare they go 3 across instead.
    expect(peopleColumns(320, 3, 400)).toBe(2);
    expect(peopleColumns(320, 3, 200)).toBe(3);
    expect(peopleColumns(320, 10, 10)).toBe(4); // never smaller than 4 across: then it scrolls
  });
});

describe("tiles in the floating people window", () => {
  it("picks the arrangement with the biggest tiles that fit", () => {
    expect(fitTiles(1, 320, 240, 6)).toEqual({ cols: 1, width: 320 });
    expect(fitTiles(2, 400, 150, 6)).toEqual({ cols: 2, width: 197 }); // wide window: side by side
    expect(fitTiles(2, 200, 400, 6)).toEqual({ cols: 1, width: 200 }); // tall window: stacked
    expect(fitTiles(4, 400, 300, 6)).toEqual({ cols: 2, width: 196 });
  });

  it("shows a full room without scrolling, and scrolls only when tiles would get tiny", () => {
    const { cols, width } = fitTiles(10, 400, 260, 6);
    const rows = Math.ceil(10 / cols);
    expect(cols * width + (cols - 1) * 6).toBeLessThanOrEqual(400);
    expect(rows * width * 0.75 + (rows - 1) * 6).toBeLessThanOrEqual(260);
    expect(fitTiles(10, 160, 60, 6)).toEqual({ cols: 2, width: 72 });
    expect(fitTiles(3, -16, -68, 6)).toEqual({ cols: 1, width: 72 }); // before the window has a size
  });
});

describe("floating boxes", () => {
  it("are kept inside the stage and at least their minimum size", () => {
    expect(clampBox({ x: 900, y: -20, w: 300, h: 200 }, { w: 1000, h: 600 })).toEqual({ x: 700, y: 0, w: 300, h: 200 });
    expect(clampBox({ x: 10, y: 10, w: 20, h: 20 }, { w: 1000, h: 600 })).toEqual({ x: 10, y: 10, w: 160, h: 120 });
    expect(clampBox({ x: 0, y: 0, w: 5000, h: 5000 }, { w: 1000, h: 600 })).toEqual({ x: 0, y: 0, w: 1000, h: 600 });
  });
});

describe("saved layout", () => {
  it("falls back to defaults on missing or broken data", () => {
    expect(parsePrefs(null).sideWidth).toBe(SIDE_DEFAULT);
    expect(parsePrefs("{not json").peopleOpen).toBe(true);
    expect(parsePrefs('{"sideWidth":"wide","camsBox":{"x":1}}')).toMatchObject({ sideWidth: SIDE_DEFAULT, camsBox: null });
    expect(parsePrefs('{"sideWidth":400,"peopleOpen":false,"chatHidden":true}')).toMatchObject({ sideWidth: 400, peopleOpen: false, chatHidden: true });
  });
});
