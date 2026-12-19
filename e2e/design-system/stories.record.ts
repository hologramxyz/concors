import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

/**
 * Every Storybook story in light and dark, as screenshots in screens/design-system/components/.
 * Reads the story list from the running Storybook (stories.config.ts starts it). DS_SHOTS
 * (relative to the repo) changes the folder; DS_STORIES, a comma-separated list of story id
 * prefixes, takes only those stories.
 */
const shots = join(
  import.meta.dirname,
  "../..",
  process.env["DS_SHOTS"] ?? "screens/design-system/components",
);
const only = process.env["DS_STORIES"]?.split(",").filter(Boolean);

test("every story, light and dark", async ({ page, request, baseURL }) => {
  test.setTimeout(15 * 60_000);
  mkdirSync(shots, { recursive: true });
  const index = (await (await request.get(`${baseURL}/index.json`)).json()) as {
    entries: Record<string, { id: string; type: string }>;
  };
  const stories = Object.values(index.entries).filter(
    (entry) =>
      entry.type === "story" && (!only || only.some((prefix) => entry.id.startsWith(prefix))),
  );
  expect(stories.length).toBeGreaterThan(0);
  for (const theme of ["light", "dark"] as const)
    for (const story of stories) {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto(`/iframe.html?id=${story.id}&viewMode=story&globals=theme:${theme}`);
      await page.locator("#storybook-root").waitFor({ state: "attached" });
      // Let play functions, portals and enter animations settle.
      await page.waitForTimeout(900);
      await page.screenshot({ path: join(shots, `${story.id}-${theme}.png`), fullPage: true });
    }
});
