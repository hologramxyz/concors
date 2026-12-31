import { expect, signedIn, test } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { skipSetup } from "./support/setup.ts";

const APP_STORE_URL = "https://apps.apple.com/us/app/concors-agent-orchestrator/id6817622624";

test.use({ colorScheme: "dark", reducedMotion: "reduce" });

test("the sidebar offers the iOS app with a QR code and opens the App Store outside the workspace", async ({
  page,
  context,
}) => {
  await signedIn(page);
  await page.goto("/");
  await seedProject(page, "Concors", process.cwd());
  const card = page.getByRole("region", { name: "Concors for iOS" });
  await expect(card).toHaveCount(0);
  const trigger = page.getByRole("button", { name: "Explore Concors" });
  await expect(trigger).toHaveText("Explore Concors");
  const account = page.getByRole("button", { name: "Account: E2E User" });
  await expect(account).toBeVisible();
  const exploreRow = await trigger.boundingBox();
  const accountRow = await account.boundingBox();
  if (!exploreRow || !accountRow) throw new Error("Missing sidebar footer");
  expect(exploreRow.y + exploreRow.height).toBeLessThanOrEqual(accountRow.y);
  expect(exploreRow.x).toBe(accountRow.x);
  expect(exploreRow.width).toBe(accountRow.width);
  await page.screenshot({
    path: test.info().outputPath("footer.png"),
    clip: {
      x: 0,
      y: exploreRow.y - 8,
      width: exploreRow.width + 2 * exploreRow.x,
      height: accountRow.y + accountRow.height - exploreRow.y + 16,
    },
  });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Concors for iPhone" }).click();
  const dialog = page.getByRole("dialog", { name: "Your agents, on your phone." });
  await expect(dialog.getByRole("img", { name: /QR code/ })).toBeVisible();
  await expect(dialog).toContainText("Add a machine in the desktop app");
  await page.screenshot({ path: test.info().outputPath("qr-dialog.png") });

  await context.route("https://apps.apple.com/**", (route) => route.fulfill({ body: "App Store" }));
  const popup = page.waitForEvent("popup");
  await dialog.getByRole("button", { name: "Open in App Store" }).click();
  const store = await popup;
  await expect(store).toHaveURL(APP_STORE_URL);
  await store.close();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("the account menu still opens the QR code and restores keyboard focus", async ({ page }) => {
  await signedIn(page);
  await page.goto("/");
  const card = page.getByRole("region", { name: "Concors for iOS" });
  const account = page.getByRole("button", { name: "Account: E2E User" });
  await page.reload();
  await expect(account).toBeVisible();
  await expect(card).toHaveCount(0);
  await account.click();
  await page.getByRole("menuitem", { name: "Get the iOS app" }).click();
  const dialog = page.getByRole("dialog", { name: "Your agents, on your phone." });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Open in App Store" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(account).toBeFocused();
});

test("guests can find the iOS app without signing in, even in a short window", async ({ page }) => {
  await skipSetup(page);
  await page.route("**/api/**", (route) => route.fulfill({ status: 401, json: {} }));
  await page.setViewportSize({ width: 1000, height: 600 });
  await page.goto("/");
  const card = page.getByRole("region", { name: "Concors for iOS" });
  await expect(card).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Explore Concors" })).toBeInViewport();
  await page.getByRole("button", { name: "Explore Concors" }).click();
  await page.getByRole("menuitem", { name: "Concors for iPhone" }).click();
  await expect(page.getByRole("dialog", { name: "Your agents, on your phone." })).toBeVisible();
});
