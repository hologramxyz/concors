import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedProject } from "./support/projects.ts";
import { test, expect, signedIn } from "./signed-in.ts";

test("a project's menu starts a tab in it, from its button and from a right-click", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const first = await mkdtemp(join(tmpdir(), "concors-new-tab-first-"));
  const second = await mkdtemp(join(tmpdir(), "concors-new-tab-second-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "First project", first);
    await seedProject(page, "Second project", second);
    const project = (name: string) => page.getByRole("button", { name, exact: true });
    // Not by role: an open menu hides the rest of the page from it.
    const heading = (name: string) => page.locator("h1").filter({ hasText: name });
    const tabs = page.getByLabel("Project tabs").locator("[data-tab-id]");
    const items = page.getByRole("menuitem");
    const option = (name: string) => page.getByRole("menuitem", { name, exact: true });
    await project("First project").click();
    await expect(heading("First project")).toBeAttached();
    await expect(tabs).toHaveCount(1);

    // What "+" offers, without the shortcut keys only the project on screen shows.
    const names = async () =>
      (await items.allInnerTexts()).map((text) => text.split("\n")[0]?.trim() ?? "");
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await expect(option("Terminal")).toBeVisible();
    const offered = await names();
    await page.keyboard.press("Escape");
    await expect(items).toHaveCount(0);

    // A right-click opens the menu without switching to the project, and choosing goes there.
    await project("Second project").click({ button: "right" });
    await expect(option("Rename project")).toBeVisible();
    await expect(option("Close project")).toBeVisible();
    await expect(heading("First project")).toBeAttached();
    const own = await names();
    await option("New tab").click();
    await expect(option("Terminal")).toBeVisible();
    expect((await names()).filter((name) => !own.includes(name))).toEqual(offered);
    await page.screenshot({ path: test.info().outputPath("right-click.png") });
    await option("Terminal").click();
    await expect(heading("Second project")).toBeAttached();
    await expect(tabs).toHaveCount(2);

    // The "…" holds the same menu.
    await project("First project").hover();
    await page.getByRole("button", { name: "Actions for First project", exact: true }).click();
    expect(await names()).toEqual(own);
    await option("New tab").click();
    await option("New chat").click();
    await expect(heading("First project")).toBeAttached();
    await expect(tabs).toHaveCount(2);

    // Resuming lists the chats of the project that was pressed.
    await project("Second project").click({ button: "right" });
    await option("New tab").click();
    await option("Resume a chat").click();
    await expect(page.getByRole("dialog", { name: "Resume a chat" })).toBeVisible();
    await page.keyboard.press("Escape");

    // Renaming from the right-click menu leaves the cursor in the name.
    await project("Second project").click({ button: "right" });
    await option("Rename project").click();
    await expect(page.getByRole("textbox", { name: "Project name", exact: true })).toBeFocused();
  } finally {
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  }
});
