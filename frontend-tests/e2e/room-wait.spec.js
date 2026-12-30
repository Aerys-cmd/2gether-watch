/**
 * "Wait for everyone": the room holds its video while someone's is loading or buffering, for a
 * limited time, unless someone says to go on or the setting is off.
 */
const { test, expect, devices } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const CLIP_URL = "https://fixtures.2gether.test/clip.webm";
const clip = fs.readFileSync(path.join(__dirname, "..", "fixtures", "clip.webm"));
const serveClip = r => r.fulfill({ status: 200, contentType: "video/webm", body: clip });
const roomUrl = () => `/room/e2e-wait-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name, { serve = serveClip, ...contextOptions } = {}) {
  const context = await browser.newContext({ reducedMotion: "reduce", ...contextOptions });
  const page = await context.newPage();
  await page.addInitScript(n => {
    localStorage.setItem("2gw_username", n);
    window.__events = [];
    window.gtag = (kind, event, params) => { if (kind === "event") window.__events.push({ event, ...params }); };
  }, name);
  await page.route(CLIP_URL, serve);
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!window.room2?.selfId)).toBe(true);
  return { context, page };
}

const position = page => page.evaluate(() => window.room2.engine.player.currentTime());
const moving = page => page.evaluate(() => { const v = document.querySelector("video.surface"); return !v.paused; });
const events = (page, name) => page.evaluate(n => window.__events.filter(e => e.event === n), name);

/** Two people with the clip loaded (paused). */
async function watching(browser, optionsB) {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe", optionsB);
  await expect.poll(() => a.page.evaluate(() => window.room2.present[0]?.name)).toBe("Ayşe");
  await a.page.getByTestId("video-url").fill(CLIP_URL);
  await a.page.getByTestId("video-url").press("Enter");
  await expect.poll(() => a.page.evaluate(() => window.room2.sync.status)).toBe("ready");
  return { a, b };
}

// The player's own "ran out of data" and "going again" events; a real network stall can't be timed in a test.
const stall = page => page.evaluate(() => { const v = document.querySelector("video.surface"); v.pause(); v.dispatchEvent(new Event("waiting")); });
const recover = page => page.evaluate(() => document.querySelector("video.surface").play());

test("a video starts only once the friend has loaded it too", async ({ browser }) => {
  let release;
  const gate = new Promise(r => (release = r));
  const { a, b } = await watching(browser, { serve: async r => { await gate; await serveClip(r).catch(() => {}); } });
  await expect.poll(() => b.page.evaluate(() => window.room2.sync.status)).toBe("loading");

  await a.page.getByTestId("play-toggle").click();
  await expect(a.page.getByTestId("waiting")).toContainText("Waiting for Ayşe");
  await expect(b.page.getByTestId("they-wait")).toBeVisible();
  await a.page.waitForTimeout(1000);
  expect(await position(a.page)).toBeLessThan(0.3);
  expect(await a.page.evaluate(() => window.room2.sync.playing)).toBe(true);

  release();
  await expect.poll(() => position(b.page)).toBeGreaterThan(0.3);
  await expect.poll(() => position(a.page)).toBeGreaterThan(0.3);
  await expect(a.page.getByTestId("waiting")).toHaveCount(0);
  const [waited] = await events(b.page, "room_waited");
  expect(waited).toMatchObject({ kind: "html5", outcome: "ready", peers: 1 });
  expect(await events(a.page, "room_waited")).toEqual([]);

  await a.context.close();
  await b.context.close();
});

test("someone who buffers holds the room, and it goes on by itself", async ({ browser }) => {
  const { a, b } = await watching(browser);
  await a.page.getByTestId("play-toggle").click();
  await expect.poll(() => position(b.page)).toBeGreaterThan(0.2);

  await stall(b.page);
  await expect(a.page.getByTestId("waiting")).toContainText("Waiting for Ayşe");
  expect(await moving(a.page)).toBe(false);
  expect(Math.abs((await position(a.page)) - (await position(b.page)))).toBeLessThan(0.6);

  await recover(b.page);
  await expect(a.page.getByTestId("waiting")).toHaveCount(0);
  await expect.poll(() => moving(a.page)).toBe(true);

  await a.context.close();
  await b.context.close();
});

test("go on without them, on a phone", async ({ browser }) => {
  const { defaultBrowserType, ...phone } = devices["Pixel 7"];
  const { a, b } = await watching(browser);
  const c = await join(browser, new URL(a.page.url()).pathname, "Can", phone);
  await expect.poll(() => c.page.evaluate(() => window.room2.sync.status)).toBe("ready");
  await a.page.getByTestId("play-toggle").click();
  await expect.poll(() => position(b.page)).toBeGreaterThan(0.2);
  await stall(b.page);
  await expect(c.page.getByTestId("waiting")).toContainText("Waiting for Ayşe");
  await c.page.getByTestId("go-on").click();
  await expect(a.page.getByTestId("waiting")).toHaveCount(0);
  await expect.poll(() => moving(a.page)).toBe(true);
  await expect.poll(() => moving(c.page)).toBe(true);
  await expect(a.page.getByTestId("chat-list")).toContainText("the room went on without them");
  await expect(b.page.getByTestId("chat-list")).toContainText("the others went on");
  await expect.poll(() => events(b.page, "room_waited")).toMatchObject([{ outcome: "skipped" }]);

  await Promise.all([a, b, c].map(p => p.context.close()));
});

test("the setting belongs to the room", async ({ browser }) => {
  const { a, b } = await watching(browser);
  await a.page.getByRole("button", { name: "Change video" }).first().click();
  const toggle = a.page.getByTestId("wait-toggle");
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await a.page.keyboard.press("Escape");
  await expect.poll(() => b.page.evaluate(() => window.room2.waitForAll)).toBe(false);
  expect(await events(a.page, "wait_set")).toMatchObject([{ on: false }]);

  await a.page.getByTestId("play-toggle").click();
  await expect.poll(() => position(b.page)).toBeGreaterThan(0.2);
  await stall(b.page);
  await a.page.waitForTimeout(1600);
  expect(await a.page.evaluate(() => window.room2.sync.held)).toBe(false);

  // Someone who comes later gets the room's choice.
  const c = await join(browser, new URL(a.page.url()).pathname, "Can");
  await expect.poll(() => c.page.evaluate(() => window.room2.waitForAll)).toBe(false);

  await Promise.all([a, b, c].map(p => p.context.close()));
});
