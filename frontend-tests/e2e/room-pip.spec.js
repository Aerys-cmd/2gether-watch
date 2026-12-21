// @ts-check
// Picture-in-picture: the stage's own <video> (a video link here) floats over other tabs, and the
// floating window's play/pause act on the whole room, not just this tab. Embeds (Kick, YouTube…)
// are iframes no browser can float, so they get no button.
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

const roomUrl = () => `/room/e2e-pip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name) {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.route(CLIP_URL, serveClip);
  await page.route("https://player.kick.com/**", r => r.fulfill({ contentType: "text/html", body: "<!doctype html><body>KICK</body>" }));
  await page.goto(url);
  return { context, page };
}

const floating = page => page.evaluate(() => document.pictureInPictureElement?.matches("video.surface") ?? false);

test("the video floats in its own window; pausing it there pauses the room", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1);

  await a.page.getByTestId("video-url").fill(CLIP_URL);
  await a.page.getByTestId("video-url").press("Enter");
  for (const p of [a, b]) await p.page.waitForFunction(() => window.room2.sync.status === "ready");

  const pip = a.page.getByTestId("pip");
  await expect(pip).toBeVisible();
  await expect(pip).toHaveAttribute("aria-label", "Picture in picture (P)");
  await pip.click();
  await expect.poll(() => floating(a.page)).toBe(true);
  await expect(pip).toHaveAttribute("aria-pressed", "true");

  await a.page.getByTestId("play-toggle").click();
  await b.page.waitForFunction(() => window.room2.sync.playing === true);
  await expect.poll(() => a.page.evaluate(() => navigator.mediaSession.playbackState)).toBe("playing");

  // The floating window's own pause (Safari and Firefox pause the <video> itself) reaches everyone.
  await a.page.evaluate(() => /** @type {HTMLVideoElement} */ (document.querySelector("video.surface")).pause());
  await b.page.waitForFunction(() => window.room2.sync.playing === false);
  await expect.poll(() => a.page.evaluate(() => navigator.mediaSession.playbackState)).toBe("paused");

  // …and so does its play button.
  await a.page.evaluate(() => /** @type {HTMLVideoElement} */ (document.querySelector("video.surface")).play());
  await b.page.waitForFunction(() => window.room2.sync.playing === true);

  // P brings it back to the page.
  await a.page.locator("body").press("p");
  await expect.poll(() => floating(a.page)).toBe(false);
  await expect(pip).toHaveAttribute("aria-pressed", "false");

  for (const p of [a, b]) await p.context.close();
});

test("a floating video goes back to the page when an embed takes the stage", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz");
  await a.page.getByTestId("video-url").fill(CLIP_URL);
  await a.page.getByTestId("video-url").press("Enter");
  await a.page.waitForFunction(() => window.room2.sync.status === "ready");
  await a.page.getByTestId("pip").click();
  await expect.poll(() => floating(a.page)).toBe(true);

  await a.page.evaluate(() => window.room2.loadVideo({ kind: "kick", channel: "somestreamer", url: "https://kick.com/somestreamer" }));
  await a.page.waitForFunction(() => window.room2.sync.source?.kind === "kick");
  await expect.poll(() => a.page.evaluate(() => document.pictureInPictureElement)).toBeNull();
  await expect(a.page.getByTestId("pip")).toHaveCount(0);
  await a.context.close();
});
