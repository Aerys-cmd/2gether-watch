/**
 * The room's adjustable layout: resizable side panel, collapsible people list,
 * hidden chat with unread count, cinema mode with floating chat/cameras, and full screen.
 */
const { test, expect, devices } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const CLIP_URL = "https://fixtures.2gether.test/clip.webm";
const clip = fs.readFileSync(path.join(__dirname, "..", "fixtures", "clip.webm"));

const roomUrl = () => `/room/e2e-layout-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name, options = {}) {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 }, permissions: ["camera", "microphone"], ...options });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.route(CLIP_URL, r => r.fulfill({ status: 200, contentType: "video/webm", headers: { "Accept-Ranges": "bytes" }, body: clip }));
  await page.goto(url);
  await page.waitForFunction(() => !!window.room2?.selfId);
  return { context, page };
}

const sideWidth = page => page.locator("aside.side").evaluate(el => el.getBoundingClientRect().width);

test.describe("room layout", () => {
  test("a long queue on a short screen doesn't cut off the cameras, and every side section folds", async ({ browser }) => {
    const url = roomUrl();
    const small = { viewport: { width: 1366, height: 640 } };
    const a = await join(browser, url, "Recep", small);
    const b = await join(browser, url, "Ayşe", small);
    const c = await join(browser, url, "Mert", small);
    await a.page.waitForFunction(() => window.room2.present.length === 2);
    await a.page.route(/fixtures\.2gether\.test\/q\d\.webm/, r => r.fulfill({ status: 200, contentType: "video/webm", body: clip }));
    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    for (let i = 1; i <= 6; i++) {
      await a.page.getByRole("button", { name: "Change video" }).click();
      await a.page.getByRole("dialog").getByTestId("video-url").fill(`https://fixtures.2gether.test/q${i}.webm`);
      await a.page.getByRole("dialog").getByTestId("video-url").press("Enter");
      await a.page.keyboard.press("Escape");
    }
    await expect(a.page.getByTestId("queue-item")).toHaveCount(6);

    // Every tile in "In the room" is fully inside its section: nothing hidden behind the queue.
    const clipped = await a.page.evaluate(() => {
      const sect = document.querySelector('[data-testid="people"]').getBoundingClientRect();
      return [...document.querySelectorAll('[data-testid="people"] [data-testid="tile"]')]
        .map(t => t.getBoundingClientRect()).filter(r => r.bottom > sect.bottom + 1 || r.top < sect.top - 1).length;
    });
    expect(clipped).toBe(0);
    const people = a.page.locator('[data-testid="people"] .grid');
    expect(await people.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    // The chat still has room to read and type.
    const chat = await a.page.locator(".chatbox").boundingBox();
    expect(chat.height).toBeGreaterThanOrEqual(199);

    // Up next folds to one line that names the next video, and stays folded after a reload.
    await a.page.getByTestId("queue-toggle").click();
    await expect(a.page.getByTestId("queue-item")).toHaveCount(0);
    await expect(a.page.getByTestId("upnext")).toContainText("q1.webm");
    await a.page.reload();
    await a.page.waitForFunction(() => window.room2.queue.length === 6);
    await expect(a.page.getByTestId("queue-toggle")).toHaveAttribute("aria-expanded", "false");
    await a.page.getByTestId("queue-toggle").click();
    await expect(a.page.getByTestId("queue-item")).toHaveCount(6);

    // Invite moved into the section header, so it doesn't take a whole row of tiles.
    await a.page.getByTestId("people-invite").click();
    await expect(a.page.getByRole("dialog")).toContainText("Invite people");

    for (const p of [a, b, c]) await p.context.close();
  });

  test("the side panel resizes by drag and keyboard, and remembers its width", async ({ browser }) => {
    const a = await join(browser, roomUrl(), "Deniz");
    const before = await sideWidth(a.page);
    const sp = await a.page.getByTestId("splitter").boundingBox();
    await a.page.mouse.move(sp.x + sp.width / 2, sp.y + 200);
    await a.page.mouse.down();
    await a.page.mouse.move(sp.x - 150, sp.y + 200, { steps: 6 });
    await a.page.mouse.up();
    const dragged = await sideWidth(a.page);
    expect(dragged).toBeGreaterThan(before + 120);

    await a.page.getByTestId("splitter").focus();
    await a.page.keyboard.press("ArrowRight");
    expect(await sideWidth(a.page)).toBeCloseTo(dragged - 16, 0);

    // Never wider than the limit, never so wide that the video gets squeezed.
    await a.page.keyboard.press("Home");
    expect(await sideWidth(a.page)).toBeLessThanOrEqual(560);

    await a.page.reload();
    await a.page.waitForFunction(() => !!window.room2?.selfId);
    expect(await sideWidth(a.page)).toBeLessThanOrEqual(560);
    expect(await sideWidth(a.page)).toBeGreaterThan(before + 120);

    await a.page.getByTestId("splitter").dblclick();
    expect(await sideWidth(a.page)).toBeCloseTo(320, 0);
    await a.context.close();
  });

  test("the people list collapses, and a hidden chat counts new messages", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    await a.page.waitForFunction(() => window.room2.present.length === 1);

    await a.page.getByTestId("people-toggle").click();
    await expect(a.page.locator("aside [data-testid=tile]")).toHaveCount(0);
    await expect(a.page.getByTestId("people-toggle")).toHaveAttribute("aria-expanded", "false");
    await a.page.getByTestId("people-toggle").click();
    await expect(a.page.locator("aside [data-testid=tile]")).toHaveCount(2);

    await a.page.keyboard.press("c");
    await expect(a.page.locator("aside.side")).toHaveCount(0);
    await b.page.evaluate(() => window.room2.sendChat("hazır mısın?"));
    await expect(a.page.getByTestId("unread")).toHaveText(/1 new message/);
    await a.page.getByTestId("unread").click();
    await expect(a.page.locator("aside.side")).toContainText("hazır mısın?");
    await expect(a.page.getByTestId("unread")).toHaveCount(0);

    await a.context.close();
    await b.context.close();
  });

  test("cinema mode floats chat and cameras over the video, and they stay movable", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    await a.page.waitForFunction(() => window.room2.present.length === 1);

    await a.page.keyboard.press("t");
    await expect(a.page.getByTestId("room")).toHaveClass(/cinema/);
    await expect(a.page.locator("header.top")).toBeHidden();
    await expect(a.page.locator("aside.side")).toHaveCount(0);
    const stage = await a.page.getByTestId("stage").boundingBox();
    expect(stage.width).toBeGreaterThan(1400);
    expect(stage.height).toBeGreaterThan(850);

    await expect(a.page.getByTestId("float-cams")).toBeVisible();
    await b.page.evaluate(() => window.room2.sendChat("başlıyor"));
    await expect(a.page.getByTestId("open-float-chat")).toContainText("1");
    await a.page.getByTestId("open-float-chat").click();
    await expect(a.page.getByTestId("float-chat")).toContainText("başlıyor");

    // Drag the chat to the far top-left: it stops at the edge instead of leaving the screen.
    const h = await a.page.getByTestId("float-chat-handle").boundingBox();
    await a.page.mouse.move(h.x + 40, h.y + 10);
    await a.page.mouse.down();
    await a.page.mouse.move(-500, -500, { steps: 6 });
    await a.page.mouse.up();
    const moved = await a.page.getByTestId("float-chat").boundingBox();
    expect(moved.x).toBeCloseTo(stage.x, 0);
    expect(moved.y).toBeCloseTo(stage.y, 0);

    // Resize from the corner.
    const r = await a.page.getByTestId("float-chat-resize").boundingBox();
    await a.page.mouse.move(r.x + 9, r.y + 9);
    await a.page.mouse.down();
    await a.page.mouse.move(r.x + 109, r.y + 59, { steps: 4 });
    await a.page.mouse.up();
    const resized = await a.page.getByTestId("float-chat").boundingBox();
    expect(resized.width).toBeCloseTo(moved.width + 100, 0);
    expect(resized.height).toBeCloseTo(moved.height + 50, 0);

    // Chat typed in the floating panel goes to the room.
    await a.page.getByTestId("float-chat").locator("input, textarea").first().fill("tamam");
    await a.page.getByTestId("float-chat").locator("input, textarea").first().press("Enter");
    await expect(b.page.locator("aside.side")).toContainText("tamam");

    await a.page.getByTestId("float-chat").locator("input, textarea").first().blur();
    await a.page.keyboard.press("Escape");
    await expect(a.page.getByTestId("room")).not.toHaveClass(/cinema/);
    await expect(a.page.locator("header.top")).toBeVisible();

    await a.context.close();
    await b.context.close();
  });

  test("full screen takes the whole room into cinema mode, and leaving it restores the layout", async ({ browser }) => {
    const a = await join(browser, roomUrl(), "Deniz");
    await a.page.locator("[data-testid=video-url]").first().fill(CLIP_URL);
    await a.page.locator("[data-testid=video-url]").first().press("Enter");
    await a.page.getByTestId("fullscreen").click();
    await a.page.waitForFunction(() => document.fullscreenElement?.dataset.testid === "room");
    await expect(a.page.getByTestId("room")).toHaveClass(/cinema/);
    await a.page.evaluate(() => document.exitFullscreen());
    await a.page.waitForFunction(() => !document.fullscreenElement);
    await expect(a.page.getByTestId("room")).not.toHaveClass(/cinema/);
    await a.context.close();
  });

  test("phones keep their own layout: no splitter, no cinema button", async ({ browser }) => {
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
    const a = await join(browser, roomUrl(), "Deniz", { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
    await expect(a.page.getByTestId("splitter")).toHaveCount(0);
    await expect(a.page.getByTestId("cinema")).toHaveCount(0);
    await a.context.close();
  });

  test("on an iPhone (no page full screen) the full screen button fills the screen with the video, chat one tap away", async ({ browser }) => {
    const url = roomUrl();
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 13"];
    const context = await browser.newContext({ reducedMotion: "reduce", viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, permissions: ["camera", "microphone"] });
    const page = await context.newPage();
    // iPhone Safari: no Element.requestFullscreen, document.fullscreenEnabled is false.
    await page.addInitScript(() => {
      localStorage.setItem("2gw_username", "Recep");
      delete Element.prototype.requestFullscreen;
      Object.defineProperty(Document.prototype, "fullscreenEnabled", { get: () => false });
    });
    await page.route(CLIP_URL, r => r.fulfill({ status: 200, contentType: "video/webm", headers: { "Accept-Ranges": "bytes" }, body: clip }));
    await page.goto(url);
    await page.waitForFunction(() => !!window.room2?.selfId);
    const b = await join(browser, url, "Ayşe");
    await page.waitForFunction(() => window.room2.present.length === 1);
    await b.page.getByTestId("video-url").fill(CLIP_URL);
    await b.page.getByTestId("video-url").press("Enter");
    await page.waitForFunction(() => window.room2.sync.status === "ready");

    await page.getByTestId("fullscreen").click();
    await expect(page.getByTestId("room")).toHaveClass(/pfull/);
    const stage = await page.getByTestId("stage").boundingBox();
    expect(stage).toMatchObject({ x: 0, y: 0, width: viewport.width, height: viewport.height });
    await expect(page.getByTestId("rotate-hint")).toBeVisible();

    // A message pops up over the video; the chat opens over it and can answer.
    await b.page.getByTestId("chat-input").fill("Popcorn hazır");
    await b.page.getByTestId("chat-input").press("Enter");
    await expect(page.getByTestId("pf-bubble")).toContainText("Popcorn hazır");
    await page.getByTestId("pf-chat").click();
    await expect(page.getByTestId("pf-chat-panel")).toBeVisible();
    await page.getByTestId("pf-chat-panel").getByTestId("chat-input").fill("Başlıyoruz");
    await page.getByTestId("pf-chat-panel").getByTestId("chat-input").press("Enter");
    await b.page.waitForFunction(() => window.room2.chat.some(c => c.text === "Başlıyoruz"));

    // Sideways: video still fills it all. Then the same button brings the room back.
    await page.setViewportSize({ width: viewport.height, height: viewport.width });
    const side = await page.getByTestId("stage").boundingBox();
    expect(side).toMatchObject({ width: viewport.height, height: viewport.width });
    await page.getByTestId("pf-chat-panel").getByRole("button", { name: "Close" }).click();
    await expect(page.getByTestId("pf-chat-panel")).toHaveCount(0);
    await page.getByTestId("fullscreen").click();
    await expect(page.getByTestId("room")).not.toHaveClass(/pfull/);
    await expect(page.getByTestId("room")).toHaveClass(/land/);
    await context.close();
    await b.context.close();
  });

  // Every screen shape: the page itself never scrolls, and the video is never squeezed.
  const noPageScroll = page => page.evaluate(() => {
    const d = document.documentElement;
    return d.scrollWidth <= innerWidth && d.scrollHeight <= innerHeight;
  });

  test("a phone on its side gives the video the full height, with people and chat beside it", async ({ browser }) => {
    const url = roomUrl();
    const phone = { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true };
    const a = await join(browser, url, "Deniz", phone);
    // Alone, the invite page scrolls inside itself, not the whole page.
    expect(await noPageScroll(a.page)).toBe(true);
    const b = await join(browser, url, "Ayşe");
    await a.page.waitForFunction(() => window.room2.present.length === 1);
    await b.page.getByTestId("video-url").fill(CLIP_URL);
    await b.page.getByTestId("video-url").press("Enter");
    await a.page.waitForFunction(() => window.room2.sync.status === "ready");
    await expect(a.page.getByTestId("room")).toHaveClass(/land/);
    const stage = await a.page.getByTestId("stage").boundingBox();
    expect(stage.height).toBe(390);
    expect(stage.width).toBeGreaterThan(844 / 2);
    await expect(a.page.getByTestId("chat-input")).toBeInViewport({ ratio: 1 });
    await expect(a.page.getByTestId("mic")).toBeInViewport({ ratio: 1 });
    expect(await noPageScroll(a.page)).toBe(true);

    // Turned back upright: the usual phone layout, video on top at 16:9.
    await a.page.setViewportSize({ width: 390, height: 844 });
    await expect(a.page.getByTestId("room")).not.toHaveClass(/land/);
    expect(Math.round((await a.page.getByTestId("stage").boundingBox()).height)).toBe(Math.round(390 * 9 / 16));
    await a.context.close();
    await b.context.close();
  });

  test("a portrait tablet or monitor keeps the video 16:9 on top, with people and chat under it", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz", { viewport: { width: 1024, height: 1366 }, isMobile: true, hasTouch: true });
    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await expect(a.page.getByTestId("room")).toHaveClass(/tall/);
    const stage = await a.page.getByTestId("stage").boundingBox();
    expect(Math.abs(stage.width / stage.height - 16 / 9)).toBeLessThan(0.02);
    const side = await a.page.locator("aside.side").boundingBox();
    expect(side.y).toBeGreaterThan(stage.y + stage.height);
    await expect(a.page.getByTestId("splitter")).toHaveCount(0);
    await expect(a.page.getByTestId("chat-input")).toBeInViewport({ ratio: 1 });
    expect(await noPageScroll(a.page)).toBe(true);
    await a.context.close();
  });

  test("dialogs and the queue arrows look the same in every language", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    await a.page.evaluate(() => localStorage.setItem("2gw_lang", "de"));
    await a.page.reload();
    await a.page.waitForFunction(() => !!window.room2?.selfId);
    await a.page.route(/fixtures\.2gether\.test\/q\d\.webm/, r => r.fulfill({ status: 200, contentType: "video/webm", body: clip }));
    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await a.page.locator(".controlbar .pillbtn").click();
    // A centred card on a computer, not a full-width bottom sheet (that used to depend on English labels).
    const dialog = a.page.locator("dialog[open]");
    expect((await dialog.boundingBox()).width).toBe(460);
    for (const n of [1, 2]) {
      await dialog.getByTestId("video-url").fill(`https://fixtures.2gether.test/q${n}.webm`);
      await dialog.getByTestId("video-url").press("Enter");
    }
    await a.page.keyboard.press("Escape");
    const second = a.page.getByTestId("upnext").getByTestId("queue-item").nth(1);
    await second.hover();
    const arrows = await second.locator(".acts button svg").evaluateAll(svgs => svgs.slice(1, 3).map(s => getComputedStyle(s).transform));
    expect(arrows[0]).not.toBe(arrows[1]);
    await a.context.close();
  });
});
