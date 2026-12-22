// One scenario per clip a What's new card can name. Each sets the app up with fixture data
// (nothing filmed), says which part of the window to film, and then plays the change once, the
// way a person would. A change that cannot be seen (a request saved, a load that was already
// quick) has no scenario: its card goes without a clip rather than with a staged one.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";

import { signedIn } from "../../e2e/signed-in.ts";
import { seedProject } from "../../e2e/support/projects.ts";
import { expect } from "@playwright/test";

export interface Scenario {
  /** The window's size in CSS pixels; 16:10, and small, since the frame is 512 wide. */
  viewport?: { width: number; height: number };
  /** Gets the window ready and returns what to film around and the change to play. */
  setup: (page: Page) => Promise<{ around: Locator[]; act: () => Promise<void> }>;
}

const greeting = `import { formatDistance } from "./time";

export interface Visitor {
  name: string;
  lastSeen: Date;
}

/** Greets a visitor by name, and says how long it has been. */
export function greet(visitor: Visitor, now = new Date()): string {
  const since = formatDistance(visitor.lastSeen, now);
  return \`Welcome back, \${visitor.name}. Last here \${since} ago.\`;
}
`;

export const SCENARIOS: Record<string, Scenario> = {
  // 0.20.21, Faster first file open: the first source file opens straight into the editor.
  "faster-file-open": {
    viewport: { width: 880, height: 550 },
    async setup(page) {
      const root = mkdtempSync(join(tmpdir(), "whats-new-files-"));
      mkdirSync(join(root, "src"));
      writeFileSync(join(root, "src", "greeting.ts"), greeting);
      writeFileSync(join(root, "src", "time.ts"), 'export const formatDistance = () => "";\n');
      writeFileSync(join(root, "README.md"), "# Greeter\n");
      await signedIn(page);
      await page.goto("/");
      await seedProject(page, "Greeter", root);
      await expect(page.getByRole("heading", { name: "Greeter", exact: true })).toBeVisible();
      // Just the editor and Files, so the clip is about the file and not the window.
      await page.getByRole("button", { name: "Collapse sidebar" }).click();
      await page.getByRole("button", { name: "Toggle project files" }).click();
      const tree = page.getByRole("complementary", { name: "Project files" });
      await tree.getByRole("treeitem", { name: "src", exact: true }).click();
      const file = tree.getByRole("treeitem", { name: "greeting.ts", exact: true });
      await file.waitFor();
      return {
        around: [page.locator("body")],
        act: async () => {
          await file.click();
          await expect(
            page.getByRole("textbox", { name: "Code editor: src/greeting.ts" }),
          ).toBeVisible();
        },
      };
    },
  },
};
