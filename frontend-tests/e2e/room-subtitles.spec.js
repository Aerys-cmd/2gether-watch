/**
 * Subtitles: one person loads a subtitle file, everyone sees it over the video in sync
 * (cues go over the relay, nothing is uploaded), a late joiner gets it too, and each person
 * can hide it or change its size for themselves.
 */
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

const roomUrl = () => `/room/e2e-subs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name) {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.route(CLIP_URL, serveClip);
  await page.goto(url);
  return { context, page };
}

// A film-sized file (so it travels in several parts), in old Turkish Windows-1254 encoding.
function subtitleFile() {
  const blocks = [
    "1\r\n00:00:00,000 --> 00:00:30,000\r\n<i>Merhaba dünya</i>\r\n",
    "2\r\n00:00:30,000 --> 00:01:00,000\r\nİkinci satır\r\nşimdi\r\n",
  ];
  for (let i = 0; i < 2000; i++) {
    const s = 100 + i * 3;
    const ts = x => `0${Math.floor(x / 3600)}:${String(Math.floor(x / 60) % 60).padStart(2, "0")}:${String(x % 60).padStart(2, "0")},000`;
    blocks.push(`${i + 3}\r\n${ts(s)} --> ${ts(s + 2)}\r\nDolgu satırı ${i}, biraz uzunca bir cümle olsun.\r\n`);
  }
  const text = blocks.join("\r\n");
  // Windows-1254 for the Turkish letters used here.
  const map = { "ü": 0xfc, "İ": 0xdd, "ı": 0xfd, "ş": 0xfe, "ğ": 0xf0, "ç": 0xe7, "ö": 0xf6 };
  const bytes = Buffer.from([...text].map(ch => map[ch] ?? ch.charCodeAt(0)));
  return { name: "Film.tr.srt", mimeType: "application/x-subrip", buffer: bytes };
}

test("subtitles loaded by one person show for everyone, late joiners included", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await expect(a.page.getByTestId("status")).toHaveAttribute("data-status", "ok");

  await a.page.getByTestId("video-url").fill(CLIP_URL);
  await a.page.getByTestId("video-url").press("Enter");
  await b.page.waitForFunction(u => window.room2.sync.source?.url === u, CLIP_URL);
  await a.page.waitForFunction(() => window.room2.sync.status === "ready");

  // Deniz opens the subtitle menu and picks a file.
  await a.page.getByTestId("subs").click();
  await expect(a.page.getByTestId("subs-menu")).toBeVisible();
  await a.page.getByTestId("subs-file").setInputFiles(subtitleFile());
  await expect(a.page.getByTestId("subtitles")).toHaveText("Merhaba dünya");

  // Ayşe gets it over the relay, with a line in chat.
  await expect(b.page.getByTestId("subtitles")).toHaveText("Merhaba dünya");
  await expect(b.page.getByTestId("chat-list")).toContainText("Deniz added subtitles");
  expect(await b.page.evaluate(() => window.room2.subtitles.cues.length)).toBe(2002);

  // A jump moves everyone's line.
  await a.page.evaluate(() => window.room2.seek(40));
  await expect(b.page.getByTestId("subtitles")).toContainText("İkinci satır");
  await expect(b.page.getByTestId("subtitles").locator(".line")).toHaveCount(2);

  // Mert joins late and gets them from someone already there, without a chat line.
  const c = await join(browser, url, "Mert");
  await c.page.waitForFunction(() => window.room2.subtitles?.cues.length === 2002);
  await expect(c.page.getByTestId("chat-list")).not.toContainText("added subtitles");

  // Hiding and size are Ayşe's own choice, and stick across a reload.
  await b.page.getByTestId("subs").click();
  await expect(b.page.getByTestId("subs-menu")).toContainText("Film.tr");
  await b.page.getByTestId("subs-size-l").click();
  await expect(b.page.getByTestId("subtitles")).toHaveClass(/size-l/);
  await b.page.getByTestId("subs-on").uncheck();
  await expect(b.page.getByTestId("subtitles")).toHaveCount(0);
  await expect(a.page.getByTestId("subtitles")).toBeVisible();
  expect(await b.page.evaluate(() => JSON.parse(localStorage.getItem("2gw_subs")))).toEqual({ on: false, size: "l" });

  // Deniz removes them for everyone.
  await a.page.getByTestId("subs").click();
  await a.page.getByTestId("subs-remove").click();
  await expect(a.page.getByTestId("subtitles")).toHaveCount(0);
  await c.page.waitForFunction(() => window.room2.subtitles === null);
  await expect(c.page.getByTestId("subtitles")).toHaveCount(0);

  await a.context.close();
  await b.context.close();
  await c.context.close();
});

test("a timing fix moves the lines for everyone, newcomers included", async ({ browser }) => {
  test.setTimeout(60_000);
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await expect(a.page.getByTestId("status")).toHaveAttribute("data-status", "ok");
  await a.page.getByTestId("video-url").fill(CLIP_URL);
  await a.page.getByTestId("video-url").press("Enter");
  await b.page.waitForFunction(u => window.room2.sync.source?.url === u, CLIP_URL);
  await a.page.waitForFunction(() => window.room2.sync.status === "ready");
  await a.page.getByTestId("subs").click();
  await a.page.getByTestId("subs-file").setInputFiles(subtitleFile());
  await expect(b.page.getByTestId("subtitles")).toHaveText("Merhaba dünya");

  // Paused just after the second line starts.
  await a.page.evaluate(() => window.room2.seek(30.8));
  await expect(b.page.getByTestId("subtitles")).toContainText("İkinci satır");
  await a.page.getByTestId("subs").click();
  await expect(a.page.getByTestId("subs-offset")).toHaveText("0.0 s");
  await expect(a.page.getByTestId("subs-offset")).toBeDisabled();

  // The file runs early: Deniz shows the lines 1.5 s later, so the first one is still up at 30.8 s.
  for (let i = 0; i < 3; i++) await a.page.getByTestId("subs-later").click();
  await expect(a.page.getByTestId("subs-offset")).toHaveText("+1.5 s");
  await expect(a.page.getByTestId("subtitles")).toHaveText("Merhaba dünya");
  await expect(b.page.getByTestId("subtitles")).toHaveText("Merhaba dünya");
  await b.page.waitForFunction(() => window.room2.subtitles?.offset === 1.5);

  // Ayşe sees the value too, and can fix it back (she has control in an open room).
  await b.page.getByTestId("subs").click();
  await expect(b.page.getByTestId("subs-offset")).toHaveText("+1.5 s");
  await b.page.getByTestId("subs-earlier").click();
  await expect(a.page.getByTestId("subs-offset")).toHaveText("+1.0 s");

  // A late joiner gets the fixed timing with the file.
  const c = await join(browser, url, "Mert");
  await c.page.waitForFunction(() => window.room2.subtitles?.cues.length === 2002 && window.room2.subtitles.offset === 1);
  await expect(c.page.getByTestId("subtitles")).toHaveText("Merhaba dünya");

  // Once the host locks the player, the others can see the timing but not change it.
  await a.page.getByTestId("lock-toggle").click();
  await b.page.waitForFunction(() => !window.room2.canControl);
  await expect(b.page.getByTestId("subs-later")).toBeDisabled();
  await expect(b.page.getByTestId("subs-offset")).toHaveText("+1.0 s");

  // Pressing the value puts it back to the file's own timing (the lock click closed Deniz's menu).
  await a.page.getByTestId("subs").click();
  await a.page.getByTestId("subs-offset").click();
  await expect(a.page.getByTestId("subs-offset")).toHaveText("0.0 s");
  await expect(c.page.getByTestId("subtitles")).toContainText("İkinci satır");

  await a.context.close();
  await b.context.close();
  await c.context.close();
});

test("subtitles are still there when people come back to an emptied room", async ({ browser }) => {
  test.setTimeout(60_000);
  const url = roomUrl();
  const a = await join(browser, url, "Deniz");
  const b = await join(browser, url, "Ayşe");
  await expect(a.page.getByTestId("status")).toHaveAttribute("data-status", "ok");
  await a.page.getByTestId("video-url").fill(CLIP_URL);
  await a.page.getByTestId("video-url").press("Enter");
  await a.page.waitForFunction(() => window.room2.sync.status === "ready");
  await a.page.getByTestId("subs").click();
  await a.page.getByTestId("subs-file").setInputFiles(subtitleFile());
  await expect(b.page.getByTestId("subtitles")).toHaveText("Merhaba dünya");
  await a.page.getByTestId("subs").click();
  await a.page.getByTestId("subs-later").click();
  await a.page.getByTestId("subs-later").click();
  await b.page.waitForFunction(() => window.room2.subtitles?.offset === 1);
  await a.page.evaluate(() => window.room2.seek(5));
  await expect(b.page.getByTestId("subtitles")).toHaveText("Merhaba dünya");

  // Everyone leaves.
  await a.context.close();
  await b.context.close();
  await new Promise(r => setTimeout(r, 500));

  // Later someone opens the link again: the film comes back paused, with its subtitles and timing fix.
  const c = await join(browser, url, "Mert");
  await c.page.waitForFunction(u => window.room2.sync.source?.url === u, CLIP_URL);
  await c.page.waitForFunction(() => window.room2.subtitles?.cues.length === 2002 && window.room2.subtitles.offset === 1);
  await expect(c.page.getByTestId("subtitles")).toHaveText("Merhaba dünya");
  // Catching up is quiet: no "added subtitles" line in chat.
  await expect(c.page.getByTestId("chat-list")).not.toContainText("added subtitles");

  // Removing them is remembered too.
  await c.page.getByTestId("subs").click();
  await c.page.getByTestId("subs-remove").click();
  await c.page.waitForFunction(() => window.room2.subtitles === null);
  await c.context.close();
  await new Promise(r => setTimeout(r, 500));
  const d = await join(browser, url, "Ece");
  await d.page.waitForFunction(u => window.room2.sync.source?.url === u, CLIP_URL);
  await d.page.waitForTimeout(500);
  expect(await d.page.evaluate(() => window.room2.subtitles)).toBeNull();
  await d.context.close();
});

test("a file that isn't subtitles says so", async ({ browser }) => {
  const a = await join(browser, roomUrl(), "Deniz");
  await a.page.getByTestId("video-url").fill(CLIP_URL);
  await a.page.getByTestId("video-url").press("Enter");
  await a.page.waitForFunction(() => window.room2.sync.status === "ready");
  await a.page.getByTestId("subs").click();
  await a.page.getByTestId("subs-file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello there") });
  await expect(a.page.getByText("Couldn't read subtitles from that file")).toBeVisible();
  await expect(a.page.getByTestId("subtitles")).toHaveCount(0);
  await a.context.close();
});
