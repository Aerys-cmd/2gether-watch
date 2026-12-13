/**
 * Playing a file from one's own device for the room: it streams over WebRTC (the screen-share
 * lanes) and is never uploaded. State is read through window.room2.
 */
const { test, expect } = require("@playwright/test");
const path = require("path");

const FILM = path.join(__dirname, "..", "fixtures", "film-with-sound.webm");
const roomUrl = () => `/room/e2e-file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name, init) {
  const context = await browser.newContext({ reducedMotion: "reduce", reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  if (init) await page.addInitScript(init);
  await page.goto(url);
  return { context, page };
}

const connected = page => page.waitForFunction(() => {
  const peers = window.room2.peers;
  return peers.length === 1 && peers[0].link === "connected" && peers[0].clientId;
}, null, { timeout: 20_000 });

/** The <video> on the stage is showing frames that change over time. */
const framesMoving = page => page.waitForFunction(() => {
  const v = document.querySelector('[data-testid="stage"] video');
  if (!v || v.readyState < 2 || v.videoWidth === 0) return false;
  window.__frames ??= [];
  window.__frames.push(v.getVideoPlaybackQuality?.().totalVideoFrames ?? 0);
  const f = window.__frames;
  return f.length > 3 && f[f.length - 1] > f[f.length - 4];
}, null, { timeout: 15_000, polling: 300 });

test.describe("play a file from your device", () => {
  test("streams to the other side with sound, and pause/seek from either side reach the sharer", async ({ browser }) => {
    test.setTimeout(60_000); // the "left" message waits out the 20 s reconnect grace
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    await connected(a.page);
    await connected(b.page);

    await a.page.getByTestId("file-input").setInputFiles(FILM);
    await a.page.waitForFunction(() => window.room2.sync.source?.kind === "file" && window.room2.sync.status === "ready");
    await b.page.waitForFunction(() => window.room2.sync.source?.kind === "file");
    expect(await b.page.evaluate(() => window.room2.sync.source.name)).toBe("film-with-sound.webm");
    // Nothing goes through the server: the file is only a blob in the sharer's page.
    expect(await a.page.evaluate(() => document.querySelector('[data-testid="stage"] video').src)).toMatch(/^blob:/);
    await expect(a.page.getByTestId("file-chip")).toContainText("Keep this tab open");

    await expect(b.page.getByTestId("stage")).toContainText("Deniz is playing film-with-sound.webm");

    await a.page.getByTestId("play-toggle").click();
    await b.page.waitForFunction(() => window.room2.sync.status === "ready" && window.room2.sync.playing, null, { timeout: 15_000 });
    await framesMoving(b.page);
    // The sound comes with it, in the player (not a second <audio> for the peer).
    const tracks = await b.page.evaluate(() => document.querySelector('[data-testid="stage"] video').srcObject.getTracks().map(t => t.kind).sort());
    expect(tracks).toEqual(["audio", "video"]);
    const doubled = await b.page.evaluate(() => {
      const film = document.querySelector('[data-testid="stage"] video').srcObject.getAudioTracks()[0].id;
      return [...document.querySelectorAll("audio")].some(el => !el.muted && el.srcObject?.getTracks().some(t => t.id === film));
    });
    expect(doubled).toBe(false);

    // The viewer pauses: the sharer's film stops.
    await b.page.evaluate(() => window.room2.pause());
    await a.page.waitForFunction(() => document.querySelector('[data-testid="stage"] video').paused);
    // The viewer seeks: the sharer jumps there.
    await b.page.evaluate(() => window.room2.seek(8));
    await a.page.waitForFunction(() => Math.abs(document.querySelector('[data-testid="stage"] video').currentTime - 8) < 0.5);
    expect(await b.page.evaluate(() => window.room2.engine.player.currentTime())).toBeCloseTo(8, 0);
    await b.page.evaluate(() => window.room2.play());
    await a.page.waitForFunction(() => !document.querySelector('[data-testid="stage"] video').paused);

    // The sharer leaves: the viewer is told why the film stopped.
    await a.context.close();
    await expect(b.page.getByTestId("stage")).toContainText("left the room", { timeout: 30_000 });
    await b.context.close();
  });

  test("a screen share takes over the lanes and the file comes back after it", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    await connected(a.page);
    await a.page.getByTestId("file-input").setInputFiles(FILM);
    await b.page.waitForFunction(() => window.room2.sync.status === "ready" && window.room2.sync.source?.kind === "file", null, { timeout: 15_000 });
    const fileTrack = await a.page.evaluate(() => window.room2.local.tracks.screen?.id);
    expect(fileTrack).toBeTruthy();
    await a.page.evaluate(() => window.room2.toggleScreen());
    await b.page.waitForFunction(() => window.room2.peers[0]?.screen);
    await a.page.evaluate(() => window.room2.toggleScreen());
    await a.page.waitForFunction(id => window.room2.local.tracks.screen?.id === id, fileTrack);
    await b.page.waitForFunction(() => !window.room2.peers[0]?.screen && window.room2.sync.status === "ready");
    await a.context.close();
    await b.context.close();
  });

  test("browsers that can't stream a file (iOS Safari) don't offer it", async ({ browser }) => {
    const a = await join(browser, roomUrl(), "Deniz", () => { delete HTMLMediaElement.prototype.captureStream; });
    await expect(a.page.getByTestId("video-url").first()).toBeVisible();
    await expect(a.page.getByTestId("pick-file")).toHaveCount(0);
    await a.context.close();
  });

  test("a file the browser can't decode is refused before anyone sees it", async ({ browser }) => {
    const a = await join(browser, roomUrl(), "Deniz");
    await a.page.getByTestId("file-input").setInputFiles({ name: "broken.mp4", mimeType: "video/mp4", buffer: Buffer.from("not a video") });
    await expect(a.page.getByText("can't play that file")).toBeVisible();
    expect(await a.page.evaluate(() => window.room2.sync.source)).toBeNull();
    await a.context.close();
  });
});
