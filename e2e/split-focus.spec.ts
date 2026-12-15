import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

for (const [profile, input] of [
  ["New chat", "Message Codex"],
  ["Terminal", "Terminal input"],
] as const)
  test(`splitting a ${profile === "Terminal" ? "terminal" : "chat"} from its pane menu moves the focus to the new pane`, async ({
    page,
  }) => {
    const directory = await mkdtemp(join(tmpdir(), "concors-split-focus-"));
    try {
      await signedIn(page);
      await page.goto("/");
      await seedProject(page, "Split focus", directory);
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name: profile, exact: true }).click();
      if (profile === "New chat") await chooseProvider(page);
      const panes = page.locator("[data-pane-id]").filter({ visible: true });
      await expect(panes.first().getByRole("textbox", { name: input })).toBeEnabled();
      const first = await panes.first().getAttribute("data-pane-id");
      for (const [item, count] of [
        ["Split horizontally", 2],
        ["Split vertically", 3],
      ] as const) {
        await page
          .locator(`[data-pane-id="${first}"]`)
          .getByRole("button", { name: "Pane actions", exact: true })
          .click();
        await page.getByRole("menuitem", { name: item, exact: true }).click();
        await expect(panes).toHaveCount(count);
        await expect(page.getByRole("menu")).toHaveCount(0);
        // The split from the first pane puts the new one right after it.
        await expect(panes.nth(1).getByRole("textbox", { name: input })).toBeFocused();
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
