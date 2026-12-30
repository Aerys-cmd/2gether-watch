// @ts-check
// Calling someone back to a room in a background tab: a count in the title, a sound, and a notification
// for those who asked. A headless tab is never really hidden, so document.hidden is faked; the sound is
// counted by the notes started, the notification by a stand-in for the browser's.
const { test, expect } = require("@playwright/test");

const roomUrl = () => `/room/e2e-alerts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name, { answer = "granted", ...options } = {}) {
  const context = await browser.newContext({ reducedMotion: "reduce", ...options });
  const page = await context.newPage();
  await page.addInitScript(([n, a]) => {
    localStorage.setItem("2gw_username", n);
    window.events = [];
    window.gtag = (...e) => window.events.push(e);
    let hidden = false;
    Object.defineProperty(document, "hidden", { get: () => hidden });
    Object.defineProperty(document, "visibilityState", { get: () => (hidden ? "hidden" : "visible") });
    window.setHidden = h => { hidden = h; document.dispatchEvent(new Event("visibilitychange")); };
    window.notes = [];
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...t) { window.notes.push(this.frequency.value); return start.apply(this, t); };
    window.shown = [];
    window.Notification = class {
      static permission = "default";
      static async requestPermission() { return (window.Notification.permission = a); }
      constructor(title, o) { this.title = title; this.body = o.body; this.open = true; window.shown.push(this); }
      close() { this.open = false; }
    };
  }, [name, answer]);
  await page.goto(url);
  await page.waitForFunction(() => window.room2?.selfId);
  return { context, page };
}
const say = async (p, text) => { await p.getByTestId("chat-input").fill(text); await p.getByTestId("chat-input").press("Enter"); };
const notes = p => p.evaluate(() => window.notes);
const shown = p => p.evaluate(() => window.shown.map(n => [n.title, n.body, n.open]));

test("a friend arriving and writing calls back someone in another tab", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const title = await a.page.title();
  await expect(a.page.getByTestId("alert-promise")).toBeVisible();
  await a.page.getByTestId("alert-me").click();
  await expect(a.page.getByTestId("alert-me-on")).toBeVisible();
  await a.page.evaluate(() => window.setHidden(true));

  const b = await join(browser, url, "Ayşe");
  await expect(a.page).toHaveTitle(`(1) ${title}`);
  await expect.poll(() => notes(a.page)).toEqual([659, 988]);
  await say(b.page, "merhaba");
  await expect(a.page).toHaveTitle(`(2) ${title}`);
  await expect.poll(() => notes(a.page)).toHaveLength(2); // the arrival's sound was just now
  expect(await shown(a.page)).toEqual([["Ayşe joined", "They're waiting for you in the room.", true], ["Ayşe", "merhaba", true]]);
  // The newcomer found Deniz there, with the tab in front: nothing to call about.
  await expect(b.page).toHaveTitle(title);
  expect(await notes(b.page)).toEqual([]);

  await a.page.evaluate(() => window.setHidden(false));
  await expect(a.page).toHaveTitle(title);
  expect((await shown(a.page)).at(-1)[2]).toBe(false);
  await say(b.page, "geldin mi");
  await expect(a.page.getByTestId("chat-list")).toContainText("geldin mi");
  await expect(a.page).toHaveTitle(title);

  const sent = await a.page.evaluate(() => window.events.filter(e => /^alert/.test(e[1])).map(e => [e[1], e[2]]));
  expect(sent).toMatchObject([["alerts_set", { kind: "notify", on: true, where: "invite" }], ["alert_return", { kind: "joined", count: 2 }]]);
  expect(JSON.stringify(sent)).not.toMatch(/Ayşe|merhaba/);
  await a.context.close();
  await b.context.close();
});

test("a friend's reload is not an arrival", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1 && window.room2.present[0].clientId);
  const title = await a.page.title();
  await a.page.evaluate(() => window.setHidden(true));
  const before = await a.page.evaluate(() => window.room2.present[0].id);
  await b.page.reload();
  await a.page.waitForFunction(id => window.room2.peers.length === 1 && window.room2.peers[0].id !== id && window.room2.peers[0].clientId, before);
  await expect(a.page).toHaveTitle(title);
  expect(await notes(a.page)).toEqual([]);
  await a.context.close();
  await b.context.close();
});

test("the sound can be switched off for good, and a refused notification stays off", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz", { answer: "denied" });
  await a.page.getByTestId("people-mixer").click();
  await expect(a.page.getByTestId("alert-sound")).toBeChecked();
  await a.page.getByTestId("alert-sound").uncheck();
  await a.page.getByTestId("alert-notify").click();
  await expect(a.page.getByTestId("alert-notify")).not.toBeChecked();
  await expect(a.page.getByTestId("alert-notify")).toBeDisabled();
  await a.page.reload();
  await a.page.waitForFunction(() => window.room2?.selfId);
  await expect(a.page.getByTestId("alert-promise")).toHaveCount(0);
  const title = await a.page.title();
  await a.page.mouse.click(5, 5);
  await a.page.evaluate(() => window.setHidden(true));
  const b = await join(browser, url, "Ayşe");
  await expect(a.page).toHaveTitle(`(1) ${title}`);
  expect(await notes(a.page)).toEqual([]);
  expect(await shown(a.page)).toEqual([]);
  await a.context.close();
  await b.context.close();
});

test("an iPhone, which sleeps in the background, is promised nothing", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz", {
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1",
  });
  await expect(a.page.getByTestId("invite-url")).toBeVisible();
  await expect(a.page.getByTestId("alert-promise")).toHaveCount(0);
  await expect(a.page.getByTestId("alert-me")).toHaveCount(0);
  await a.context.close();
});
