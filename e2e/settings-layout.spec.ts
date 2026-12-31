import { test, expect, signedIn } from "./signed-in.ts";
import { openSettingsPage } from "./support/settings-pages.ts";

/**
 * Every Settings page has one layout: content starts 24 from the top, a heading (or its helper line)
 * is 12 above its block, and a block is 32 above the next heading. All blocks share both edges.
 */
test("every Settings page keeps the same blocks and spacing", async ({ page }) => {
  await signedIn(page);
  await page.goto("/");
  const edges = new Set<string>();
  for (const name of [
    "Appearance",
    "Notifications",
    "Keyboard shortcuts",
    "Agent accounts",
    "Plugins",
    "Connected tools (MCP)",
    "Concors account",
    "About Concors",
  ]) {
    await openSettingsPage(page, name);
    await expect(page.locator("main [data-settings-card]").first()).toBeVisible();
    // Lists that load after the page opens move what is below them, so measure until it holds.
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const main = document.querySelector("main");
            if (!main) return ["no page"];
            const top = main.getBoundingClientRect().top - main.scrollTop;
            const visible = (el: Element) => el.getClientRects().length > 0;
            const wrong: string[] = [];
            const headings = [...main.querySelectorAll("h2, h3")].filter(
              (h) => visible(h) && !h.matches(".sr-only") && !h.closest("[data-settings-card]"),
            );
            const blocks = [...main.querySelectorAll("[data-settings-card]")].filter(visible);
            const starts = [...headings, ...blocks].map((el) => el.getBoundingClientRect().top);
            const first = Math.round(Math.min(...starts) - top);
            if (first !== 24) wrong.push(`starts at ${first}`);
            for (const heading of headings) {
              const row = heading.parentElement?.parentElement;
              const next = row?.nextElementSibling;
              if (!row || !next) continue;
              // The colour theme tiles sit in the gap by the width of their hover fill.
              const block = heading.textContent === "Color theme" ? null : next;
              const gap =
                block && block.getBoundingClientRect().top - row.getBoundingClientRect().bottom;
              if (gap !== null && Math.round(gap) !== 12)
                wrong.push(`${heading.textContent}: ${gap} above its block`);
              const section = heading.closest("section");
              const before = section?.previousElementSibling;
              if (!section || !before || !visible(before) || before.matches(".sr-only")) continue;
              const space =
                section.getBoundingClientRect().top - before.getBoundingClientRect().bottom;
              if (Math.round(space) !== 32)
                wrong.push(`${heading.textContent}: ${space} below the last block`);
            }
            return wrong;
          }),
        { message: name },
      )
      .toEqual([]);
    for (const block of await page.locator("main [data-settings-card]:visible").all()) {
      const box = await block.boundingBox();
      if (box) edges.add(`${Math.round(box.x)} ${Math.round(box.width)}`);
    }
  }
  expect([...edges]).toHaveLength(1);
});
