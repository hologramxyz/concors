import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";

test("the sidebar highlights only the open page, and its + leaves that page alone", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-sidebar-nav-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Nav project", directory);
    const row = (name: string) =>
      page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name, exact: true });
    const background = (name: string) =>
      row(name).evaluate((element) => getComputedStyle(element).backgroundColor);
    const open = async (name: "Schedules" | "Pull requests") => {
      await row(name).click();
      await page.mouse.move(800, 500);
      await expect(page.getByRole("heading", { name, level: 2, exact: true })).toBeVisible();
    };
    const plain = await background("Schedules");

    await open("Pull requests");
    await expect(row("Pull requests")).toHaveAttribute("aria-current", "page");
    await expect(row("Schedules")).not.toHaveAttribute("aria-current", "page");
    expect(await background("Pull requests")).not.toBe(plain);

    await page.getByRole("button", { name: "Open resources", exact: true }).click();
    await page.mouse.move(800, 500);
    await expect(page.getByRole("heading", { name: "Resources", level: 2 })).toBeVisible();
    await expect(page.locator('#app-sidebar [aria-current="page"]')).toHaveCount(0);
    expect(await background("Pull requests")).toBe(plain);

    await open("Schedules");
    await expect(row("Pull requests")).not.toHaveAttribute("aria-current", "page");

    // Opening and dismissing the menu, from each page, is not a way to navigate.
    const heading = page.locator("main h2").first();
    for (const name of ["Schedules", "Pull requests"] as const) {
      await open(name);
      const add = page.getByRole("button", { name: "Open workspace menu", exact: true });
      await add.click();
      await expect(page.getByRole("menu")).toBeVisible();
      await expect(heading).toHaveText(name);
      await page.keyboard.press("Escape");
      await add.dblclick();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(heading).toHaveText(name);
      await expect(row(name)).toHaveAttribute("aria-current", "page");
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("without GitHub repositories, Pull requests is only its empty state", async ({ page }) => {
  await signedIn(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Pull requests", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No GitHub repositories yet" })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Pull request state" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toHaveCount(0);
  await expect(page.getByText("Open a GitHub repository to see its pull requests.")).toBeVisible();
  await page.getByRole("button", { name: "Open folder", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Open folder" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Clone repository", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Clone repository" })).toBeVisible();
});

test("the sidebar shows no count of active schedules", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-schedule-count-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Count project", directory);
    const nav = page.getByRole("button", { name: "Schedules", exact: true });
    await nav.click();
    await page.getByRole("button", { name: "New schedule", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill("Counted");
    await dialog.getByRole("combobox", { name: "Provider", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Codex", exact: true }).click();
    await dialog.getByLabel("Prompt", { exact: true }).fill("Review recent commits");
    await dialog.getByRole("button", { name: "Create schedule", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Counted", exact: true })).toBeVisible();
    await expect(nav).toHaveText("Schedules");
    await page.getByRole("button", { name: "Delete Counted", exact: true }).click();
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("heading", { name: "No schedules yet" })).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the sidebar's top rows sit in two groups, apart by the gap above Workspaces", async ({
  page,
}) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Primary" });
  const box = async (name: string) => {
    const element =
      name === "Supervisor"
        ? nav.locator("[data-supervisor-nav]")
        : name === "Overview"
          ? nav.locator("[data-overview-nav]")
          : name === "Workspaces"
            ? nav.getByText("Workspaces", { exact: true }).first()
            : nav.getByRole("button", { name, exact: true });
    const found = await element.boundingBox();
    if (!found) throw new Error(`${name} has no box`);
    return found;
  };
  const gap = async (above: string, below: string) => {
    const [a, b] = await Promise.all([box(above), box(below)]);
    return Math.round(b.y - (a.y + a.height));
  };
  // Workspaces' heading sits in its section, whose top is where the gap ends.
  const section = await nav
    .getByText("Workspaces", { exact: true })
    .first()
    .evaluate((element) => {
      const group = element.closest("nav > div > div");
      return group?.getBoundingClientRect().top ?? 0;
    });
  const pulls = await box("Pull requests");
  const workspacesGap = Math.round(section - (pulls.y + pulls.height));
  expect(workspacesGap).toBeGreaterThan(8);
  // Overview and Supervisor; then Schedules, Webhooks and Pull requests; in their order.
  expect(await gap("Overview", "Supervisor")).toBeLessThan(4);
  expect(await gap("Supervisor", "Schedules")).toBe(workspacesGap);
  expect(await gap("Schedules", "Webhooks")).toBeLessThan(4);
  expect(await gap("Webhooks", "Pull requests")).toBeLessThan(4);
});
