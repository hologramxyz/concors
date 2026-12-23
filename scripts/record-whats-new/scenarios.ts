// One scenario per clip a What's new card can name. Each sets the app up with fixture data
// (nothing filmed), says which part of the window to film, and then plays the change once, the
// way a person would. A change nobody can see gets a still instead (see README.md). A change whose
// flow ends on another screen can be a scene (scene/): the app's own parts in one view, drawn
// frame by frame. Each clip starts where it ends, so it loops without a jump and its first frame,
// the still that reduced motion shows, is the change itself.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";

import { signedIn } from "../../e2e/signed-in.ts";
import { seedProject } from "../../e2e/support/projects.ts";
import type { Box, Edit } from "./recorder.ts";

/** One continuous take: what to film around, and the change to play. */
export interface Shot {
  around: Locator[] | Box;
  /** The device scale this shot is filmed at, when the shot sets one other than the scenario's. */
  scale?: number;
  act: (mark: (name: string) => void) => Promise<void>;
  edit?: Edit;
  /** The scenario's own, for this shot. */
  lead?: number;
  hold?: number;
}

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
  /** The device scale to film at, 2 unless a small part must fill the frame sharply. */
  scale?: number;
  /**
   * A recording scene (scene/) to draw frame by frame instead of filming the app: for a change
   * whose real flow ends on another screen, told in one view with the app's own parts.
   */
  scene?: string;
  /** How long the clip holds before and after the change, in milliseconds. */
  lead?: number;
  hold?: number;
  /**
   * Gets the window ready and returns one shot, or several in the order they play, each got
   * ready once the one before it is filmed. Shots cross over `fade` seconds; the clip opens
   * `open` seconds before the last one ends (see `finish`), so the last shows the result.
   */
  setup?: (
    page: Page,
  ) => Promise<Shot | { shots: (() => Promise<Shot>)[]; fade?: number; open?: number }>;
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

/**
 * The window, 16:10, up to its content panel's edge on the sides named: the strip of the window's
 * background between the panel and the window's edge would read as a border round the picture.
 * It keeps to those edges and gives up what lies beyond the others.
 */
async function toPanel(page: Page, sides: { left?: boolean; right?: boolean; bottom?: boolean }) {
  const panel = await page.locator("[data-content-panel]").first().boundingBox();
  const view = page.viewportSize();
  if (!panel || !view) throw new Error("No content panel");
  const left = sides.left ? panel.x : 0;
  const right = sides.right ? panel.x + panel.width : view.width;
  const bottom = sides.bottom ? panel.y + panel.height : view.height;
  const width = Math.min(right - left, bottom * 1.6);
  const height = width / 1.6;
  return {
    x: sides.left ? left : right - width,
    y: sides.bottom ? bottom - height : 0,
    width,
    height,
  };
}

export const SCENARIOS: Record<string, Scenario> = {
  // 0.20.21, Make a bot from its character. The real flow ends on another screen (the new bot's
  // settings, where its role shows), so it is one scene of the app's own parts instead: the name
  // typed, the character changing once, and the name and role it gives.
  "bot-from-character": {
    scene: "bot-from-character",
    // The frame's size at 4x: the scene is laid out in its 256 by 160 CSS pixels.
    viewport: { width: 256, height: 160 },
    scale: 4,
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
        // The window's background shows only left of the editor's panel.
        around: await toPanel(page, { left: true }),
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
        // The window's background shows only right of and below the page's panel.
        around: await toPanel(page, { right: true, bottom: true }),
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
