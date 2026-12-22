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
import type { Box, Edit } from "./recorder.ts";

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
  setup: (page: Page) => Promise<{
    around: Locator[] | Box;
    act: (mark: (name: string) => void) => Promise<void>;
    edit?: Edit;
  }>;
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
  // role under it. Only the board's centre column is filmed, from the character to the roles,
  // centred on a field of its own colour. The look follows every keystroke, so it is held while
  // the name is typed and fades once to the look the whole name gives.
  "bot-from-character": {
    viewport: { width: 1280, height: 800 },
    lead: 400,
    hold: 950,
    async setup(page) {
      const button = await openBot(page);
      const dialog = page.getByRole("dialog", { name: "New bot" });
      await button("New bot").click();
      const field = dialog.getByLabel("Bot name");
      const designer = dialog.getByRole("button", { name: "Designer", exact: true });
      await field.fill("designer");
      await expect(designer).toHaveAttribute("aria-pressed", "true");
      await page.waitForTimeout(800);
      const parts = await field.evaluate((input) => {
        const rect = (element: Element | null | undefined) => {
          const r = element?.getBoundingClientRect();
          return r && { x: r.x, y: r.y, width: r.width, height: r.height };
        };
        let column: Element | null = input;
        while (column && !column.querySelector("canvas")) column = column.parentElement;
        const form = input.closest("form");
        const create = [...(form?.querySelectorAll("button") ?? [])].find(
          (b) => b.textContent?.trim() === "Create bot",
        );
        return {
          column: rect(column),
          canvas: rect(column?.querySelector("canvas")),
          roles: rect(form?.querySelector('[aria-label="Roles"]')),
          create: rect(create),
        };
      });
      const { column, canvas, roles, create } = parts;
      const name = await field.boundingBox();
      if (!column || !canvas || !roles || !create || !name)
        throw new Error("The board has changed");
      // The roles' gap to Create bot sets the padding, so no part of the button shows. The
      // character's drawing starts about a fifth of the way into its canvas, so the same padding
      // sits above it.
      const pad = Math.min(16, create.y - (roles.y + roles.height) - 2);
      const top = canvas.y + canvas.height * 0.19 - pad;
      // Just inside the column, so its own edge does not show as a line beside the padding.
      const box = {
        x: column.x + 2,
        y: top,
        width: column.width - 4,
        height: roles.y + roles.height + pad - top,
      };
      // The character's canvas, held while the name changes under it.
      const character = {
        x: canvas.x - box.x,
        y: Math.max(0, canvas.y - box.y),
        width: canvas.width,
        height: Math.min(canvas.height, roles.y - box.y - 50),
      };
      return {
        around: box,
        edit: {
          pad: true,
          // The board takes about a second and a half to rebuild the empty name's character: that
          // wait is cut, and the whole column fades across it, name, roles and character at once.
          cut: { from: "clearing", to: "cleared" },
          freeze: [
            {
              box: { x: 0, y: 0, width: box.width, height: box.height },
              from: "clearing",
              to: "clearing",
            },
            {
              box: character,
              from: "typing",
              to: "settled",
              // The name is painted later than the character: the hold ends when both are done.
              watch: {
                x: name.x - box.x,
                y: name.y - box.y,
                width: name.width,
                height: name.height,
              },
            },
          ],
        },
        act: async (mark) => {
          // Each change rebuilds the character, which holds up painting: every step waits until
          // the page has drawn it, so the marks match what the frames show.
          const painted = () =>
            page.evaluate(
              () =>
                new Promise<void>((done) =>
                  requestAnimationFrame(() => requestAnimationFrame(() => done())),
                ),
            );
          mark("clearing");
          await field.selectText();
          await page.keyboard.press("Backspace");
          await painted();
          // The board builds the new body in steps, about a second and a half; the cut leaves them out.
          await page.waitForTimeout(1600);
          await painted();
          mark("cleared");
          await page.waitForTimeout(300);
          await painted();
          mark("typing");
          for (const letter of "designer") {
            const at = Date.now();
            await page.keyboard.type(letter);
            await painted();
            await page.waitForTimeout(Math.max(0, 170 - (Date.now() - at)));
          }
          await expect(designer).toHaveAttribute("aria-pressed", "true");
          await page.waitForTimeout(300);
          await painted();
          mark("typed");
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
          // A short page that needs no fixture, so nothing on it runs past the window's edge.
          await nav.getByRole("button", { name: "About", exact: true }).click();
          await expect(loaded).toHaveCount(0);
          await page.waitForTimeout(700);
          await plugins.click();
          await expect(loaded).toContainText("acme");
        },
      };
    },
  },
};
