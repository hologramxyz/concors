import { createLocalBot } from "./support/bot-dock";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";
import { inkGaps } from "./support/composer.ts";

// The gaps are read off the pixels of a screenshot.
test.use({ deviceScaleFactor: 2 });

async function expectEven(page: Page, form: Locator, where: string) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await expect(async () => {
      const gaps = await inkGaps(form);
      const sides = [gaps.top, gaps.text, gaps.glyph, gaps.bottom];
      const read = `${where}, ${colorScheme}: ${JSON.stringify(gaps)}`;
      expect(Math.max(...sides) - Math.min(...sides), read).toBeLessThanOrEqual(1);
      expect(gaps.between, read).toBeGreaterThanOrEqual(8);
      expect(gaps.height, read).toBe(99);
      // The send button's circle sits round the corner: as far from the right as from the bottom.
      expect(Math.abs(gaps.sendRight - gaps.sendBottom), read).toBeLessThanOrEqual(0.5);
    }).toPass({ timeout: 10_000 });
  }
}

test("an agent chat's composer has even gaps to its ink, before and after a message", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-composer-gaps-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Composer gaps", directory, { initialPane: "default" });
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    const form = page.locator("form.agent-composer-form");
    await expectEven(page, form, "start screen");
    // An M, as "Message" has: a T or a J hangs half a pixel nearer the edge by its own shape.
    await composer.fill("Make the release notes shorter");
    await expectEven(page, form, "with a draft");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(composer).toHaveValue("");
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
    await expectEven(page, form, "agent chat");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("an empty composer is two lines tall, and one in a pane too short for that", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-composer-height-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Composer height", directory, { initialPane: "default" });
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    const form = page.locator("form.agent-composer-form");
    const height = () => form.evaluate((element) => element.getBoundingClientRect().height);
    const room = () =>
      page
        .locator(".agent-conversation")
        .evaluate((element) => element.getBoundingClientRect().height);
    // Two lines fit as they are; the third is what grows it.
    for (const [draft, tall] of [
      ["", 99],
      ["one\ntwo", 99],
      ["one\ntwo\nthree", 111],
    ] as const) {
      await composer.fill(draft);
      await expect.poll(height).toBe(tall);
    }
    await composer.fill("");
    // However narrow the pane, the height is the same.
    await page.setViewportSize({ width: 560, height: 850 });
    await expect.poll(height).toBe(99);
    // A wide window moves the pane's header into the title bar, which leaves the chat more room.
    await page.setViewportSize({ width: 1360, height: 850 });
    await expect(
      page.getByRole("main").getByRole("button", { name: "Pane actions", exact: true }),
    ).toHaveCount(0);
    // CSS compares fractional container heights. Integer viewports must put the
    // pane at or just below each target, even with a fractional title bar.
    const rest = Math.floor(850 - (await room()));
    for (const [space, tall] of [
      [349, 99],
      [348, 71],
      [200, 71],
    ] as const) {
      await page.setViewportSize({ width: 1360, height: rest + space });
      await expect.poll(async () => Math.ceil(await room())).toBe(space);
      await expect.poll(height).toBe(tall);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a personal bot's composer has even gaps to its ink", async ({ page }) => {
  test.setTimeout(60_000);
  await signedIn(page);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await createLocalBot(page, "Reviewer");
  await expect(page.getByPlaceholder("Message @reviewer")).toBeEnabled();
  await expectEven(page, page.locator("form[data-team-composer]"), "personal bot");
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expect(button("reviewer")).toHaveCount(0);
});
