// One scenario per clip a What's new card can name. Each sets the app up with fixture data
// (nothing filmed), says which part of the window to film, and then plays the change once, the
// way a person would. A change nobody can see gets a still instead (see README.md), never a
// staged clip. Each clip starts where it ends, so it loops without a jump and its first frame,
// the still that reduced motion shows, is the change itself.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";

import { signedIn } from "../../e2e/signed-in.ts";
import { seedProject } from "../../e2e/support/projects.ts";
import { openBot } from "../../e2e/support/team-bot.ts";
import type { Box } from "./recorder.ts";

export interface Scenario {
  /** The window's size in CSS pixels, 16:10. */
  viewport?: { width: number; height: number };
  /**
   * Draws the whole app this much larger, as the browser's zoom does, so a part of it is legible
   * in the 512-pixel frame while the layout stays the one this window size gets. A full-height view
   * then runs past the window's foot, which keeps its height in `vh`: the clip shows its top, so
   * use it where the change is at the top, and a smaller window where it is not.
   */
  zoom?: number;
  /** How long the clip holds before and after the change, in milliseconds. */
  lead?: number;
  hold?: number;
  /** Gets the window ready and returns what to film around and the change to play. */
  setup: (page: Page) => Promise<{ around: Locator[] | Box; act: () => Promise<void> }>;
}

/** Short lines, so the code fits the editor at the zoom the clip is filmed at. */
const greeting = `import { since } from "./time";

export interface Visitor {
  name: string;
  seen: Date;
}

/** Greets a visitor by name. */
export function greet(v: Visitor) {
  const ago = since(v.seen);
  return \`Hi \${v.name}, \${ago} ago\`;
}
`;

async function openSettings(page: Page) {
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  return page.getByRole("navigation", { name: "Settings" });
}

export const SCENARIOS: Record<string, Scenario> = {
  // 0.20.21, Make a bot from its character. Filmed from that release (WHATS_NEW_APP): New bot
  // opened the character board, and the name chose the look and, for "designer", the Designer
  // role under it. The role and responsibilities stay folded: their fields show a fixed example
  // until the bot is made, which would say the wrong thing here.
  "bot-from-character": {
    viewport: { width: 1280, height: 800 },
    lead: 500,
    hold: 1600,
    async setup(page) {
      const button = await openBot(page);
      const dialog = page.getByRole("dialog", { name: "New bot" });
      await button("New bot").click();
      const field = dialog.getByLabel("Bot name");
      const designer = dialog.getByRole("button", { name: "Designer", exact: true });
      await field.fill("designer");
      await expect(designer).toHaveAttribute("aria-pressed", "true");
      const name = await field.boundingBox();
      const chips = await dialog.getByRole("button", { name: "Writer", exact: true }).boundingBox();
      if (!name || !chips) throw new Error("New bot did not show its name");
      // The character above the name, the name, and the roles under it.
      const top = name.y - 380;
      const box = {
        x: name.x - 40,
        y: top,
        width: name.width + 80,
        height: chips.y + chips.height + 24 - top,
      };
      return {
        around: box,
        act: async () => {
          await field.selectText();
          await page.keyboard.press("Backspace");
          await page.waitForTimeout(700);
          await field.pressSequentially("designer", { delay: 90 });
          await expect(designer).toHaveAttribute("aria-pressed", "true");
        },
      };
    },
  },
  // 0.20.21, Faster first file open: the first source file opens straight into the editor.
  "faster-file-open": {
    // Wide enough for Files to stay docked beside the editor, drawn larger to be legible.
    viewport: { width: 1024, height: 640 },
    zoom: 1.6,
    lead: 900,
    hold: 1800,
    async setup(page) {
      const root = mkdtempSync(join(tmpdir(), "whats-new-files-"));
      mkdirSync(join(root, "src"));
      writeFileSync(join(root, "src", "greeting.ts"), greeting);
      writeFileSync(join(root, "src", "time.ts"), 'export const since = () => "";\n');
      writeFileSync(join(root, "README.md"), "# Greeter\n");
      await page.addInitScript(() => localStorage.setItem("concors.files.sidebar-width", "240"));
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
      const editor = page.getByRole("textbox", { name: "Code editor: src/greeting.ts" });
      await file.click();
      await expect(editor).toBeVisible();
      return {
        around: [page.locator("body")],
        act: async () => {
          await page.getByRole("button", { name: "Close src/greeting.ts file" }).click();
          await expect(editor).toHaveCount(0);
          await page.waitForTimeout(700);
          await file.click();
          await expect(editor).toBeVisible();
        },
      };
    },
  },
  // 0.20.21, Faster Plugins settings: the page is whole as soon as it opens.
  "plugins-settings": {
    // Its full-height layout overflows under zoom, so a small window instead.
    viewport: { width: 800, height: 500 },
    lead: 900,
    hold: 2000,
    async setup(page) {
      await signedIn(page);
      await page.goto("/");
      const nav = await openSettings(page);
      const plugins = nav.getByRole("button", { name: "Plugins", exact: true });
      const loaded = page.getByRole("region", { name: "Claude Code plugins" });
      await plugins.click();
      await expect(loaded).toContainText("acme");
      return {
        around: [page.locator("body")],
        act: async () => {
          await nav.getByRole("button", { name: "MCP servers", exact: true }).click();
          await expect(loaded).toHaveCount(0);
          await page.waitForTimeout(700);
          await plugins.click();
          await expect(loaded).toContainText("acme");
        },
      };
    },
  },
};
