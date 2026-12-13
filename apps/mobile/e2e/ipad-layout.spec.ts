import { expect, test } from "@playwright/test";

// The app runs on iPad, so the workspace must use a landscape screen without stretching
// phone-shaped pieces across it: the chat keeps its readable column and sheets stay centered.
test.use({ viewport: { width: 1180, height: 820 } });

test("iPad keeps the chat and its sheets at a readable width", async ({ page }) => {
  await page.goto("/?view=workspaces");
  await page.getByRole("button", { name: "Explore demo" }).click();
  const ui = page.frameLocator('iframe[title="Concors workspace"]');
  await expect(ui.locator(".mobile-shell")).toBeVisible();

  const shell = await ui.locator(".mobile-shell").boundingBox();
  expect(shell).toMatchObject({ x: 0, y: 0, width: 1180, height: 820 });
  const composer = await ui.locator(".mobile-pane form").last().boundingBox();
  if (!composer) throw new Error("Missing composer");
  expect(composer.width).toBeLessThanOrEqual(768);
  expect(Math.abs(composer.x + composer.width / 2 - 590)).toBeLessThanOrEqual(1);

  await ui.locator(".mobile-header .mobile-picker").click();
  const sheet = ui.locator("[data-mobile-drawer]");
  await expect(sheet).toBeVisible();
  await expect
    .poll(async () => {
      const box = await sheet.boundingBox();
      return (
        box && {
          width: box.width,
          center: Math.round(box.x + box.width / 2),
          bottom: box.y + box.height,
        }
      );
    })
    .toEqual({ width: 600, center: 590, bottom: 820 });
  await page.screenshot({ path: test.info().outputPath("ipad-sheet.png") });

  await page.setViewportSize({ width: 820, height: 1180 });
  await expect.poll(async () => (await sheet.boundingBox())?.width).toBe(600);
});

test("a phone's sheets still span the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?view=workspaces");
  await page.getByRole("button", { name: "Explore demo" }).click();
  const ui = page.frameLocator('iframe[title="Concors workspace"]');
  await ui.locator(".mobile-header .mobile-picker").click();
  await expect
    .poll(async () => (await ui.locator("[data-mobile-drawer]").boundingBox())?.width)
    .toBe(390);
});
