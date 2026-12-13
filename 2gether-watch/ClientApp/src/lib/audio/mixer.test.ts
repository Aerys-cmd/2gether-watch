import { describe, expect, it } from "vitest";
import { Mixer, personKey } from "./mixer.svelte";
import { routeFor } from "./output";

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; }, clear: () => m.clear(), key: i => [...m.keys()][i] ?? null,
    getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k),
  };
}

describe("Mixer", () => {
  it("starts everything at full volume", () => {
    const m = new Mixer(memory());
    expect(m.film).toEqual({ volume: 1, muted: false });
    expect(m.person("Ayşe")).toEqual({ volume: 1, muted: false });
  });

  it("keeps the video and each voice apart, and remembers them for the next room", () => {
    const store = memory();
    const m = new Mixer(store);
    m.setFilm(0.4);
    m.setPerson("Ayşe", 0.25);
    m.togglePerson("Mehmet");
    const next = new Mixer(store);
    expect(next.film).toEqual({ volume: 0.4, muted: false });
    expect(next.person(" ayşe ")).toEqual({ volume: 0.25, muted: false });
    expect(next.person("Mehmet")).toEqual({ volume: 1, muted: true });
  });

  it("brings back the old level on unmute, and a level unmutes", () => {
    const m = new Mixer(memory());
    m.setPerson("Ayşe", 0.3);
    m.togglePerson("Ayşe");
    expect(m.person("Ayşe")).toEqual({ volume: 0.3, muted: true });
    m.togglePerson("Ayşe");
    expect(m.person("Ayşe")).toEqual({ volume: 0.3, muted: false });
    m.toggleFilm();
    m.setFilm(0.5);
    expect(m.film).toEqual({ volume: 0.5, muted: false });
  });

  it("clamps levels and forgets people back at full volume", () => {
    const store = memory();
    const m = new Mixer(store);
    m.setPerson("Ayşe", 3);
    m.setFilm(-1);
    expect(m.person("Ayşe").volume).toBe(1);
    expect(m.film.volume).toBe(0);
    expect(Object.keys(m.people)).toEqual([]);
  });

  it("survives junk in storage", () => {
    const store = memory();
    store.setItem("2gw_mix", JSON.stringify({ film: { volume: "loud" }, people: { x: { volume: 7, muted: "yes" } } }));
    const m = new Mixer(store);
    expect(m.film).toEqual({ volume: 1, muted: false });
    expect(m.person("x")).toEqual({ volume: 1, muted: false });
    store.setItem("2gw_mix", "{");
    expect(new Mixer(store).film.volume).toBe(1);
  });

  it("matches people by name, ignoring case and spaces", () => {
    expect(personKey("  AYŞE ")).toBe(personKey("ayşe"));
  });
});

describe("routeFor", () => {
  it("uses the element (and Chrome's echo canceller) wherever element volume works", () => {
    expect(routeFor(false, 0.3, false)).toBe("element");
    expect(routeFor(false, 1, true)).toBe("element");
  });
  it("uses Web Audio on iOS only for a level between silent and full", () => {
    expect(routeFor(true, 0.3, false)).toBe("graph");
    expect(routeFor(true, 1, false)).toBe("element");
    expect(routeFor(true, 0.3, true)).toBe("element");
  });
});
