/**
 * E2E tests for the homepage (/): start a room (optionally with a video link),
 * join by link or code, and the room-full banner.
 */
const { test, expect, devices } = require("@playwright/test");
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
    // The button says what will happen with the link that's in the field.
    await expect(page.getByTestId("home-preview")).toBeVisible();
    await page.getByRole("button", { name: "Start the room with this video" }).click();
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

  test("a YouTube link shows its thumbnail, and Paste fills the field from the clipboard", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
    const page = await context.newPage();
    await page.route("https://i.ytimg.com/**", route => route.fulfill({ status: 404 }));
    await page.goto("/");
    await expect(page.getByTestId("home-video")).toBeFocused(); // a computer: ready for Ctrl+V
    await expect(page.getByTestId("home-preview")).toBeHidden();
    await page.evaluate(() => navigator.clipboard.writeText("https://youtu.be/aqz-KE-bpKQ?t=58"));
    await page.getByTestId("home-paste").click();
    await expect(page.getByTestId("home-video")).toHaveValue("https://youtu.be/aqz-KE-bpKQ?t=58");
    await expect(page.locator("#previewImg")).toHaveAttribute("src", "https://i.ytimg.com/vi/aqz-KE-bpKQ/mqdefault.jpg");
    await expect(page.getByRole("button", { name: "Start the room with this video" })).toBeFocused();
    // Clearing the field puts everything back.
    await page.getByTestId("home-video").fill("");
    await expect(page.getByTestId("home-preview")).toBeHidden();
    await expect(page.getByRole("button", { name: "Start a room" })).toBeVisible();
    await context.close();
  });

  test("the promises and the demo are in the page's language", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" }); // the demo only plays by itself with motion allowed
    await page.goto("/tr");
    await expect(page.getByTestId("home-promises")).toContainText("Üyelik yok");
    await expect(page.getByTestId("home-promises")).toContainText("Reklam yok");
    const demo = page.getByTestId("home-demo");
    await expect(demo).toHaveAttribute("poster", "/video/home/demo-tr.webp");
    await page.getByRole("link", { name: "15 saniyelik demoyu izle" }).click();
    await page.waitForFunction(() => !document.getElementById("demoVideo").paused); // plays muted once on screen
    for (const src of await demo.locator("source").evaluateAll(s => s.map(e => e.getAttribute("src")))) {
      expect((await page.request.get(src)).status()).toBe(200);
    }
  });

  test("the site is installable: manifest, icons, service worker and an offline page", async ({ page, context }) => {
    await page.goto("/");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    const res = await page.request.get(href);
    expect(res.headers()["content-type"]).toContain("application/manifest+json");
    const manifest = await res.json();
    expect(manifest).toMatchObject({ display: "standalone", start_url: "/?source=pwa", scope: "/" });
    for (const icon of manifest.icons) expect((await page.request.get(icon.src)).status()).toBe(200);
    expect(manifest.icons.some(i => i.purpose === "maskable" && i.sizes === "512x512")).toBe(true);
    expect((await page.request.get(await page.locator('link[rel="apple-touch-icon"]').getAttribute("href"))).status()).toBe(200);

    // The room page carries the manifest too, so "Add to Home Screen" from a room works.
    const room = await page.request.get("/room/e2e-pwa");
    expect(await room.text()).toContain('rel="manifest"');

    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload(); // now controlled by the worker
    await context.setOffline(true);
    await page.goto("/de").catch(() => { });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("You're offline");
    await context.setOffline(false);
  });

  test("iPhone visitors see how to add it to the home screen", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", ...devices["iPhone 13"] });
    const page = await context.newPage();
    await page.goto("/tr");
    const box = page.getByTestId("home-install");
    await expect(box).toBeVisible();
    await expect(box).toContainText("Ana Ekrana Ekle");
    await context.close();

    // A computer without an install prompt doesn't get the box at all.
    const desk = await browser.newPage({ reducedMotion: "reduce" });
    await desk.goto("/");
    await expect(desk.getByTestId("home-install")).toBeHidden();
    await desk.close();
  });
});
