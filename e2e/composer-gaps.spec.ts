import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { composerGaps } from "../apps/desktop/src/components/ui/composer-gaps.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

test("the composer's inner gaps look even, empty and with a draft", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-composer-gaps-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Composer gaps", directory, { initialPane: "default" });
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    const form = page.locator("form.agent-composer-form");
    for (const draft of ["", "Tidy the release notes"]) {
      await composer.fill(draft);
      const gaps = await form.evaluate(composerGaps);
      const sides = [gaps.top, gaps.text, gaps.glyph, gaps.right, gaps.bottom];
      for (const side of sides) expect(Math.abs(side - 16)).toBeLessThanOrEqual(1);
      expect(Math.max(...sides) - Math.min(...sides)).toBeLessThanOrEqual(1);
      expect([gaps.between, gaps.height]).toEqual([8, 77]);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
