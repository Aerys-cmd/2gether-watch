// @ts-check
// A Kick channel link plays the channel live for everyone. Kick's embed has no script API, so
// play/pause reload its player with autoplay on/off. Kick is faked here (a stand-in page per
// address) so the test doesn't depend on Kick answering or on a channel being live.
const { test, expect } = require("@playwright/test");

const roomUrl = () => `/room/e2e-kick-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name) {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.route("https://player.kick.com/**", r => r.fulfill({
    contentType: "text/html",
    body: `<!doctype html><body style="margin:0;background:#0b0e0f;color:#53fc18;font:700 28px sans-serif;display:grid;place-items:center;height:100vh">KICK ${new URL(r.request().url()).search}</body>`,
  }));
  await page.goto(url);
  return { context, page };
}

const frame = p => p.page.locator("iframe[src^='https://player.kick.com/']");

test("a Kick channel plays live for everyone; play and pause reach every player", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1);

  await a.page.getByTestId("video-url").fill("https://kick.com/SomeStreamer?ref=share");
  await a.page.getByTestId("video-url").press("Enter");

  for (const p of [a, b]) {
    await p.page.waitForFunction(() => window.room2.sync.source?.url === "https://kick.com/somestreamer");
    await expect(frame(p)).toHaveCount(1);
    await expect(frame(p)).toHaveAttribute("src", /^https:\/\/player\.kick\.com\/somestreamer\?autoplay=false/);
    await expect(p.page.getByTestId("stage")).toContainText("LIVE");
  }

  await a.page.getByTestId("play-toggle").click();
  for (const p of [a, b]) {
    await expect(frame(p)).toHaveAttribute("src", /\?autoplay=true/);
    await p.page.waitForFunction(() => window.room2.engine.player?.isPlaying() === true);
  }

  await b.page.getByTestId("play-toggle").click();
  for (const p of [a, b]) await expect(frame(p)).toHaveAttribute("src", /\?autoplay=false/);

  for (const p of [a, b]) await p.context.close();
});

test("a Kick recording explains that only live channels play", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz");
  await a.page.getByTestId("video-url").fill("https://kick.com/somestreamer/videos/0b6f1d2a-1c2d-4e5f-8a9b-0c1d2e3f4a5b");
  await a.page.getByTestId("video-url").press("Enter");
  await expect(a.page.getByText("Kick can only be watched live here.")).toBeVisible();
  expect(await a.page.evaluate(() => window.room2.sync.source)).toBeNull();
  await a.context.close();
});
