import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

const box = async (target: Locator) => {
  const found = await target.boundingBox();
  if (!found) throw new Error("not on screen");
  return found;
};

test("a reply shows its pull request as a pill, its table without a grid, and what the turn changed", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-reply-look-"));
  try {
    await page.setViewportSize({ width: 1360, height: 850 });
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Checkout", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("primitive-rich-reply");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const log = page.getByRole("log");

    const pill = log.getByRole("link", {
      name: "Pull request concors #512: Round order totals once",
      exact: true,
    });
    await expect(pill).toBeVisible();
    await expect(pill).toHaveAttribute("href", "https://github.com/hologramxyz/concors/pull/512");
    // The pill sits on its line: no taller than the words beside it.
    const line = await box(pill.locator("xpath=.."));
    expect((await box(pill)).height).toBeLessThanOrEqual(line.height);

    // Your message is as wide as its words, and ends where the reply does.
    const mine = await box(
      log.getByRole("article").filter({ hasText: "primitive-rich-reply" }).first(),
    );
    const reply = await box(log.locator("pre").first());
    expect(mine.width).toBeLessThan(reply.width / 2);
    expect(Math.abs(mine.x + mine.width - (reply.x + reply.width))).toBeLessThanOrEqual(1);

    // Rows keep their line; columns are set apart by space, and amounts line up on the right.
    const cell = log.getByRole("cell", { name: "$19.99", exact: true });
    await expect(cell).toHaveCSS("border-right-width", "0px");
    await expect(cell).toHaveCSS("text-align", "right");

    const files = log.getByRole("list", { name: "Files changed", exact: true });
    await expect(files.getByRole("listitem")).toHaveText(["money.ts+1−1", "money.test.ts+2"]);
    await expect(log.locator("time")).toHaveText(/^\d{1,2}:\d{2}/);

    const code = log.locator("pre").first();
    const wrap = log.getByRole("button", { name: "Wrap long lines", exact: true });
    await expect(wrap).toHaveAttribute("aria-pressed", "false");
    const before = (await box(code)).height;
    await page.setViewportSize({ width: 1000, height: 850 });
    await wrap.click();
    await expect(wrap).toHaveAttribute("aria-pressed", "true");
    expect((await box(code)).height).toBeGreaterThan(before);
    await wrap.click();
    await page.setViewportSize({ width: 1360, height: 850 });

    if (process.env["CONCORS_SCREENS"]) {
      await page.screenshot({ path: "screens/reply-look-light.png" });
      await page.emulateMedia({ colorScheme: "dark" });
      await expect(page.locator("html")).toHaveClass(/dark/);
      await page.screenshot({ path: "screens/reply-look-dark.png" });
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
