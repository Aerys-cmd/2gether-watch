// @ts-check
// A guest's name: asked once on the first visit, changeable any time from their own tile.
const { test, expect, devices } = require("@playwright/test");

const roomUrl = () => `/room/e2e-name-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name, options = {}) {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1366, height: 760 }, ...options });
  const page = await context.newPage();
  if (name) await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.goto(url);
  await page.waitForFunction(() => !!window.room2?.selfId);
  return { context, page };
}

test("a first-time guest is asked their name once, and everyone sees it", async ({ browser }) => {
  const url = roomUrl();
  const host = await join(browser, url, "Recep");
  await expect(host.page.getByTestId("name-card")).toHaveCount(0); // has a name already

  const guest = await join(browser, url, null);
  const card = guest.page.getByTestId("name-card");
  await expect(card).toBeVisible();
  await expect(guest.page.getByTestId("name-input")).toBeFocused();
  await guest.page.getByTestId("name-input").fill("Elif");
  await guest.page.getByTestId("name-input").press("Enter");
  await expect(card).toHaveCount(0);
  await expect(host.page.locator('aside [data-testid="tile"][data-name="Elif"]')).toBeVisible();

  // Remembered on this device: no question on the next visit.
  await guest.page.reload();
  await guest.page.waitForFunction(() => !!window.room2?.selfId);
  await expect(guest.page.getByTestId("name-card")).toHaveCount(0);
  expect(await guest.page.evaluate(() => window.room2.name)).toBe("Elif");

  for (const p of [host, guest]) await p.context.close();
});

test("a guest can keep the made-up name, and the question doesn't come back", async ({ browser }) => {
  const guest = await join(browser, roomUrl(), null);
  const made = await guest.page.evaluate(() => window.room2.name);
  await guest.page.getByTestId("name-later").click();
  await expect(guest.page.getByTestId("name-card")).toHaveCount(0);
  expect(await guest.page.evaluate(() => window.room2.name)).toBe(made);
  await guest.context.close();
});

test("anyone renames themselves from their own tile, on a computer and on a phone", async ({ browser }) => {
  const url = roomUrl();
  const a = await join(browser, url, "Recep");
  const b = await join(browser, url, "Ayşe");
  await a.page.locator('aside [data-testid="tile"][data-name="You"]').getByTestId("rename-self").click();
  const input = a.page.getByRole("dialog").getByTestId("name-input");
  await expect(input).toHaveValue("Recep");
  await input.fill("Recep A.");
  await input.press("Enter");
  await expect(b.page.locator('aside [data-testid="tile"][data-name="Recep A."]')).toBeVisible();

  const phone = await join(browser, url, "Mert", { ...devices["Pixel 7"] });
  await phone.page.getByTestId("rename-self").click();
  await phone.page.getByRole("dialog").getByTestId("name-input").fill("Mert K.");
  await phone.page.getByRole("dialog").getByTestId("name-save").click();
  await expect(b.page.locator('aside [data-testid="tile"][data-name="Mert K."]')).toBeVisible();

  for (const p of [a, b, phone]) await p.context.close();
});

test("the name question never covers the mic, camera or video controls", async ({ browser }) => {
  const url = roomUrl();
  const host = await join(browser, url, "Recep");
  const guest = await join(browser, url, null, { permissions: ["camera", "microphone"] });
  await expect(guest.page.getByTestId("name-card")).toBeVisible();
  const card = await guest.page.getByTestId("name-card").boundingBox();
  for (const id of ["mic", "camera", "video-url"]) {
    const b = await guest.page.getByTestId(id).first().boundingBox();
    const overlaps = b.x < card.x + card.width && b.x + b.width > card.x && b.y < card.y + card.height && b.y + b.height > card.y;
    expect(overlaps, `${id} is under the name card`).toBe(false);
  }
  // A guest can turn the camera on before answering.
  await guest.page.getByTestId("camera").click({ timeout: 3000 });
  await guest.page.waitForFunction(() => window.room2.local.camera);
  for (const p of [host, guest]) await p.context.close();
});
