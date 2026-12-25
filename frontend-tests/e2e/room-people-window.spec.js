// @ts-check
// The people in the room in their own always-on-top window (Document Picture-in-Picture): faces,
// microphone and the room's play/pause stay at hand while another tab or app is in front. It works
// with embeds too, which can't float themselves.
const { test, expect } = require("@playwright/test");

const roomUrl = () => `/room/e2e-people-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name, init = null) {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  if (init) await page.addInitScript(init);
  await page.route("https://player.kick.com/**", r => r.fulfill({ contentType: "text/html", body: "<!doctype html><body>KICK</body>" }));
  await page.goto(url);
  return { context, page };
}

/** Clicks the button and returns the floating window as a page. */
async function float({ context, page }) {
  const opened = context.waitForEvent("page");
  await page.getByTestId("people-float").click();
  return opened;
}

test("the floating window shows everyone, live, and its buttons act on the room", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1);

  const win = await float(a);
  await expect(win.getByTestId("tile")).toHaveCount(2);
  await expect(win.locator('[data-name="Ayşe"]')).toBeVisible();
  await expect(a.page.getByTestId("people-float")).toHaveAttribute("aria-pressed", "true");
  // The page's styles came along: tiles sit in a grid, not as plain blocks.
  expect(await win.locator(".tiles").evaluate(el => el.ownerDocument.defaultView?.getComputedStyle(el).display)).toBe("grid");

  // The microphone, from the window.
  await win.getByTestId("pw-mic").click();
  await a.page.waitForFunction(() => window.room2.local.mic === true);
  await expect(win.getByTestId("pw-mic")).toHaveAttribute("aria-pressed", "true");

  // Someone's camera shows up as moving pictures there.
  await b.page.getByTestId("camera").click();
  const video = win.locator('[data-name="Ayşe"] video');
  await expect.poll(() => video.evaluate(v => /** @type {HTMLVideoElement} */ (v).videoWidth)).toBeGreaterThan(0);
  const at = await video.evaluate(v => /** @type {HTMLVideoElement} */ (v).currentTime);
  await expect.poll(() => video.evaluate(v => /** @type {HTMLVideoElement} */ (v).currentTime)).toBeGreaterThan(at);

  // Play/pause appears with a video (an embed here) and moves everyone.
  await expect(win.getByTestId("pw-play")).toHaveCount(0);
  await a.page.evaluate(() => window.room2.loadVideo({ kind: "kick", channel: "somestreamer", url: "https://kick.com/somestreamer" }));
  await b.page.waitForFunction(() => window.room2.sync.source?.kind === "kick");
  const before = await a.page.evaluate(() => window.room2.sync.playing);
  await win.getByTestId("pw-play").click();
  await b.page.waitForFunction(was => window.room2.sync.playing === !was, before);

  // A newcomer appears; everyone fits without scrolling.
  const c = await join(browser, url, "Mert");
  await expect(win.getByTestId("tile")).toHaveCount(3);
  await expect.poll(() => win.locator(".tiles").evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);

  // The same button closes it, and it can be opened again.
  await a.page.getByTestId("people-float").click();
  await expect.poll(() => win.isClosed()).toBe(true);
  await expect(a.page.getByTestId("people-float")).toHaveAttribute("aria-pressed", "false");
  const again = await float(a);
  await expect(again.getByTestId("tile")).toHaveCount(3);

  // So does closing the window itself.
  await again.evaluate(() => window.close());
  await expect(a.page.getByTestId("people-float")).toHaveAttribute("aria-pressed", "false");

  for (const p of [a, b, c]) await p.context.close();
});

test("in a locked room a guest's window can't play or pause, and being removed closes it", async ({ browser }) => {
  const url = roomUrl();
  const host = await join(browser, url, "Deniz");
  await host.page.waitForFunction(() => window.room2.isOwner);
  const guest = await join(browser, url, "Ayşe");
  await host.page.waitForFunction(() => window.room2.present.length === 1);
  await host.page.evaluate(() => window.room2.loadVideo({ kind: "kick", channel: "somestreamer", url: "https://kick.com/somestreamer" }));

  const win = await float(guest);
  await expect(win.getByTestId("pw-play")).toBeEnabled();
  await host.page.getByTestId("lock-toggle").click();
  await expect(win.getByTestId("pw-play")).toBeDisabled();

  await host.page.evaluate(() => window.room2.roomControl("kick", window.room2.present[0].id));
  await expect(guest.page.getByTestId("kicked")).toBeVisible();
  await expect.poll(() => win.isClosed()).toBe(true);
  for (const p of [host, guest]) await p.context.close();
});

test("a browser without floating windows gets no button", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz", () => { delete window.documentPictureInPicture; });
  await expect(a.page.getByTestId("people-mixer")).toBeVisible();
  await expect(a.page.getByTestId("people-float")).toHaveCount(0);
  await a.context.close();
});
