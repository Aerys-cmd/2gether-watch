/** E2E tests for the blog: starting a room from a post. */
const { test, expect } = require("@playwright/test");

test.describe("blog", () => {
  test("Start a room from a post opens a room and keeps the visit's traffic source", async ({ page }) => {
    // Stand-in for GA; localStorage outlives the jump to the room.
    await page.addInitScript(() => {
      window.gtag = (...args) => {
        const seen = JSON.parse(localStorage.getItem("test_gtag") ?? "[]");
        localStorage.setItem("test_gtag", JSON.stringify([...seen, args]));
      };
    });
    await page.goto("/blog/best-watch-party-apps");
    await page.locator(".side-cta [data-start-room]").click();
    await expect(page).toHaveURL(/\/room\/[0-9a-f]{12}$/);

    const events = await page.evaluate(() => JSON.parse(localStorage.getItem("test_gtag")));
    const created = events.find(e => e[1] === "room_created")[2];
    expect(created.blog_cta).toBe("side");
    // GA4 takes these names as campaign fields and would replace e.g. chatgpt.com as the source.
    for (const reserved of ["source", "medium", "campaign", "term", "content"]) expect(created).not.toHaveProperty(reserved);
  });
});
