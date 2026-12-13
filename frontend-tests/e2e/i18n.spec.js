/**
 * E2E tests for languages: localized homepages, the first-visit redirect from "/",
 * and the room UI picking and switching its language.
 */
const { test, expect } = require("@playwright/test");

test.describe("languages", () => {
  test.describe("Turkish browser", () => {
    test.use({ locale: "tr-TR" });

    test("a first visit to / lands on the Turkish homepage", async ({ page }) => {
      await page.goto("/");
      await expect(page).toHaveURL(/\/tr$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "tr");
      await expect(page.getByRole("button", { name: "Oda aç" })).toBeVisible();
    });

    test("after picking English, / stays English", async ({ page }) => {
      await page.goto("/tr");
      await page.locator('footer a[data-lang="en"]').click();
      await expect(page).toHaveURL(/\/$/);
      await page.goto("/");
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("button", { name: "Start a room" })).toBeVisible();
    });

    test("the room speaks Turkish", async ({ page }) => {
      await page.goto("/room/i18n-tr-" + Date.now());
      await expect(page.locator("html")).toHaveAttribute("lang", "tr");
      await expect(page.getByRole("heading", { name: "Bir arkadaşını davet et" })).toBeVisible();
    });
  });

  test("an English browser stays on /", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('link[rel="alternate"][hreflang="de"]')).toHaveAttribute("href", /\/de$/);
  });

  test("a room started from a localized homepage opens in that language", async ({ page }) => {
    await page.goto("/es");
    await page.getByRole("button", { name: "Crear una sala" }).click();
    await expect(page).toHaveURL(/\/room\//);
    await expect(page.getByRole("heading", { name: "Invita a un amigo" })).toBeVisible();
  });

  test("the room's language switcher changes the UI at once and is remembered", async ({ page }) => {
    const room = "/room/i18n-switch-" + Date.now();
    await page.goto(room);
    await expect(page.getByRole("heading", { name: "Invite a friend" })).toBeVisible();
    await page.getByTestId("lang-select").first().selectOption("de");
    await expect(page.getByRole("heading", { name: "Lade jemanden ein" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Lade jemanden ein" })).toBeVisible();
  });
});
