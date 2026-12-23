// @ts-check
// Keyboard shortcuts: the list ("?"), the keys that act on the room or on this person only,
// and the places where a key must stay with what has focus (typing, the splitter, a dialog).
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const CLIP_URL = "https://fixtures.2gether.test/clip.webm";
const clip = fs.readFileSync(path.join(__dirname, "..", "fixtures", "clip.webm"));

function serveClip(route) {
  const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers()["range"] ?? "");
  if (!range) return route.fulfill({ status: 200, contentType: "video/webm", headers: { "Accept-Ranges": "bytes" }, body: clip });
  const start = Number(range[1]);
  const end = range[2] ? Math.min(Number(range[2]), clip.length - 1) : clip.length - 1;
  return route.fulfill({
    status: 206,
    contentType: "video/webm",
    headers: { "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${clip.length}` },
    body: clip.subarray(start, end + 1),
  });
}

const roomUrl = () => `/room/e2e-keys-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name) {
  const context = await browser.newContext({ reducedMotion: "reduce", permissions: ["microphone"] });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.route(CLIP_URL, serveClip);
  await page.goto(url);
  return { context, page };
}

async function loadClip(page) {
  await page.getByTestId("video-url").fill(CLIP_URL);
  await page.getByTestId("video-url").press("Enter");
  await page.waitForFunction(() => window.room2.sync.status === "ready");
}

const time = page => page.evaluate(() => window.room2.engine.player.currentTime());

test("play and seek keys reach the whole room, also right after using the seek bar", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1);
  await loadClip(a.page);
  await b.page.waitForFunction(() => window.room2.sync.status === "ready");
  const length = await a.page.evaluate(() => window.room2.engine.player.duration());
  expect(length).toBeGreaterThan(5);

  // The seek bar keeps focus after a click; the arrows still mean 5 s, not one slider notch.
  await a.page.getByTestId("seek").focus();
  await a.page.keyboard.press("ArrowRight");
  await expect.poll(() => time(b.page)).toBeCloseTo(5, 0);
  await a.page.keyboard.press("j");
  await expect.poll(() => time(b.page)).toBeCloseTo(0, 0);
  // Quick presses add up, and stop at the end of the clip.
  await a.page.keyboard.press("ArrowRight");
  await a.page.keyboard.press("ArrowRight");
  await expect.poll(() => time(b.page)).toBeCloseTo(Math.min(10, length), 0);
  await a.page.waitForTimeout(900);
  await a.page.keyboard.press("j");
  await expect.poll(() => time(b.page)).toBeLessThan(1);

  await a.page.keyboard.press("Space");
  await b.page.waitForFunction(() => window.room2.sync.playing === true);
  await a.page.keyboard.press("K"); // Caps Lock
  await b.page.waitForFunction(() => window.room2.sync.playing === false);

  for (const p of [a, b]) await p.context.close();
});

test("V switches my microphone, S my subtitles, C my chat", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1);

  await a.page.locator("body").press("v");
  await expect(a.page.getByTestId("mic")).toHaveAttribute("aria-pressed", "true");
  await b.page.waitForFunction(() => window.room2.present[0]?.mic === true);
  await a.page.locator("body").press("v");
  await b.page.waitForFunction(() => window.room2.present[0]?.mic === false);

  await loadClip(a.page);
  await a.page.getByTestId("subs-file").setInputFiles({
    name: "film.srt", mimeType: "application/x-subrip", buffer: Buffer.from("1\n00:00:00,000 --> 00:01:00,000\nMerhaba\n"),
  });
  for (const p of [a, b]) await expect(p.page.getByTestId("subtitles")).toContainText("Merhaba");
  await a.page.locator("body").press("s");
  await expect(a.page.getByTestId("subtitles")).toHaveCount(0);
  await expect(b.page.getByTestId("subtitles")).toContainText("Merhaba");
  await expect(a.page.getByTestId("chat-input")).toBeVisible();
  await a.page.locator("body").press("c");
  await expect(a.page.getByTestId("chat-input")).toHaveCount(0);

  for (const p of [a, b]) await p.context.close();
});

test("keys stay with what has focus: typing, the splitter, an open dialog", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz");
  await loadClip(a.page);

  await a.page.getByTestId("chat-input").pressSequentially("vay ? k");
  await expect(a.page.getByTestId("chat-input")).toHaveValue("vay ? k");
  await expect(a.page.getByTestId("shortcuts")).toHaveCount(0);
  await expect(a.page.getByTestId("mic")).toHaveAttribute("aria-pressed", "false");
  expect(await a.page.evaluate(() => window.room2.sync.playing)).toBe(false);

  await a.page.getByRole("separator").focus();
  await a.page.keyboard.press("ArrowRight");
  await a.page.waitForTimeout(300);
  expect(await time(a.page)).toBe(0);

  // "?" opens the list, keys do nothing behind it, "?" closes it again.
  await a.page.locator("body").press("?");
  const list = a.page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(list).toBeVisible();
  await expect(list.getByTestId("shortcuts")).toContainText("Microphone on or off");
  await a.page.keyboard.press("v");
  await a.page.keyboard.press("k");
  await expect(a.page.getByTestId("mic")).toHaveAttribute("aria-pressed", "false");
  expect(await a.page.evaluate(() => window.room2.sync.playing)).toBe(false);
  await a.page.keyboard.press("?");
  await expect(list).toBeHidden();

  // The same list from its button, closed with Escape.
  await a.page.getByTestId("open-shortcuts").click();
  await expect(list).toBeVisible();
  await a.page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await a.context.close();
});

test("a locked room says no to a guest's keys", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  await loadClip(a.page);
  const b = await join(browser, url, "Ayşe");
  await b.page.waitForFunction(() => window.room2.sync.status === "ready");
  await a.page.getByTestId("lock-toggle").click();
  await b.page.waitForFunction(() => window.room2.control.locked && !window.room2.canControl);
  await b.page.locator("body").press("ArrowRight");
  await expect(b.page.getByRole("alert")).toContainText("Deniz");
  expect(await time(b.page)).toBe(0);
  expect(await time(a.page)).toBe(0);
  for (const p of [a, b]) await p.context.close();
});
