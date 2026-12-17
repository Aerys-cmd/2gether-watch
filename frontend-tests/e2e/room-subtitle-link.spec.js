/**
 * Subtitles from a pasted link: read straight from the host when CORS allows, otherwise through
 * our server (`/api/subtitles`, which only reaches public hosts). Everyone sees them, like a file.
 */
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const CLIP_URL = "https://fixtures.2gether.test/clip.webm";
const SUBS_URL = "https://subs.2gether.test/files/Film.2024.tr.srt?dl=1";
const clip = fs.readFileSync(path.join(__dirname, "..", "fixtures", "clip.webm"));
const SRT = "1\r\n00:00:00,000 --> 00:00:30,000\r\nLinkten gelen satır\r\n\r\n2\r\n00:00:30,000 --> 00:01:00,000\r\nİkinci satır\r\n";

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

const roomUrl = () => `/room/e2e-sublink-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name) {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.route(CLIP_URL, serveClip);
  await page.goto(url);
  return { context, page };
}

async function startClip(a, b) {
  await expect(a.page.getByTestId("status")).toHaveAttribute("data-status", b ? "ok" : "alone");
  await a.page.getByTestId("video-url").fill(CLIP_URL);
  await a.page.getByTestId("video-url").press("Enter");
  if (b) await b.page.waitForFunction(u => window.room2.sync.source?.url === u, CLIP_URL);
  await a.page.waitForFunction(() => window.room2.sync.status === "ready");
}

test("a subtitle link the host shares (CORS) shows for everyone", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  let direct = 0;
  await a.page.route("https://subs.2gether.test/**", route => {
    direct++;
    return route.fulfill({ status: 200, contentType: "application/x-subrip", headers: { "Access-Control-Allow-Origin": "*" }, body: SRT });
  });
  await startClip(a, b);

  await a.page.getByTestId("subs").click();
  await a.page.getByTestId("subs-link").fill(SUBS_URL);
  await a.page.getByTestId("subs-link-add").click();

  await expect(a.page.getByTestId("subtitles")).toHaveText("Linkten gelen satır");
  await expect(a.page.getByTestId("subs-menu")).toBeHidden();
  await expect(b.page.getByTestId("subtitles")).toHaveText("Linkten gelen satır");
  expect(await b.page.evaluate(() => window.room2.subtitles.name)).toBe("Film.2024.tr");
  expect(direct).toBe(1);

  // The menu now names the link's file, and a new link can replace it.
  await a.page.getByTestId("subs").click();
  await expect(a.page.getByTestId("subs-menu")).toContainText("Film.2024.tr");
  await expect(a.page.getByTestId("subs-link")).toBeVisible();

  await a.context.close();
  await b.context.close();
});

test("a link without CORS goes through the server, and its refusals are explained", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz");
  await a.page.route("https://nocors.2gether.test/**", route => route.abort()); // what a CORS refusal looks like to fetch()
  const viaServer = [];
  a.page.on("request", r => { if (r.url().includes("/api/subtitles")) viaServer.push(r.url()); });
  await startClip(a);
  await a.page.getByTestId("subs").click();

  // Not a link at all: nothing is fetched.
  await a.page.getByTestId("subs-link").fill("film.srt");
  await a.page.getByTestId("subs-link-add").click();
  await expect(a.page.getByRole("alert")).toContainText("doesn't look like a link");
  expect(viaServer).toHaveLength(0);

  // The real server refuses to fetch from inside a private network (the browser's own read is refused first).
  await a.page.route("http://10.255.255.1/**", route => route.abort());
  await a.page.getByTestId("subs-link").fill("http://10.255.255.1/film.srt");
  await a.page.getByTestId("subs-link-add").click();
  await expect(a.page.getByRole("alert")).toContainText("Couldn't download subtitles from that link");
  expect(viaServer.at(-1)).toContain("/api/subtitles?url=http%3A%2F%2F10.255.255.1");
  expect(await a.page.evaluate(() => fetch("/api/subtitles?url=http%3A%2F%2F127.0.0.1%2F").then(r => r.status))).toBe(400);

  // The browser can't read this host (no CORS), so the server gets it. The test can't reach a real
  // public host, so the server's answer is stubbed here; its fetch is covered by xUnit.
  await a.page.route("**/api/subtitles?*", route => route.fulfill({ status: 200, contentType: "application/octet-stream", body: SRT }));
  await a.page.getByTestId("subs-link").fill("https://nocors.2gether.test/film.srt");
  await a.page.getByTestId("subs-link-add").click();
  await expect(a.page.getByTestId("subtitles")).toHaveText("Linkten gelen satır");
  expect(viaServer.at(-1)).toContain("/api/subtitles?url=https%3A%2F%2Fnocors.2gether.test%2Ffilm.srt");

  await a.context.close();
});
