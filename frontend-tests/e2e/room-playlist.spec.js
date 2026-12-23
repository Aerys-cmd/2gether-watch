// @ts-check
// A YouTube playlist link fills the shared queue: the first video plays when nothing is on,
// otherwise every video goes to the end of the queue. YouTube is faked here (a stand-in for
// the IFrame API and oEmbed) so the test doesn't depend on YouTube answering.
const { test, expect } = require("@playwright/test");

const LIST = "PLe2eTestPlaylist0001";
const PRIVATE = "PLe2ePrivatePlaylist01";
const ids = Array.from({ length: 4 }, (_, i) => `vid${i}`.padEnd(11, "x"));
const roomUrl = () => `/room/e2e-playlist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// Enough of the IFrame API for the room's player and the hidden playlist reader.
const fakeApi = lists => `
  (() => {
    const lists = ${JSON.stringify(lists)};
    const S = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
    class Player {
      constructor(el, o) {
        this.o = o; this.t = 0; this.s = -1;
        const f = document.createElement("iframe");
        f.dataset.fakeYt = o.videoId || "list:" + (o.playerVars || {}).list;
        f.style.cssText = "width:100%;height:100%;border:0;background:#123";
        el.replaceWith(f);
        const list = (o.playerVars || {}).list;
        setTimeout(() => list && !lists[list] ? o.events.onError({ data: 150 }) : o.events.onReady({ target: this }), 30);
      }
      getPlaylist() { const l = (this.o.playerVars || {}).list; return l ? lists[l] || null : null; }
      playVideo() { this.s = S.PLAYING; } pauseVideo() { this.s = S.PAUSED; }
      seekTo(x) { this.t = x; } getCurrentTime() { return this.t; } getDuration() { return 200; }
      getPlayerState() { return this.s; } setVolume() {} mute() {} unMute() {} destroy() {}
    }
    window.YT = { Player, PlayerState: S };
    window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
  })();`;

async function join(browser, url, name) {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.route("https://www.youtube.com/iframe_api", r => r.fulfill({ contentType: "text/javascript", body: fakeApi({ [LIST]: ids }) }));
  await page.route("https://www.youtube.com/oembed?**", r => {
    const v = /v%3D([\w-]{11})/.exec(r.request().url())?.[1];
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ title: `Song ${v}` }) });
  });
  await page.route("https://i.ytimg.com/**", r => r.fulfill({ status: 404, body: "" }));
  await page.goto(url);
  return { context, page };
}

const watch = id => `https://www.youtube.com/watch?v=${id}`;

test("a playlist link plays its first video and queues the rest for everyone", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1);

  await a.page.getByTestId("video-url").fill(`https://www.youtube.com/playlist?list=${LIST}&si=share`);
  await a.page.getByTestId("video-url").press("Enter");

  await a.page.waitForFunction(u => window.room2.sync.source?.url === u, watch(ids[0]));
  await b.page.waitForFunction(u => window.room2.sync.source?.url === u, watch(ids[0]));
  await expect(a.page.getByTestId("room-notice")).toContainText("The first video is ready; 3 more are in the queue.");
  for (const p of [a, b]) {
    await expect(p.page.getByTestId("queue-item")).toHaveCount(3);
    expect(await p.page.evaluate(() => window.room2.queue.map(q => [q.url, q.title, q.by]))).toEqual(
      ids.slice(1).map(id => [watch(id), `Song ${id}`, "Deniz"]));
  }
  // The hidden reader is gone once it has the list.
  await expect(a.page.locator("iframe[data-fake-yt^='list:']")).toHaveCount(0);

  for (const p of [a, b]) await p.context.close();
});

test("with a video on, a playlist goes to the end of the queue; a private one says so", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  await a.page.getByTestId("video-url").fill(watch("currentxxxx"));
  await a.page.getByTestId("video-url").press("Enter");
  await a.page.waitForFunction(() => window.room2.sync.source?.url.endsWith("currentxxxx"));

  await a.page.getByRole("button", { name: "Change video" }).click();
  await a.page.getByRole("dialog").getByTestId("video-url").fill(`youtube.com/playlist?list=${LIST}`);
  await a.page.getByRole("dialog").getByTestId("queue-add").click();
  await expect(a.page.getByRole("dialog")).toHaveCount(0);
  await expect(a.page.getByTestId("room-notice")).toContainText("Added 4 videos from the playlist to the queue.");
  await expect(a.page.getByTestId("queue-item")).toHaveCount(4);
  expect(await a.page.evaluate(() => window.room2.sync.source?.url)).toBe(watch("currentxxxx"));

  await a.page.getByRole("button", { name: "Change video" }).click();
  await a.page.getByRole("dialog").getByTestId("video-url").fill(`https://www.youtube.com/playlist?list=${PRIVATE}`);
  await a.page.getByRole("dialog").getByTestId("queue-add").click();
  await expect(a.page.getByRole("alert")).toContainText("Couldn’t read that playlist");
  await expect(a.page.getByTestId("queue-item")).toHaveCount(4);

  await a.context.close();
});

test("a playlist pasted on the homepage starts the new room with it", async ({ browser }) => {
  const a = await join(browser, "/", "Deniz");
  await a.page.evaluate(() => sessionStorage.clear());
  const room = roomUrl();
  // What "Start a room" does with a pasted link; only the room's creator honours it.
  await a.page.evaluate(r => sessionStorage.setItem("2gw_created", r.split("/").pop()), room);
  await a.page.goto(`${room}?v=${encodeURIComponent(`https://www.youtube.com/playlist?list=${LIST}`)}`);
  await a.page.waitForFunction(u => window.room2.sync.source?.url === u, watch(ids[0]));
  await expect(a.page.getByTestId("queue-item")).toHaveCount(3);
  await a.context.close();
});
