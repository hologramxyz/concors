import { expect, test } from "@playwright/test";

import { signedIn } from "./signed-in.ts";

test("settings replace the app sidebar with grouped pages and return to the app", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/");

  const primaryNavigation = page.getByRole("navigation", { name: "Primary" });
  await primaryNavigation.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();

  const settingsNavigation = page.getByRole("navigation", { name: "Settings" });
  await expect(settingsNavigation).toBeVisible();
  await expect(page.getByRole("button", { name: /Collapse sidebar|Expand sidebar/ })).toHaveCount(
    0,
  );
  await expect(primaryNavigation).toHaveCount(0);
  await expect(settingsNavigation.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(settingsNavigation.getByRole("heading", { level: 2 })).toHaveText([
    "Preferences",
    "Agents & tools",
    "Automation",
    "Account & team",
  ]);
  const search = settingsNavigation.getByRole("searchbox");
  await search.fill("subscriptions");
  await expect(settingsNavigation.getByRole("region")).toHaveCount(1);
  await search.press("Enter");
  await expect(settingsNavigation.getByRole("button", { name: "Agent accounts" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(search).toHaveValue("");
  await search.fill("not a setting");
  await expect(settingsNavigation.getByText("No matching settings")).toBeVisible();
  await search.press("Escape");
  await settingsNavigation.getByRole("button", { name: "Concors account" }).click();

  const account = settingsNavigation.getByRole("button", { name: "Concors account", exact: true });
  await expect(account).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cloud machines", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Session", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "VPS subscriptions" })).toHaveCount(0);

  const main = page.getByRole("main");
  const mainBounds = await main.boundingBox();
  const contentBounds = await main.locator(":scope > div").boundingBox();
  expect(mainBounds).not.toBeNull();
  expect(contentBounds).not.toBeNull();
  if (mainBounds && contentBounds) {
    const left = contentBounds.x - mainBounds.x;
    const right = mainBounds.x + mainBounds.width - contentBounds.x - contentBounds.width;
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    expect(contentBounds.width).toBeLessThanOrEqual(768);
  }

  await settingsNavigation.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(page.locator("header").getByRole("heading", { name: "Appearance" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Theme", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toHaveCount(0);

  await settingsNavigation.getByRole("button", { name: "Keyboard shortcuts", exact: true }).click();
  await expect(
    page.locator("header").getByRole("heading", { name: "Keyboard shortcuts", exact: true }),
  ).toBeVisible();
  await expect(main.getByRole("heading", { name: "Panes", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Theme", exact: true })).toHaveCount(0);

  await settingsNavigation.getByRole("button", { name: "Notifications", exact: true }).click();
  await expect(
    page.locator("header").getByRole("heading", { name: "Notifications" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Agent notifications" })).toBeVisible();

  await settingsNavigation.getByRole("button", { name: "Machines", exact: true }).click();
  await expect(page.locator("header").getByRole("heading", { name: "Machines" })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Machines", exact: true })).toBeVisible();
  await expect(main.getByLabel("Local machine", { exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Machine resource usage" })).toHaveCount(0);
  await expect(primaryNavigation).toHaveCount(0);

  await settingsNavigation.getByRole("button", { name: "Billing & usage", exact: true }).click();
  await expect(page.locator("header").getByRole("heading", { name: "Billing" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("heading", { name: "Billing" })).toBeVisible();

  await settingsNavigation.getByRole("button", { name: "SSH keys", exact: true }).click();
  await expect(page.locator("header").getByRole("heading", { name: "SSH keys" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("heading", { name: "SSH keys" })).toBeVisible();

  // About describes this client; each machine's daemon details are on the Machines page.
  await settingsNavigation.getByRole("button", { name: "About Concors", exact: true }).click();
  await expect(page.locator("header").getByRole("heading", { name: "About" })).toBeVisible();
  await expect(main.getByText("Version", { exact: true })).toBeVisible();

  await settingsNavigation.getByRole("button", { name: "Back to app", exact: true }).click();
  await expect(primaryNavigation).toBeVisible();
  await expect(settingsNavigation).toHaveCount(0);

  // Opening settings from a collapsed workspace must expose its navigation and preserve app state.
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.keyboard.press("Control+Shift+Comma");
  await expect(settingsNavigation).toBeVisible();
  await expect(page.getByRole("button", { name: /Collapse sidebar|Expand sidebar/ })).toHaveCount(
    0,
  );
  await settingsNavigation.getByRole("button", { name: "Back to app", exact: true }).click();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(primaryNavigation).toBeVisible();
});
