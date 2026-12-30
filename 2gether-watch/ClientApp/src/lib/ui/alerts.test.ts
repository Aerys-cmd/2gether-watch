import { describe, expect, it, vi } from "vitest";
import { TabAlerts, canNotify, sleepsInBackground, type Activity, type NotifyPermission } from "./alerts.svelte";

function memory(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; }, clear: () => m.clear(), key: i => [...m.keys()][i] ?? null,
    getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k),
  };
}

function setup(o: { storage?: Storage; permission?: NotifyPermission; answer?: NotifyPermission } = {}) {
  const w = { hidden: true, title: "Room", now: 0, permission: o.permission ?? "default" as NotifyPermission };
  const chimes: string[] = [];
  const shown: Activity[] = [];
  const closed = vi.fn();
  const ask = vi.fn(async () => (w.permission = o.answer ?? "granted"));
  const alerts = new TabAlerts({
    hidden: () => w.hidden,
    title: { get: () => w.title, set: v => (w.title = v) },
    chime: k => chimes.push(k),
    notifications: { permission: () => w.permission, ask, show: a => { shown.push(a); return closed; } },
    storage: o.storage ?? memory(),
    now: () => w.now,
  });
  return { w, chimes, shown, closed, ask, alerts };
}

const joined: Activity = { kind: "joined", name: "Ayşe" };
const message: Activity = { kind: "message", name: "Ayşe", text: "hi" };

describe("TabAlerts", () => {
  it("does nothing while the tab is in front", () => {
    const s = setup();
    s.w.hidden = false;
    s.alerts.note(joined);
    expect(s.w.title).toBe("Room");
    expect(s.chimes).toEqual([]);
  });

  it("counts in the title and puts it back on return", () => {
    const s = setup();
    s.alerts.note(joined);
    s.alerts.note(message);
    expect(s.w.title).toBe("(2) Room");
    s.w.hidden = false;
    s.alerts.visibilityChanged();
    expect(s.w.title).toBe("Room");
    expect(s.alerts.missed).toBe(0);
    s.w.hidden = true;
    s.alerts.visibilityChanged();
    s.alerts.note(message);
    expect(s.w.title).toBe("(1) Room");
  });

  it("sounds for every arrival but only now and then for messages", () => {
    const s = setup();
    s.alerts.note(message);
    s.w.now = 5_000;
    s.alerts.note(message);
    s.alerts.note(joined);
    s.w.now = 14_000;
    s.alerts.note(message);
    s.w.now = 15_000;
    s.alerts.note(message);
    expect(s.chimes).toEqual(["message", "joined", "message"]);
  });

  it("remembers the sound switched off, and still counts", () => {
    const storage = memory();
    setup({ storage }).alerts.setSound(false, "mixer");
    const s = setup({ storage });
    s.alerts.note(joined);
    expect(s.alerts.sound).toBe(false);
    expect(s.chimes).toEqual([]);
    expect(s.w.title).toBe("(1) Room");
  });

  it("asks before the first notification, and closes it on return", async () => {
    const s = setup();
    s.alerts.note(joined);
    expect(s.shown).toEqual([]);
    await s.alerts.setNotify(true, "invite");
    expect(s.ask).toHaveBeenCalledOnce();
    s.alerts.note(message);
    expect(s.shown).toEqual([message]);
    s.w.hidden = false;
    s.alerts.visibilityChanged();
    expect(s.closed).toHaveBeenCalledOnce();
    await s.alerts.setNotify(false, "mixer");
    s.w.hidden = true;
    s.alerts.note(message);
    expect(s.shown).toHaveLength(1);
  });

  it("stays off when the browser says no, or takes the permission back", async () => {
    const no = setup({ answer: "denied" });
    await no.alerts.setNotify(true, "invite");
    expect(no.alerts.notify).toBe(false);
    expect(no.alerts.permission).toBe("denied");
    const storage = memory({ "2gw_alerts": JSON.stringify({ sound: true, notify: true }) });
    expect(setup({ storage, permission: "granted" }).alerts.notify).toBe(true);
    expect(setup({ storage, permission: "denied" }).alerts.notify).toBe(false);
  });

  it("survives a broken saved setting", () => {
    expect(setup({ storage: memory({ "2gw_alerts": "{" }) }).alerts.sound).toBe(true);
  });
});

describe("where it can work", () => {
  const ipad = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/19.0 Safari/605.1.15";
  it("knows iPhone and iPad (also as a Mac) from a real Mac", () => {
    expect(sleepsInBackground("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)", 5)).toBe(true);
    expect(sleepsInBackground(ipad, 5)).toBe(true);
    expect(sleepsInBackground(ipad, 0)).toBe(false);
  });
  it("offers notifications on computers only", () => {
    vi.stubGlobal("Notification", class {});
    expect(canNotify("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 10)).toBe(true);
    expect(canNotify("Mozilla/5.0 (Linux; Android 16; Pixel 9)", 5)).toBe(false);
    vi.unstubAllGlobals();
    expect(canNotify("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 0)).toBe(false);
  });
});
