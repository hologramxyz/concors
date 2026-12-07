import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";

test("a new chat takes typing at once and sends once its agent is ready", async ({ page }) => {
  // The fixture agent takes 3 seconds to start in a folder with this name.
  const directory = await mkdtemp(join(tmpdir(), "concors-slow-start-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Slow start", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    const composer = page.getByRole("textbox", { name: /^Message / }).first();
    await expect(composer).toBeEnabled({ timeout: 1500 });
    await composer.fill("typed while starting");
    await composer.press("Enter");
    await expect(
      page.getByRole("status").filter({ hasText: /^Sending once .+ is ready…$/ }),
    ).toBeVisible();
    await expect(page.getByRole("log")).toContainText("typed while starting", { timeout: 10_000 });
    await expect(page.getByRole("log")).toContainText("Hello from");
    await expect(composer).toHaveValue("");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
