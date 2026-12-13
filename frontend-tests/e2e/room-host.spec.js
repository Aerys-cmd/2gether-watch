// @ts-check
// The room's host: lock the player, hand out control, remove someone.
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const CLIP_URL = "https://fixtures.2gether.test/clip.webm";
const clip = fs.readFileSync(path.join(__dirname, "..", "fixtures", "clip.webm"));
const serveClip = route => route.fulfill({ status: 200, contentType: "video/webm", body: clip });
const roomUrl = () => `/room/e2e-host-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name) {
  const context = await browser.newContext({ reducedMotion: "reduce", reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.route(CLIP_URL, serveClip);
  await page.goto(url);
  return { context, page };
}

const tileOf = (page, name) => page.locator(`aside [data-testid="tile"][data-name="${name}"]`);

async function hostAction(page, name, testid) {
  await tileOf(page, name).hover();
  await tileOf(page, name).getByTestId("tile-menu").click();
  await page.locator(`[popover]:popover-open [data-testid="${testid}"]`).click();
}

test.describe("room host", () => {
  test("the first person is host; a locked player only obeys the host and people they pick", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    await a.page.waitForFunction(() => window.room2.isOwner);
    const b = await join(browser, url, "Ayşe");
    await b.page.waitForFunction(() => window.room2.control.owners.length === 1 && !window.room2.isOwner);

    // Crown on the host's tile for both; only the host gets the lock button and tile menus.
    await expect(tileOf(b.page, "Deniz").getByTestId("host-badge")).toBeVisible();
    await expect(tileOf(a.page, "You").getByTestId("host-badge")).toBeVisible();
    await expect(b.page.getByTestId("lock-toggle")).toHaveCount(0);
    await expect(b.page.getByTestId("tile-menu")).toHaveCount(0);

    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await a.page.waitForFunction(() => window.room2.sync.status === "ready");
    await b.page.waitForFunction(() => window.room2.sync.status === "ready");
    await a.page.getByTestId("play-toggle").click();
    await b.page.waitForFunction(() => window.room2.sync.playing);

    await a.page.getByTestId("lock-toggle").click();
    await b.page.waitForFunction(() => window.room2.control.locked && !window.room2.canControl);
    await expect(b.page.getByTestId("lock-badge")).toContainText("Host controls");
    await expect(b.page.getByTestId("seek")).toBeDisabled();

    // Ayşe tries to pause: she's told why, and nobody's video stops.
    await b.page.getByTestId("stage").hover();
    await b.page.getByTestId("play-toggle").click();
    await expect(b.page.getByRole("alert")).toContainText("Deniz locked the player");
    await a.page.waitForTimeout(1000);
    expect(await a.page.evaluate(() => window.room2.sync.playing)).toBe(true);
    expect(await b.page.evaluate(() => window.room2.sync.playing)).toBe(true);

    // Even a message that skips the UI is dropped by the server.
    await b.page.evaluate(() => window.room2.engine.pause());
    await a.page.waitForTimeout(1000);
    expect(await a.page.evaluate(() => window.room2.sync.playing)).toBe(true);
    // ...and Ayşe's player gives up her refused pause at Deniz's next heartbeat.
    await b.page.waitForFunction(() => window.room2.sync.playing, null, { timeout: 8000 });

    // The picker becomes a hint to suggest in chat.
    await b.page.getByRole("button", { name: "Change video" }).click();
    await expect(b.page.getByTestId("locked-hint")).toBeVisible();
    await b.page.keyboard.press("Escape");

    // Deniz lets Ayşe drive: now her pause reaches him.
    await hostAction(a.page, "Ayşe", "grant");
    await b.page.waitForFunction(() => window.room2.canControl);
    await expect(tileOf(a.page, "Ayşe").getByTestId("control-badge")).toBeVisible();
    await b.page.getByTestId("stage").hover();
    await b.page.getByTestId("play-toggle").click();
    await a.page.waitForFunction(() => !window.room2.sync.playing);

    // Unlocking gives everyone control again.
    await hostAction(a.page, "Ayşe", "revoke");
    await b.page.waitForFunction(() => !window.room2.canControl);
    await a.page.getByTestId("lock-toggle").click();
    await b.page.waitForFunction(() => window.room2.canControl && !window.room2.control.locked);

    for (const p of [a, b]) await p.context.close();
  });

  test("the host can hand over the crown, and the new host can remove someone for good", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    await a.page.waitForFunction(() => window.room2.isOwner);
    const b = await join(browser, url, "Ayşe");
    const c = await join(browser, url, "Mert");
    await a.page.waitForFunction(() => window.room2.present.length === 2);

    await hostAction(a.page, "Ayşe", "transfer");
    await b.page.waitForFunction(() => window.room2.isOwner);
    await a.page.waitForFunction(() => !window.room2.isOwner);
    await expect(a.page.getByTestId("lock-toggle")).toHaveCount(0);

    await b.page.waitForFunction(() => window.room2.present.length === 2);
    await hostAction(b.page, "Mert", "kick");
    await expect(c.page.getByTestId("kicked")).toBeVisible();
    await a.page.waitForFunction(() => window.room2.present.length === 1);

    // A reload doesn't get Mert back in.
    await c.page.reload();
    await expect(c.page.getByTestId("kicked")).toBeVisible();
    expect(await a.page.evaluate(() => window.room2.present.length)).toBe(1);

    for (const p of [a, b, c]) await p.context.close();
  });
});
