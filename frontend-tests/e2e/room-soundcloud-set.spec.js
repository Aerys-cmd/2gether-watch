// @ts-check
// A SoundCloud set link fills the shared queue like a YouTube playlist does. The widget API is
// faked here so the test doesn't depend on SoundCloud answering.
const { test, expect } = require("@playwright/test");

const SET = "https://soundcloud.com/e2e-artist/sets/road-trip";
const roomUrl = () => `/room/e2e-scset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const track = n => `https://soundcloud.com/e2e-artist/song-${n}`;

// Enough of the Widget API for the room's player and the hidden set reader.
const fakeApi = `
  (() => {
    const set = ${JSON.stringify(SET)};
    const sound = n => ({ title: "Song " + n, permalink_url: "https://soundcloud.com/e2e-artist/song-" + n + "?utm=x",
      sharing: n === 3 ? "private" : "public", embeddable_by: "all", user: { username: "E2E" } });
    const Widget = frame => {
      const h = {}; const url = new URL(frame.src).searchParams.get("url");
      let reads = 0;
      if (url.includes("/sets/") && url !== set) setTimeout(() => h.error && h.error(), 30);
      setTimeout(() => h.ready && h.ready(), 40);
      return {
        bind(e, cb) { h[e] = cb; }, unbind(e) { delete h[e]; },
        play() { h.play && h.play(); }, pause() { h.pause && h.pause(); },
        seekTo() {}, setVolume() {}, getDuration(cb) { cb(200000); },
        // Like the real one: the later tracks get their details a moment after the first.
        getSounds(cb) { reads++; cb(url === set ? [1, 2, 3, 4, 5].map(n => n > 2 && reads < 3 ? { id: n } : sound(n)) : []); },
      };
    };
    Widget.Events = { READY: "ready", PLAY: "play", PAUSE: "pause", FINISH: "finish", PLAY_PROGRESS: "playProgress", ERROR: "error" };
    window.SC = { Widget };
  })();`;

async function join(browser, url, name) {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.route("https://w.soundcloud.com/player/api.js", r => r.fulfill({ contentType: "text/javascript", body: fakeApi }));
  await page.route("https://w.soundcloud.com/player/?**", r => r.fulfill({ contentType: "text/html", body: "<body>fake</body>" }));
  await page.route("https://soundcloud.com/oembed?**", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ title: "Now playing" }) }));
  await page.goto(url);
  return { context, page };
}

test("a SoundCloud set loads its first track and queues the rest for everyone", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await a.page.waitForFunction(() => window.room2.present.length === 1);

  await a.page.getByTestId("video-url").fill(`${SET}?si=share`);
  await a.page.getByTestId("video-url").press("Enter");

  for (const p of [a, b]) await p.page.waitForFunction(u => window.room2.sync.source?.url === u, track(1));
  await expect(a.page.getByTestId("room-notice")).toContainText("The first track is ready; 3 more are in the queue.");
  for (const p of [a, b]) {
    await expect(p.page.getByTestId("queue-item")).toHaveCount(3);
    // Song 3 is private: nobody else could play it.
    expect(await p.page.evaluate(() => window.room2.queue.map(q => [q.url, q.title, q.by]))).toEqual(
      [2, 4, 5].map(n => [track(n), `Song ${n} by E2E`, "Deniz"]));
  }
  // Only the player's own widget is left; the hidden reader is gone.
  await expect(a.page.locator("iframe[src*='w.soundcloud.com']")).toHaveCount(1);

  for (const p of [a, b]) await p.context.close();
});

test("with something on, a set goes to the end of the queue; an unreadable one says so", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz");
  await a.page.getByTestId("video-url").fill("https://soundcloud.com/someone/current");
  await a.page.getByTestId("video-url").press("Enter");
  await a.page.waitForFunction(() => window.room2.sync.source?.url.endsWith("/current"));

  const dialog = a.page.getByRole("dialog");
  await a.page.getByRole("button", { name: "Change video" }).click();
  await dialog.getByTestId("video-url").fill(SET);
  await dialog.getByTestId("queue-add").click();
  await expect(dialog).toHaveCount(0);
  await expect(a.page.getByTestId("room-notice")).toContainText("Added 4 tracks from the playlist to the queue.");
  await expect(a.page.getByTestId("queue-item")).toHaveCount(4);
  expect(await a.page.evaluate(() => window.room2.sync.source?.url)).toBe("https://soundcloud.com/someone/current");

  await a.page.getByRole("button", { name: "Change video" }).click();
  await dialog.getByTestId("video-url").fill("https://soundcloud.com/e2e-artist/sets/secret");
  await dialog.getByTestId("queue-add").click();
  await expect(a.page.getByRole("alert")).toContainText("Couldn’t read that SoundCloud playlist");
  await expect(a.page.getByTestId("queue-item")).toHaveCount(4);

  await a.context.close();
});
