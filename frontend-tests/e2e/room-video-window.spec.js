// @ts-check
// A floating video keeps its subtitles: with subtitles on, the stage's <video> moves into a window
// of ours (Document Picture-in-Picture) with the lines over it and buttons that act on the room,
// and comes back to the page without a stop.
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

const srt = {
  name: "film.srt", mimeType: "application/x-subrip",
  buffer: Buffer.from("1\n00:00:00,000 --> 00:00:20,000\nFirst line\n\n2\n00:00:20,000 --> 00:01:00,000\nSecond line\n"),
};
const roomUrl = () => `/room/e2e-vwin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name, init = null) {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  if (init) await page.addInitScript(init);
  await page.route(CLIP_URL, serveClip);
  await page.route("https://player.kick.com/**", r => r.fulfill({ contentType: "text/html", body: "<!doctype html><body>KICK</body>" }));
  await page.goto(url);
  return { context, page };
}

async function loadFilm(page) {
  await page.getByTestId("video-url").fill(CLIP_URL);
  await page.getByTestId("video-url").press("Enter");
  await page.waitForFunction(() => window.room2.sync.status === "ready");
  await page.getByTestId("subs-file").setInputFiles(srt);
  await expect(page.getByTestId("subtitles")).toHaveText("First line");
}

/** Clicks the picture-in-picture button and returns the floating window as a page. */
async function float({ context, page }) {
  const opened = context.waitForEvent("page");
  await page.getByTestId("pip").click();
  return opened;
}

const playing = page => page.evaluate(() => window.room2.sync.playing);
const time = page => page.evaluate(() => window.room2.engine.player.currentTime());

test("the floating video shows the subtitles, and its buttons act on the room", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1);
  await loadFilm(a.page);
  await b.page.waitForFunction(() => window.room2.sync.status === "ready");
  await a.page.getByTestId("play-toggle").click();
  await b.page.waitForFunction(() => window.room2.sync.playing);

  const win = await float(a);
  await expect(win.getByTestId("subtitles")).toHaveText("First line");
  await expect(win.locator("video")).toBeVisible();
  await expect(a.page.locator("video.surface")).toHaveCount(0);
  await expect(a.page.getByTestId("subtitles")).toHaveCount(0);
  await expect(a.page.getByTestId("pip")).toHaveAttribute("aria-pressed", "true");

  // The move didn't stop the film, for anyone.
  const at = await time(a.page);
  await expect.poll(() => time(a.page)).toBeGreaterThan(at + 0.3);
  expect(await playing(b.page)).toBe(true);

  // Pause, +10 s and a key, from the window.
  await win.getByTestId("video-window").hover();
  await win.getByTestId("vw-play").click();
  await b.page.waitForFunction(() => !window.room2.sync.playing);
  const paused = await time(b.page);
  await win.getByTestId("vw-forward").click();
  await expect.poll(() => time(b.page)).toBeGreaterThan(paused + 8);
  await win.waitForTimeout(900);
  await win.getByTestId("vw-forward").click();
  await expect(win.getByTestId("subtitles")).toHaveText("Second line");
  await win.locator("body").press("k");
  await b.page.waitForFunction(() => window.room2.sync.playing);

  // Hide and show the lines there.
  await win.getByTestId("vw-subs").click();
  await expect(win.getByTestId("subtitles")).toHaveCount(0);
  await win.getByTestId("vw-subs").click();
  await expect(win.getByTestId("subtitles")).toHaveText("Second line");

  // Back on the page, still playing, subtitles too.
  await a.page.getByTestId("video-back").click();
  await expect(a.page.locator("video.surface")).toBeVisible();
  await expect(a.page.getByTestId("subtitles")).toHaveText("Second line");
  expect(win.isClosed()).toBe(true);
  expect(await a.page.evaluate(() => document.querySelector("video")?.paused)).toBe(false);
  expect(await playing(b.page)).toBe(true);

  // Closing the window itself brings the video back as well.
  const again = await float(a);
  await expect(again.locator("video")).toBeVisible();
  await a.page.evaluate(() => /** @type {any} */ (window).documentPictureInPicture.window.close());
  await expect(a.page.locator("video.surface")).toBeVisible();
  await expect(a.page.getByTestId("pip")).toHaveAttribute("aria-pressed", "false");
  expect(await playing(b.page)).toBe(true);
  for (const p of [a, b]) await p.context.close();
});

test("the window closes when an embed takes the stage, and the next film plays on the page", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz");
  await loadFilm(a.page);
  const win = await float(a);
  await expect(win.getByTestId("video-window")).toBeVisible();
  await a.page.evaluate(() => window.room2.loadVideo({ kind: "kick", channel: "somestreamer", url: "https://kick.com/somestreamer" }));
  await expect.poll(() => win.isClosed()).toBe(true);
  await a.page.evaluate(u => window.room2.loadVideo({ kind: "html5", url: u }), CLIP_URL);
  await a.page.waitForFunction(() => window.room2.sync.status === "ready");
  await expect(a.page.locator("video.surface")).toBeVisible();
  await a.context.close();
});

test("in a locked room a guest can float the film but not steer it", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  await loadFilm(a.page);
  const b = await join(browser, url, "Ayşe");
  await expect(b.page.getByTestId("subtitles")).toHaveText("First line");
  await a.page.getByTestId("lock-toggle").click();
  await b.page.waitForFunction(() => window.room2.control.locked && !window.room2.canControl);
  const win = await float(b);
  await expect(win.getByTestId("vw-play")).toBeDisabled();
  await expect(win.getByTestId("vw-forward")).toBeDisabled();
  await expect(win.getByTestId("vw-subs")).toBeEnabled();
  // The button closes the window it is in, sometimes before click() has reported back; what counts is that it closed.
  const closed = win.waitForEvent("close");
  await win.getByTestId("vw-exit").click().catch(e => { if (!/has been closed/.test(String(e))) throw e; });
  await closed;
  await expect(b.page.locator("video.surface")).toBeVisible();
  for (const p of [a, b]) await p.context.close();
});

test("a shared file keeps reaching the others while it floats", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1);
  await a.page.getByTestId("file-input").setInputFiles(path.join(__dirname, "..", "fixtures", "clip.webm"));
  await a.page.waitForFunction(() => window.room2.sync.source?.kind === "file" && window.room2.sync.status === "ready");
  await a.page.getByTestId("subs-file").setInputFiles(srt);
  await a.page.evaluate(() => window.room2.play());
  const frames = () => b.page.evaluate(() => document.querySelector("video.surface")?.getVideoPlaybackQuality().totalVideoFrames ?? 0);
  await expect.poll(frames).toBeGreaterThan(0);

  // Both float it: the sharer's own picture, and the stream the other one receives.
  const winA = await float(a);
  await expect(winA.getByTestId("subtitles")).toHaveText("First line");
  const before = await frames();
  await expect.poll(frames).toBeGreaterThan(before + 5);
  const winB = await float(b);
  const v = winB.locator("video");
  const at = await v.evaluate(e => /** @type {HTMLVideoElement} */ (e).getVideoPlaybackQuality().totalVideoFrames);
  await expect.poll(() => v.evaluate(e => /** @type {HTMLVideoElement} */ (e).getVideoPlaybackQuality().totalVideoFrames)).toBeGreaterThan(at + 5);
  for (const p of [a, b]) await p.context.close();
});

test("without the floating window API the video still floats, the plain way", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz", () => { delete /** @type {any} */ (window).documentPictureInPicture; });
  await loadFilm(a.page);
  await a.page.getByTestId("pip").click();
  await expect.poll(() => a.page.evaluate(() => document.pictureInPictureElement?.matches("video.surface") ?? false)).toBe(true);
  await a.context.close();
});
