/**
 * E2E tests for the homepage (/): start a room (optionally with a video link),
 * join by link or code, and the room-full banner.
 */
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const CLIP_URL = "https://fixtures.2gether.test/clip.webm";
const clip = fs.readFileSync(path.join(__dirname, "..", "fixtures", "clip.webm"));
const serveClip = route => route.fulfill({ status: 200, contentType: "video/webm", headers: { "Accept-Ranges": "bytes" }, body: clip });

test.describe("homepage", () => {
  test("Start a room opens an empty room as its creator", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Start a room" }).click();
    await expect(page).toHaveURL(/\/room\/[0-9a-f]{12}$/);
    await page.waitForFunction(() => window.room2?.role === "creator");
    expect(await page.evaluate(() => window.room2.sync.source)).toBeNull();
  });

  test("a pasted video link opens the room with that video loaded", async ({ page }) => {
    await page.route(CLIP_URL, serveClip);
    await page.goto("/");
    await page.getByTestId("home-video").fill(CLIP_URL);
    await page.getByRole("button", { name: "Start a room" }).click();
    await page.waitForFunction(u => window.room2?.sync.source?.url === u, CLIP_URL);
    // The link is consumed, so a reload or a copied address doesn't carry it.
    await expect(page).toHaveURL(/\/room\/[0-9a-f]{12}$/);
  });

  test("text that isn't a link is caught before leaving the page", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("home-video").fill("funny cats");
    await page.getByRole("button", { name: "Start a room" }).click();
    await expect(page.locator("#videoErr")).toContainText("doesn't look like a video link");
    await expect(page).toHaveURL(/\/$/);
  });

  test("a ?v= link from someone else doesn't change a guest's room", async ({ page }) => {
    await page.route(CLIP_URL, serveClip);
    await page.goto(`/room/e2e-guest-${Date.now()}?v=${encodeURIComponent(CLIP_URL)}`);
    await page.waitForFunction(() => window.room2?.role === "guest");
    await expect(page).not.toHaveURL(/\?v=/);
    expect(await page.evaluate(() => window.room2.sync.source)).toBeNull();
  });

  test("join accepts a full room link or a bare code", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("home-join").fill("https://2gether.watch/room/friday_night-1?x=1");
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await expect(page).toHaveURL(/\/room\/friday_night-1$/);

    await page.goto("/");
    await page.getByTestId("home-join").fill("abc123");
    await page.getByTestId("home-join").press("Enter");
    await expect(page).toHaveURL(/\/room\/abc123$/);
  });

  test("join explains an empty or invalid entry", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await expect(page.locator("#joinErr")).toContainText("Paste the room link");
    await page.getByTestId("home-join").fill("not a room!");
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await expect(page.locator("#joinErr")).toContainText("isn't a room link or code");
  });

  test("the room-full banner shows after a redirect and can be dismissed", async ({ page }) => {
    await page.goto("/?roomFull=1");
    const banner = page.locator("#roomFullBanner");
    await expect(banner).toContainText("That room is full");
    await banner.getByRole("button", { name: "Dismiss" }).click();
    await expect(banner).toBeHidden();
  });

  test("an unknown address gets a real 404 page in the visitor's language", async ({ page }) => {
    let res = await page.goto("/no-such-page");
    expect(res.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
    await expect(page.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");

    res = await page.goto("/tr/blog/boyle-bir-yazi-yok");
    expect(res.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sayfa bulunamadı");
    await expect(page.getByRole("link", { name: "Ana sayfaya dön" })).toHaveAttribute("href", "/tr");

    // APIs keep their bare status code.
    const api = await page.request.get("/api/no-such-endpoint");
    expect(api.status()).toBe(404);
    expect(await api.text()).toBe("");
  });
});
