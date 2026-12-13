// @ts-check
// "Watched earlier": what the room played in the last day, for everyone, even newcomers.
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const FIRST = "https://fixtures.2gether.test/first.webm";
const SECOND = "https://fixtures.2gether.test/second.webm";
const clip = fs.readFileSync(path.join(__dirname, "..", "fixtures", "clip.webm"));
const roomUrl = () => `/room/e2e-history-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name) {
  const context = await browser.newContext({ reducedMotion: "reduce", reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.route("https://fixtures.2gether.test/**", r => r.fulfill({ status: 200, contentType: "video/webm", body: clip }));
  await page.goto(url);
  return { context, page };
}

async function pick(page, url, now = false) {
  await page.getByTestId("video-url").fill(url);
  if (now) await page.getByTestId("play-now").click();
  else await page.getByTestId("video-url").press("Enter");
  await page.waitForFunction(u => window.room2.sync.source?.url === u && window.room2.sync.status === "ready", url);
}

test("a newcomer sees what the room watched and can put it back on for everyone", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  await pick(a.page, FIRST);
  await a.page.getByRole("button", { name: "Change video" }).click();
  await pick(a.page, SECOND, true);
  await a.page.keyboard.press("Escape");
  await expect(a.page.getByTestId("history-toggle")).toContainText("Watched earlier · 1");

  const b = await join(browser, url, "Ayşe");
  await b.page.waitForFunction(() => window.room2.history.length === 2);
  await b.page.getByTestId("history-toggle").click();
  const item = b.page.getByTestId("history-item");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("first.webm");
  await item.hover();
  await item.getByTestId("history-play").click();

  await a.page.waitForFunction(u => window.room2.sync.source?.url === u, FIRST);
  await expect(a.page.getByTestId("history-toggle")).toContainText("Watched earlier · 1");
  expect(await a.page.evaluate(() => window.room2.history.map(h => h.url))).toEqual([FIRST, SECOND]);

  // The panel remembers it was opened.
  await b.page.reload();
  await expect(b.page.getByTestId("history-item")).toHaveCount(1);

  for (const p of [a, b]) await p.context.close();
});
