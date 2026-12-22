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
  /** How long the clip holds before and after the change, in milliseconds. */
  lead?: number;
  hold?: number;
  /**
   * Gets the window ready and returns one shot, or several in the order they play, each got
   * ready once the one before it is filmed. Shots cross over `fade` seconds; the clip opens
   * `open` seconds before the last one ends (see `finish`), so the last shows the result.
   */
  setup: (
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
 * The 16:10 box around `parts` with `pad` below them and `above` over them, centred in `within`.
 * Fails if that runs past `within`, so the frame never shows a cut-off edge.
 */
async function padded(parts: Locator[], within: Locator, pad: number, above = pad): Promise<Box> {
  const boxes: Box[] = [];
  for (const part of parts) {
    const box = await part.boundingBox();
    if (!box) throw new Error(`Not visible: ${part.toString()}`);
    boxes.push(box);
  }
  const outer = await within.boundingBox();
  if (!outer) throw new Error(`Not visible: ${within.toString()}`);
  const top = Math.min(...boxes.map((b) => b.y)) - above;
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + pad;
  const height = bottom - top;
  const width = height * 1.6;
  const x = outer.x + (outer.width - width) / 2;
  if (width > outer.width || top < outer.y || bottom > outer.y + outer.height)
    throw new Error(`The frame runs past ${within.toString()}`);
  return { x, y: top, width, height };
}

export const SCENARIOS: Record<string, Scenario> = {
  // 0.20.21, Make a bot from its character. Filmed from that release (WHATS_NEW_APP), in two
  // shots. The name typed on the character board, with the roles under it: "designer" picks
  // the Designer role. Then the bot that makes, in its settings: its face, its name and the role
  // the name gave it. The look follows every keystroke, so the character is held while the name
  // is typed and changes once, when it is whole. Both shots draw the character at one size.
  "bot-from-character": {
    viewport: { width: 1280, height: 800 },
    // The settings' face is small: four times over, it fills the frame without blurring.
    scale: 4,
    async setup(page) {
      const user = "e2e-user";
      const button = await openBot(page);
      // The fixture team has no way to add a bot: this one keeps the bot New bot sends, and a
      // direct message with it, as the control plane would.
      let made: Record<string, unknown> | undefined;
      await page.route("**/api/v1/team/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (request.method() === "POST" && path.endsWith("/commands")) {
          const body = request.postDataJSON();
          if (body.kind === "bot") {
            made = body;
            return route.fulfill({ json: { id: "designer" } });
          }
          if (body.kind === "room" && body.type === "dm")
            return route.fulfill({ json: { id: "designer-dm" } });
        }
        if (made && request.method() === "GET" && path.endsWith("/pilot")) {
          return route.fulfill({
            json: {
              members: [
                { id: user, name: "Pilot member" },
                { id: "other", name: "Maya" },
              ],
              rooms: [
                { id: "chat", name: "chief", kind: "dm", people: [user], bots: ["chief"] },
                {
                  id: "designer-dm",
                  name: "designer",
                  kind: "dm",
                  people: [user],
                  bots: ["designer"],
                },
              ],
              bots: [
                {
                  id: "chief",
                  name: "chief",
                  role: "",
                  instructions: "Coordinate QA",
                  appearance: null,
                  owner: user,
                  model: made["model"],
                  sharedWith: [],
                  canDm: true,
                },
                {
                  id: "designer",
                  name: made["name"],
                  role: made["role"],
                  instructions: made["instructions"],
                  appearance: made["appearance"] ?? null,
                  owner: user,
                  model: made["model"],
                  sharedWith: [],
                  canDm: true,
                },
              ],
              tasks: [],
              pulls: [],
              artifacts: [],
            },
          });
        }
        return route.fallback();
      });
      const dialog = page.getByRole("dialog", { name: "New bot" });
      const field = dialog.getByLabel("Bot name");
      const designer = dialog.getByRole("button", { name: "Designer", exact: true });
      const create = dialog.getByRole("button", { name: "Create bot", exact: true });
      // Each change rebuilds the character, which holds up painting: every step waits until the
      // page has drawn it, so the marks match what the frames show.
      const painted = () =>
        page.evaluate(
          () =>
            new Promise<void>((done) =>
              requestAnimationFrame(() => requestAnimationFrame(() => done())),
            ),
        );
      // The two shots' device scales (see Shot.scale): the board at its natural size needs no more
      // than 2x, and a large picture at 4x is slow to capture, which makes the typing stutter.
      const cdp = await page.context().newCDPSession(page);
      const scaled = (scale: number) =>
        cdp.send("Emulation.setDeviceMetricsOverride", {
          width: 1280,
          height: 800,
          deviceScaleFactor: scale,
          mobile: false,
        });
      const board = async (): Promise<Shot> => {
        await scaled(2);
        await button("New bot").click();
        await expect(field).toBeVisible();
        // The empty name's character takes a moment to build.
        await page.waitForTimeout(1600);
        const canvas = await dialog.locator("canvas").first().boundingBox();
        const name = await field.boundingBox();
        const submit = await create.boundingBox();
        if (!canvas || !name || !submit) throw new Error("The board has changed");
        const designerChip = await designer.boundingBox();
        if (!designerChip) throw new Error("The board has changed");
        // At the scale of the second shot, where the 72-pixel face sits in a frame about 130
        // pixels tall: the character is as large in both, and nothing is cropped. The character
        // whole, then the name and the roles, centred with one even space above, between and
        // below. Create bot sits too near the board's foot for a space under it, so the frame
        // stops just above it. The board centres its character in the space above the name, which
        // leaves more between them than that: the rest is closed. Beyond the board's middle the
        // field is its own colour.
        const frame = (canvas.height * 130) / 72;
        // The character's drawing spans about a fifth to four fifths of its canvas.
        const head = canvas.y + canvas.height * 0.2;
        const feet = canvas.y + canvas.height * 0.8;
        const edge = 6;
        const roles = designerChip.y + designerChip.height + edge;
        if (roles > submit.y - 2) throw new Error("The board has changed");
        // The field's own space, added above and below the filmed part, is one space less its edge.
        const space = (frame - (feet - head) - (roles - name.y) + edge) / 3;
        if (space < 24) throw new Error("The board does not fit the frame");
        const top = head - edge;
        const side = 24;
        const box = { x: name.x - side, y: top, width: name.width + 2 * side, height: roles - top };
        const character = feet + space - top;
        return {
          around: box,
          scale: 2,
          // Filmed from a little earlier, for the held character's picture.
          lead: 600,
          hold: 0,
          edit: {
            trim: "start",
            cut: { from: "typed", to: "built" },
            close: { y: character, height: name.y - (feet + space) },
            pad: { height: frame },
            freeze: [
              {
                // The character, held at the empty name's look while the name is typed (the look
                // follows every letter), then faded once to the look the whole name gives, the
                // one the new bot has.
                box: { x: 0, y: 0, width: box.width, height: character },
                from: "start",
                to: "settled",
                // The name is painted later than the character: the hold ends when both are done.
                watch: { x: side, y: name.y - top, width: name.width, height: name.height },
              },
            ],
          },
          act: async (mark) => {
            mark("start");
            await page.waitForTimeout(150);
            await painted();
            // One letter every 110 milliseconds from the first, however long each takes to draw.
            const first = Date.now();
            for (const [i, letter] of [..."designer"].entries()) {
              await page.waitForTimeout(Math.max(0, first + i * 110 - Date.now()));
              await page.keyboard.type(letter);
            }
            await expect(designer).toHaveAttribute("aria-pressed", "true");
            await painted();
            mark("typed");
            // The board takes a second or two to build the new look; the cut leaves that out.
            await page.waitForTimeout(2200);
            await painted();
            mark("built");
            // Time for the new look to fade in and be seen. Create bot is out of the frame, so
            // the shot ends before it is pressed: pressing dims the form for no reason it shows.
            await page.waitForTimeout(900);
            mark("seen");
          },
        };
      };
      const result = async (): Promise<Shot> => {
        await create.click();
        await scaled(4);
        await expect(page.getByRole("heading", { name: "designer", exact: true })).toBeVisible({
          timeout: 10_000,
        });
        await button("Bot settings").click();
        const general = page.getByRole("tabpanel", { name: "General" });
        const name = general.getByRole("heading", { name: "@designer", exact: true });
        await expect(name).toBeVisible();
        // The card at the top of General: the face, the name and the role, one above another.
        const card = name.locator("xpath=..");
        const face = name.locator("xpath=preceding-sibling::*[1]");
        const role = name.locator("xpath=following-sibling::p[1]");
        await expect(role).toHaveText(String(made?.["role"] ?? ""));
        // As much padding as the gap above Edit bot allows, less its outline, so no part of the
        // buttons shows.
        const [said, edit] = await Promise.all([
          role.boundingBox(),
          card.getByRole("button", { name: "Edit bot" }).boundingBox(),
        ]);
        if (!said || !edit) throw new Error("The settings have changed");
        const pad = Math.min(14, edit.y - (said.y + said.height) - 4);
        // A line of text has room above and below its letters, and the face has none: the top
        // gets that much more, so the space looks even.
        const box = await padded([face, name, role], card, pad, pad + 10);
        const look = await face.boundingBox();
        if (!look) throw new Error("The settings have changed");
        return {
          around: box,
          // Filmed from a little earlier, for the held face's picture.
          lead: 600,
          hold: 0,
          edit: {
            trim: "result",
            // The face, held still: it blinks now and then, which a short loop shows as a flicker.
            freeze: [
              {
                box: {
                  x: look.x - box.x,
                  y: look.y - box.y,
                  width: look.width,
                  height: look.height,
                },
                from: "result",
                to: "end",
              },
            ],
          },
          act: async (mark) => {
            mark("result");
            await page.waitForTimeout(1700);
            mark("end");
          },
        };
      };
      return { shots: [board, result], fade: 0.25, open: 0.7 };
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
