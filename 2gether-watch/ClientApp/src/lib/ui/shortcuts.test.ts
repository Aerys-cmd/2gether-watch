import { describe, expect, it } from "vitest";
import { ownsKey, SeekStepper, SHORTCUT_GROUPS, shortcutFor } from "./shortcuts";

const press = (key: string, more: Partial<KeyboardEvent> = {}) =>
  shortcutFor({ key, metaKey: false, ctrlKey: false, altKey: false, repeat: false, defaultPrevented: false, ...more });

describe("shortcutFor", () => {
  it("knows its keys, with Caps Lock on too", () => {
    expect(press(" ")).toBe("play");
    expect(press("v")).toBe("mic");
    expect(press("V")).toBe("mic");
    expect(press("?")).toBe("help");
    expect(press("ArrowLeft")).toBe("back");
    expect(press("x")).toBeNull();
    expect(press("toString")).toBeNull();
  });

  it("leaves browser shortcuts and keys someone else used alone", () => {
    expect(press("f", { ctrlKey: true })).toBeNull();
    expect(press("c", { metaKey: true })).toBeNull();
    expect(press("ArrowLeft", { altKey: true })).toBeNull();
    expect(press("ArrowLeft", { defaultPrevented: true })).toBeNull();
  });

  it("only repeats seeking while a key is held", () => {
    expect(press("v", { repeat: true })).toBeNull();
    expect(press(" ", { repeat: true })).toBeNull();
    expect(press("ArrowRight", { repeat: true })).toBe("forward");
  });

  it("lists only keys that do what the row says", () => {
    for (const row of SHORTCUT_GROUPS.flatMap(g => g.rows)) {
      const first = row.keys[0]!;
      expect(press(first === "space" ? " " : first === "←" ? "ArrowLeft" : first)).toBe(row.id);
    }
  });
});

describe("ownsKey", () => {
  // Vitest runs without a DOM here: a stand-in with the one method the check uses.
  const el = (tag: string, type = "") => {
    const self = { type, closest: (sel: string) => (sel.split(", ").includes(tag) ? self : null) };
    return self as unknown as EventTarget;
  };

  it("keeps typing out of the shortcuts", () => {
    expect(ownsKey(el("input", "text"), "m")).toBe(true);
    expect(ownsKey(el("input", "url"), " ")).toBe(true);
    expect(ownsKey(el("textarea"), "?")).toBe(true);
    expect(ownsKey(el("select"), "f")).toBe(true);
  });

  it("lets shortcuts work from the seek bar, a tick box and plain elements", () => {
    expect(ownsKey(el("input", "range"), " ")).toBe(false);
    expect(ownsKey(el("input", "range"), "ArrowRight")).toBe(false);
    expect(ownsKey(el("input", "checkbox"), "m")).toBe(false);
    expect(ownsKey(el("input", "checkbox"), " ")).toBe(true);
    expect(ownsKey(el("button"), "k")).toBe(false);
    expect(ownsKey(null, "k")).toBe(false);
  });
});

describe("SeekStepper", () => {
  it("adds up quick presses even while the player still reports the old time", () => {
    const s = new SeekStepper();
    expect(s.step(5, 60, 300, false, 1000)).toBe(65);
    expect(s.step(5, 60, 300, false, 1200)).toBe(70);
    expect(s.step(-10, 60, 300, false, 1400)).toBe(60);
    // Later, the player's own time counts again.
    expect(s.step(5, 90, 300, false, 5000)).toBe(95);
  });

  it("stays inside the video", () => {
    const s = new SeekStepper();
    expect(s.step(-5, 2, 300, false, 0)).toBe(0);
    s.reset();
    expect(s.step(10, 295, 300, false, 10)).toBe(300);
  });

  it("thins out a held key", () => {
    const s = new SeekStepper();
    expect(s.step(5, 0, 300, false, 1000)).toBe(5);
    expect(s.step(5, 0, 300, true, 1030)).toBeNull();
    expect(s.step(5, 0, 300, true, 1160)).toBe(10);
  });
});
