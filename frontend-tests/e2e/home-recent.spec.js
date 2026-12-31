/** "Your rooms" on the homepage: the last rooms opened in this browser. */
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const CLIP_URL = "https://fixtures.2gether.test/clip.webm";
const clip = fs.readFileSync(path.join(__dirname, "..", "fixtures", "clip.webm"));
const serveClip = route => route.fulfill({ status: 200, contentType: "video/webm", headers: { "Accept-Ranges": "bytes" }, body: clip });

const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem("2gw_rooms") ?? "[]"));
const seed = (page, rooms) => page.addInitScript(r => {
  if (!localStorage.getItem("2gw_rooms")) localStorage.setItem("2gw_rooms", JSON.stringify(r));
}, rooms);

test("a room shows up with who was there and what played, and one tap goes back in", async ({ browser }) => {
  const [a, b] = await Promise.all(["Recep", "Ayşe <b>"].map(async name => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    await context.addInitScript(n => localStorage.setItem("2gw_username", n), name);
    await context.route(CLIP_URL, serveClip);
    return context.newPage();
  }));
  await a.goto("/");
  await expect(a.getByTestId("home-recent")).toBeHidden(); // nothing yet, nothing shown
  await a.getByTestId("home-video").fill(CLIP_URL);
  await a.locator("#btnCreate").click();
  await a.waitForFunction(() => window.room2?.sync.source);
  const roomUrl = a.url();
  await b.goto(roomUrl);
  await a.waitForFunction(() => window.room2.present.some(p => p.clientId));

  await a.goto("/");
  const card = a.getByTestId("home-recent").getByRole("listitem");
  await expect(card).toHaveCount(1);
  await expect(card.locator("strong")).toHaveText("Ayşe <b>"); // as text, never as markup
  await expect(card).toContainText("clip.webm");
  await expect(card).toContainText("now");
  await card.getByRole("link").click();
  await expect(a).toHaveURL(roomUrl);
  await a.waitForFunction(() => window.room2?.present.length === 1);

  // The guest has the room in their own list too, under our name.
  await b.goto("/");
  await expect(b.getByTestId("home-recent").locator("strong")).toHaveText("Recep");
  await a.context().close();
  await b.context().close();
});

test("rooms are listed in the page's language and can be removed", async ({ page }) => {
  const day = 86_400_000;
  await seed(page, [
    { id: "one", at: Date.now() - day, people: ["Ayşe", "Mert"], video: "Big Buck Bunny" },
    { id: "two", at: Date.now() - 3 * day, people: [], video: "" },
    { id: "../evil", at: Date.now(), people: ["X"], video: "" },
  ]);
  await page.goto("/tr");
  const box = page.getByTestId("home-recent");
  await expect(box.getByRole("heading")).toHaveText("Son odaların");
  await expect(box.getByRole("listitem")).toHaveCount(2); // an id that isn't a room id is left out
  await expect(box.getByRole("listitem").first()).toContainText("Ayşe, Mert");
  await expect(box.getByRole("listitem").first()).toContainText("dün");
  await expect(box.getByRole("listitem").nth(1)).toContainText("Oda two");

  await box.getByRole("button", { name: "Listeden kaldır: Ayşe, Mert" }).click();
  await expect(box.getByRole("listitem")).toHaveCount(1);
  await expect(box.getByRole("button", { name: "Listeden kaldır: Oda two" })).toBeFocused();
  await page.reload();
  await expect(box.getByRole("listitem")).toHaveCount(1);
  await box.getByRole("button").click();
  await expect(box).toBeHidden();
  await expect(page.getByTestId("home-video")).toBeFocused();
  expect(await stored(page)).toEqual([]);
});

test("a room removed from the list stays off while a tab is still open in it", async ({ page, context }) => {
  await page.goto(`/room/e2e-recent-${Date.now()}`);
  await page.waitForFunction(() => window.room2?.selfId);
  const home = await context.newPage();
  await home.goto("/");
  await home.getByTestId("home-recent").getByRole("button").click();
  await page.goto("about:blank"); // leaving writes the last visit, unless the room was removed
  expect(await stored(home)).toEqual([]);
});
