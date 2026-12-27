import { expect, test, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedProject } from "./support/projects.ts";
import { skipSetup } from "./support/setup.ts";

/** No saved session, and a control plane that knows nobody. */
async function asGuest(page: Page) {
  await skipSetup(page);
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, json: { message: "Authentication required" } }),
  );
  await page.goto("/");
}

test("someone with no account goes straight to work on this computer", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-guest-"));
  try {
    await asGuest(page);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    await expect(sidebar).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in to Concors" })).toHaveCount(0);
    await seedProject(page, "Guest work", directory);
    await expect(sidebar.getByText("Guest work")).toBeVisible();

    // It is still there after a restart, with no account in sight.
    await page.reload();
    await expect(sidebar.getByText("Guest work")).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a guest can reach sign-in, is warned what it does, and can come back", async ({ page }) => {
  await asGuest(page);
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  await sidebar.getByRole("button", { name: "Using this computer without an account" }).click();
  await expect(page.getByRole("menuitem", { name: "Set up Concors" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Concors" })).toBeVisible();
  await expect(page.getByText(/running terminals and agents restart/)).toBeVisible();
  await expect(page.getByText("New here? This creates your account.")).toBeVisible();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(sidebar).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in to Concors" })).toHaveCount(0);
});

test("the sign-in page stays centred, and scrolls clear of the title bar when the window is short", async ({
  page,
}) => {
  await asGuest(page);
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  await sidebar.getByRole("button", { name: "Sign in", exact: true }).click();
  const heading = page.getByRole("heading", { name: "Sign in to Concors" });
  await expect(heading).toBeVisible();
  const box = await heading.boundingBox();
  if (!box) throw new Error("No heading");
  expect(Math.abs(box.x + box.width / 2 - 680)).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 1000, height: 240 });
  const surface = page.getByRole("main");
  await surface.evaluate((node) => {
    node.scrollTop = 0;
  });
  const top = await surface.locator("svg").first().boundingBox();
  // The page's top padding matches the fixed title bar, where the window's controls are.
  const padding = await surface.evaluate((node) => parseFloat(getComputedStyle(node).paddingTop));
  expect(padding).toBeGreaterThan(0);
  expect(top?.y).toBeGreaterThanOrEqual(padding);
  expect(await surface.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  const notNow = page.getByRole("button", { name: "Not now" });
  await notNow.scrollIntoViewIfNeeded();
  await expect(notNow).toBeInViewport({ ratio: 1 });
});

test("what needs an account says so and offers sign-in, and the rest stays out of the way", async ({
  page,
}) => {
  await asGuest(page);
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  await sidebar.getByRole("button", { name: "Using this computer without an account" }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();

  const nav = page.getByRole("navigation", { name: "Settings" });
  await expect(nav.getByRole("button", { name: "Appearance" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await nav.getByRole("button", { name: "Agent accounts" }).click();
  await expect(page.getByText("No agent accounts yet")).toBeVisible();
  await expect(page.getByText("Loading machines…")).toHaveCount(0);
  await expect(page.getByText("Machine assignments")).not.toBeVisible();
  await nav.getByRole("button", { name: "Concors account" }).click();
  const account = page.getByRole("region", { name: "Concors account" });
  await expect(account.getByText("Sign in to your account")).toBeVisible();
  await expect(account.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();

  const settings = page.getByRole("navigation").filter({ hasText: "Machines" }).last();
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await settings.getByRole("button", { name: "Machines" }).click();
  const machines = page.getByRole("region", { name: "Machines" });
  await expect(machines.getByRole("heading", { name: "This computer" })).toBeVisible();
  await expect(machines.getByRole("button", { name: "Open folder" })).toBeEnabled();
  await expect(machines.getByRole("heading", { name: "In the cloud" })).toBeVisible();
  const options = machines.getByRole("button", { name: "See options" });
  await expect(options).toBeVisible();
  expect((await options.boundingBox())?.y).toEqual(
    (await machines.getByRole("button", { name: "Open folder" }).boundingBox())?.y,
  );
  await page.screenshot({
    path: test.info().outputPath("guest-machines.png"),
    animations: "disabled",
  });
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 960, height: 600 });
  await expect(options).toBeInViewport();
  await page.screenshot({
    path: test.info().outputPath("guest-machines-light.png"),
    animations: "disabled",
  });
  await expect(settings.getByRole("button", { name: "Billing" })).toHaveCount(0);
  await expect(settings.getByRole("button", { name: "SSH keys" })).toHaveCount(0);

  await machines.getByRole("button", { name: "Open folder" }).click();
  const picker = page.getByRole("dialog", { name: "Open folder" });
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: "Cancel" }).click();
  await options.click();
  const dialog = page.getByRole("dialog", { name: "Cloud machines" });
  await expect(dialog.getByRole("radio", { name: /Rent a Concors/ })).toBeChecked();
  await dialog.getByRole("radio", { name: /Connect your own server/ }).check();
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Concors" })).toBeVisible();
});

test("a guest clones by URL, since connecting GitHub belongs to an account", async ({ page }) => {
  await asGuest(page);
  await page.getByRole("button", { name: "Open project menu" }).click();
  await page.getByRole("menuitem", { name: /Clone/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Repository URL or local path")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /GitHub/ })).toHaveCount(0);
});

test("a saved session that cannot be checked is not treated as a guest", async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("concors.auth.session-token.v1", "saved-token"),
  );
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 503, json: { message: "Down" } }),
  );
  await page.goto("/");
  await expect(page.getByText("Your saved session could not be checked.")).toBeVisible();
  await expect(page.getByText("New here? This creates your account.")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Not now" })).toHaveCount(0);
});

test("a guest stuck opening this computer is offered sign-in, not connection settings", async ({
  page,
}) => {
  // This computer's runtime never answers, as on a cold first launch that does not come up.
  await page.routeWebSocket(/\/ws(?:\?|$)/, (socket) => socket.close());
  await asGuest(page);
  const splash = page.getByRole("status", { name: "Opening Concors" });
  await expect(splash.getByText("This is taking longer than expected.")).toBeVisible({
    timeout: 20_000,
  });
  await expect(splash.getByRole("button", { name: "Connection settings" })).toHaveCount(0);
  await splash.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Concors" })).toBeVisible();
});
