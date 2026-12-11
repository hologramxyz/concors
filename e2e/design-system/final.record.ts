import { mkdtemp, rm } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, signedIn, test } from "../signed-in.ts";
import { chooseProvider } from "../support/agents.ts";
import { seedProject } from "../support/projects.ts";

/**
 * The design system's final touches: the tab strip, the start screen in split panes (side by side,
 * as the workspace spec splits it, and stacked at half height) and the startup splash, light and
 * dark, in screens/design-system-final/app/. Run with DS_CAPTURE=final.record.ts and
 * playwright.config.ts; DS_SHOTS (relative to the repo) changes the folder.
 */
const shots = join(
  import.meta.dirname,
  "../..",
  process.env["DS_SHOTS"] ?? "screens/design-system-final/app",
);
const ENTRY = /\/(src\/main\.tsx|assets\/index-[\w-]+\.js)(\?.*)?$/;

async function prepare(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("concors.mobile-app-ios.dismissed", "true");
    localStorage.setItem(
      "concors.notifications.v2",
      JSON.stringify({ sound: false, desktop: false }),
    );
  });
  await signedIn(page, "Dekid");
}

test("design system final capture", async ({ page }, info) => {
  const theme = info.project.name;
  mkdirSync(shots, { recursive: true });
  const shot = async (name: string) => {
    await page.mouse.move(1430, 890);
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(shots, `${name}-${theme}.png`) });
  };
  const directory = await mkdtemp(join(tmpdir(), "concors-design-system-final-"));
  try {
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "Star Catcher", directory);
    for (const name of ["Terminal", "New chat"]) {
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name, exact: true }).click();
    }
    await chooseProvider(page);
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    await shot("20-tab-strip");

    const start = page.getByRole("group", { name: "Start with" });
    await page.getByRole("button", { name: "Pane actions", exact: true }).last().click();
    await page.getByRole("menuitem", { name: "Split horizontally", exact: true }).click();
    await page.getByRole("button", { name: "Pane actions", exact: true }).last().click();
    await page.getByRole("menuitemradio", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(start.getByRole("button", { name: "Terminal" }).last()).toBeVisible();
    await shot("21-start-screen-split-side-by-side");

    await page.getByRole("button", { name: "Pane actions", exact: true }).last().click();
    await page.getByRole("menuitem", { name: "Split vertically", exact: true }).click();
    await page.getByRole("button", { name: "Pane actions", exact: true }).last().click();
    await page.getByRole("menuitemradio", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await shot("22-start-screen-split-half-height");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("design system final capture: startup splash", async ({ page }, info) => {
  const theme = info.project.name;
  mkdirSync(shots, { recursive: true });
  await prepare(page);
  // The splash React replaces; holding the entry script keeps the first paint on screen.
  await page.addInitScript((saved) => localStorage.setItem("concors.theme", saved), theme);
  let release: () => void = () => undefined;
  const entry = new Promise<void>((resolve) => (release = resolve));
  await page.route(ENTRY, async (route) => {
    await entry;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.getByRole("status", { name: "Opening Concors", exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(shots, `23-startup-splash-${theme}.png`) });
  release();
});
