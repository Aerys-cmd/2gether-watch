// @ts-check
// Ready suggestions while the room has watched nothing: one tap starts one for everyone, then the
// suggestions are gone. YouTube is faked, so the test doesn't depend on YouTube answering.
const { test, expect } = require("@playwright/test");

const roomUrl = () => `/room/e2e-picks-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const fakeApi = `
  (() => {
    const S = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
    class Player {
      constructor(el, o) {
        this.t = 0; this.s = -1;
        const f = document.createElement("iframe");
        f.dataset.fakeYt = o.videoId;
        el.replaceWith(f);
        setTimeout(() => o.events.onReady({ target: this }), 30);
      }
      playVideo() { this.s = S.PLAYING; } pauseVideo() { this.s = S.PAUSED; }
      seekTo(x) { this.t = x; } getCurrentTime() { return this.t; } getDuration() { return 200; }
      getPlayerState() { return this.s; } setVolume() {} mute() {} unMute() {} destroy() {}
    }
    window.YT = { Player, PlayerState: S };
    window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
  })();`;

async function join(browser, url, name, options = {}) {
  const context = await browser.newContext({ reducedMotion: "reduce", ...options });
  const page = await context.newPage();
  const google = [];
  page.on("request", r => { if (/youtube|ytimg|googlevideo/.test(new URL(r.url()).hostname)) google.push(r.url()); });
  await page.addInitScript(n => {
    localStorage.setItem("2gw_username", n);
    window.events = [];
    window.gtag = (...a) => window.events.push(a);
  }, name);
  await page.route("https://www.youtube.com/iframe_api", r => r.fulfill({ contentType: "text/javascript", body: fakeApi }));
  await page.route("https://www.youtube.com/oembed?**", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ title: "A film" }) }));
  await page.route("https://i.ytimg.com/**", r => r.fulfill({ status: 404, body: "" }));
  await page.goto(url);
  await page.waitForFunction(() => window.room2?.selfId);
  return { context, page, google };
}

test("one tap on a suggestion plays it for everyone, and the suggestions go away", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  await expect(a.page.getByTestId("pick")).toHaveCount(6);
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1);
  await expect(b.page.getByTestId("pick")).toHaveCount(6);
  // Showing them asks nothing of YouTube.
  expect([...a.google, ...b.google]).toEqual([]);

  await b.page.getByTestId("pick").first().click();
  for (const p of [a, b]) {
    await p.page.waitForFunction(() => window.room2.sync.source?.id === "aqz-KE-bpKQ" && window.room2.sync.playing);
    await expect(p.page.getByTestId("picks")).toHaveCount(0);
  }
  const loaded = await b.page.evaluate(() => window.events.filter(e => e[1] === "video_loaded").map(e => e[2]));
  expect(loaded).toHaveLength(1);
  expect(loaded[0]).toMatchObject({ kind: "youtube", via: "pick" });
  expect(JSON.stringify(loaded)).not.toContain("aqz-KE-bpKQ");
  await a.context.close();
  await b.context.close();
});

test("a locked room offers them only to people with control", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1);
  await a.page.getByTestId("lock-toggle").click();
  await expect(b.page.getByTestId("picks")).toHaveCount(0);
  await expect(a.page.getByTestId("picks")).toHaveCount(1);
  await a.context.close();
  await b.context.close();
});

test("on a phone they are there alone, with a friend, and in the video sheet", async ({ browser }) => {
  const url = roomUrl();
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const a = await join(browser, url, "Deniz", phone);
  await expect(a.page.getByTestId("pick").first()).toBeVisible();
  const b = await join(browser, url, "Ayşe", phone);
  await a.page.waitForFunction(() => window.room2.present.length === 1);
  await expect(a.page.getByTestId("picks")).toHaveCount(1);
  await expect(a.page.getByTestId("pick").first()).toBeInViewport();
  // The row scrolls inside itself; the page doesn't grow sideways and the chat box stays reachable.
  expect(await a.page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await expect(a.page.getByTestId("chat-input")).toBeInViewport();

  await a.page.getByRole("button", { name: "Video", exact: true }).click();
  await a.page.locator("dialog[open]").getByTestId("pick").nth(2).click();
  await expect(a.page.locator("dialog[open]")).toHaveCount(0);
  await b.page.waitForFunction(() => window.room2.sync.source?.id === "LXb3EKWsInQ" && window.room2.sync.playing);
  await a.context.close();
  await b.context.close();
});
