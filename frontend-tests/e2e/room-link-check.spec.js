/**
 * A pasted direct link is tried on the sender's side before the room gets it: a web page or a
 * broken link must not stop what everyone is watching.
 */
const { test, expect, devices } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const HOST = "https://fixtures.2gether.test";
const CLIP_URL = `${HOST}/clip.webm`;
const PAGE_URL = `${HOST}/some-film-page`;
const clip = fs.readFileSync(path.join(__dirname, "..", "fixtures", "clip.webm"));
const serveClip = r => r.fulfill({ status: 200, contentType: "video/webm", body: clip });

const roomUrl = () => `/room/e2e-link-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name, contextOptions = {}) {
  const context = await browser.newContext({ reducedMotion: "reduce", ...contextOptions });
  const page = await context.newPage();
  await page.addInitScript(n => {
    localStorage.setItem("2gw_username", n);
    window.__events = [];
    window.gtag = (kind, event, params) => { if (kind === "event") window.__events.push({ event, ...params }); };
  }, name);
  await page.route(`${HOST}/**`, r => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><p>A film site" }));
  await page.route(CLIP_URL, serveClip);
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!window.room2?.selfId)).toBe(true);
  return { context, page };
}

const sourceUrl = page => page.evaluate(() => window.room2.sync.source?.url ?? null);
const events = (page, name) => page.evaluate(n => window.__events.filter(e => e.event === n), name);

async function paste(page, link, button) {
  await page.getByRole("button", { name: "Change video" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("video-url").fill(link);
  await dialog.getByTestId(button).click();
}

test("a web page link leaves the room on its video and only tells the one who pasted it", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.getByTestId("video-url").fill(CLIP_URL);
  await a.page.getByTestId("video-url").press("Enter");
  await expect.poll(() => sourceUrl(b.page)).toBe(CLIP_URL);

  await paste(a.page, PAGE_URL, "play-now");
  const note = a.page.getByTestId("bad-link");
  await expect(note).toContainText("doesn’t open as a video");
  await expect(note.getByTestId("bad-link-screen")).toBeVisible();
  expect(await sourceUrl(a.page)).toBe(CLIP_URL);
  expect(await sourceUrl(b.page)).toBe(CLIP_URL);
  expect(await b.page.evaluate(() => window.room2.sync.status)).not.toBe("error");
  await expect(b.page.getByTestId("bad-link")).toHaveCount(0);

  // The event says that and why, never which link.
  const sent = await events(a.page, "link_rejected");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ via: "picker", action: "play", reason: "unsupported" });
  expect(JSON.stringify(sent)).not.toContain("fixtures");
  expect(await events(a.page, "player_error")).toHaveLength(0);

  await note.getByRole("button", { name: "Dismiss" }).click();
  await expect(note).toHaveCount(0);

  // The queue would hit the same wall later, so it doesn't take the link either.
  await paste(a.page, PAGE_URL, "queue-add");
  await expect(note).toBeVisible();
  expect(await a.page.evaluate(() => window.room2.queue.length)).toBe(0);

  await a.context.close();
  await b.context.close();
});

test("a newer choice wins over a link that is still being checked", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz");
  let release;
  const held = new Promise(r => (release = r));
  const slow = `${HOST}/slow.webm`;
  await a.page.route(slow, async r => { await held; await serveClip(r).catch(() => {}); });

  await a.page.getByTestId("video-url").fill(slow);
  await a.page.getByTestId("video-url").press("Enter");
  await expect(a.page.getByTestId("room-notice")).toContainText("Checking the link");
  expect(await sourceUrl(a.page)).toBeNull();

  await a.page.getByTestId("video-url").fill(CLIP_URL);
  await a.page.getByTestId("video-url").press("Enter");
  await expect.poll(() => sourceUrl(a.page)).toBe(CLIP_URL);
  release();
  await expect(a.page.getByTestId("room-notice")).toHaveCount(0);
  expect(await sourceUrl(a.page)).toBe(CLIP_URL);
  await a.context.close();
});

test("a host that doesn't answer in time still gets its chance", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz");
  const silent = `${HOST}/silent.webm`;
  await a.page.route(silent, () => { /* never answered */ });
  await a.page.getByTestId("video-url").fill(silent);
  await a.page.getByTestId("video-url").press("Enter");
  await expect.poll(() => sourceUrl(a.page), { timeout: 12_000 }).toBe(silent);
  await expect(a.page.getByTestId("bad-link")).toHaveCount(0);
  await a.context.close();
});

test("on a phone the message says screen sharing needs a computer", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz", {
    ...devices["Pixel 7"],
  });
  // Playwright's phone is desktop Chromium underneath: a real one has no getDisplayMedia.
  await a.page.addInitScript(() => { delete MediaDevices.prototype.getDisplayMedia; });
  await a.page.reload();
  await a.page.getByTestId("video-url").first().fill(PAGE_URL);
  await a.page.getByTestId("video-url").first().press("Enter");
  const note = a.page.getByTestId("bad-link");
  await expect(note).toContainText("Screen sharing works from a computer.");
  await expect(note.getByTestId("bad-link-screen")).toHaveCount(0);
  await a.context.close();
});

test("links queued in a row keep their order even when the first one is slow to open", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz");
  await a.page.route(`${HOST}/first.webm`, async r => { await new Promise(done => setTimeout(done, 800)); await serveClip(r); });
  await a.page.route(`${HOST}/second.webm`, serveClip);
  await a.page.evaluate(h => { for (const n of ["first", "second"]) void window.room2.addToQueue({ kind: "html5", url: `${h}/${n}.webm` }); }, HOST);
  await expect.poll(() => a.page.evaluate(() => window.room2.queue.map(i => i.title))).toEqual(["first.webm", "second.webm"]);
  await a.context.close();
});
