import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { setBotRole } from "./support/supervisor-fixture.ts";

/** The label that carries a choice's radio: the tile or swatch a person clicks. */
function choice(dialog: Locator, group: string, name: string) {
  return dialog
    .getByRole("radiogroup", { name: group, exact: true })
    .locator("label")
    .filter({ has: dialog.page().getByRole("radio", { name, exact: true }) });
}

function radio(dialog: Locator, group: string, name: string) {
  return dialog
    .getByRole("radiogroup", { name: group, exact: true })
    .getByRole("radio", { name, exact: true });
}

/** Every character in the dialog: the board's and the three material tiles'. */
function characters(dialog: Locator) {
  return dialog.locator(".supervisor-character");
}

/** Waits until every character has drawn its current look (Fur grows its coat first). */
async function drawn(dialog: Locator) {
  await expect(characters(dialog)).toHaveCount(4);
  await expect
    .poll(
      () =>
        characters(dialog).evaluateAll((all) =>
          all.every((el) => el.getAttribute("data-material-status") === "ready"),
        ),
      { timeout: 15000 },
    )
    .toBe(true);
}

/** Tabs forward until focus is on a radio in `group`, as a keyboard user would reach it. */
async function tabInto(page: Page, dialog: Locator, group: string) {
  const target = dialog.getByRole("radiogroup", { name: group, exact: true });
  for (let step = 0; step < 16; step += 1) {
    if (await target.evaluate((element) => element.contains(document.activeElement))) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${group}`);
}

/** The board's character shows exactly this look. */
async function expectLook(
  dialog: Locator,
  look: { body: string; palette: string; material: string; face: string },
) {
  await expectCharacter(dialog.locator("[data-bot-preview] .supervisor-character"), look);
}

/**
 * The colour at the middle of a character's body, as drawn on its canvas: [r, g, b], or null
 * before it has drawn.
 */
function bodyColor(character: Locator) {
  return character.evaluate((el) => {
    const canvas = el.querySelector("canvas");
    if (!canvas?.width) return null;
    // A copy, whatever context the character draws with.
    const copy = document.createElement("canvas");
    [copy.width, copy.height] = [canvas.width, canvas.height];
    const context = copy.getContext("2d", { willReadFrequently: true });
    context?.drawImage(canvas, 0, 0);
    const [r, g, b, a] =
      context?.getImageData(canvas.width / 2, canvas.height * 0.72, 1, 1).data ?? [];
    return a ? [r ?? 0, g ?? 0, b ?? 0] : null;
  });
}

/** A CSS colour as [r, g, b]. */
const rgb = (css: string) => (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
const near = (a: number[] | null, b: number[]) =>
  !!a && Math.hypot(...a.map((value, i) => value - (b[i] ?? 0))) < 70;

/** A character element draws `look`. */
async function expectCharacter(
  preview: Locator,
  look: { body: string; palette: string; material: string; face: string },
) {
  await expect(preview).toHaveAttribute("data-body-shape", look.body);
  await expect(preview).toHaveAttribute("data-palette", look.palette);
  await expect(preview).toHaveAttribute("data-material", look.material);
  await expect(preview).toHaveAttribute("data-face", look.face);
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme, reducedMotion: "reduce" });

    test(`the bot dialog shapes a live character beside its name (${scheme})`, async ({ page }) => {
      test.setTimeout(180000);
      await signedIn(page, undefined, undefined, { supervisorLanding: true });
      // A 720px-tall window: the dialog fits with nothing scrolling.
      await page.setViewportSize({ width: 1360, height: 720 });
      await page.goto("/");
      await expect(page.getByTestId("supervisor-page")).toBeVisible();
      const shot = async (dialog: Locator, name: string) => {
        const started = Date.now();
        // No hover state in a picture: the pointer rests outside the dialog.
        await page.mouse.move(0, 0);
        await drawn(dialog);
        test
          .info()
          .annotations.push({ type: "drawn", description: `${name}: ${Date.now() - started}ms` });
        await page.screenshot({ path: test.info().outputPath(`${name}-${scheme}.png`) });
      };

      // From "+": the title and button as before, focus on Name, the default look.
      const opener = page.getByRole("button", { name: "New bot", exact: true });
      await opener.click();
      const dialog = page.getByRole("dialog", { name: "New bot" });
      const create = dialog.getByRole("button", { name: "Create", exact: true });
      const nameField = dialog.getByRole("textbox", { name: "Name", exact: true });
      await expect(nameField).toBeFocused();
      // Create sits at the bottom of the board, under the name picks and as wide as the name.
      const picks = dialog.getByRole("group", { name: "Name picks" }).getByRole("button");
      const boardArea = dialog.locator("[data-bot-board]");
      await expect(boardArea.getByRole("button", { name: "Create", exact: true })).toHaveCount(1);
      await expect(
        dialog.locator("[data-bot-dialog-side]").getByRole("button", { name: "Create" }),
      ).toHaveCount(0);
      const [nameBox, picksBox, createBox, boardBox] = [
        await nameField.boundingBox(),
        await dialog.getByRole("group", { name: "Name picks" }).boundingBox(),
        await create.boundingBox(),
        await boardArea.boundingBox(),
      ];
      if (!nameBox || !picksBox || !createBox || !boardBox) throw new Error("Board not laid out");
      expect(picksBox.y).toBeGreaterThan(nameBox.y + nameBox.height - 1);
      expect(createBox.y).toBeGreaterThan(picksBox.y + picksBox.height - 1);
      expect(Math.abs(createBox.width - nameBox.width)).toBeLessThanOrEqual(1);
      // Both in the large size: 40px tall.
      expect(Math.round(nameBox.height)).toBe(40);
      expect(Math.round(createBox.height)).toBe(40);
      // Even spacing between the name, the name picks and the button.
      expect(
        Math.abs(
          picksBox.y -
            (nameBox.y + nameBox.height) -
            (createBox.y - (picksBox.y + picksBox.height)),
        ),
      ).toBeLessThanOrEqual(1);
      expect(Math.abs(createBox.x - nameBox.x)).toBeLessThanOrEqual(1);
      // Pinned at the bottom of the board, with the board's padding under it.
      expect(boardBox.y + boardBox.height - (createBox.y + createBox.height)).toBeLessThanOrEqual(
        25,
      );
      // The name is centred, in the larger text size.
      await expect(nameField).toHaveCSS("text-align", "center");
      await expect(nameField).toHaveCSS("font-size", "16px");
      // Create waits for a name: Enter without one makes nothing.
      await expect(create).toBeDisabled();
      await page.keyboard.press("Enter");
      await expect(dialog).toBeVisible();
      await expect(nameField).toHaveValue("");
      await expect(dialog.getByRole("textbox", { name: "Role" })).toHaveCount(0);
      for (const [group, count] of Object.entries({ Body: 12, Color: 12, Material: 3, Face: 9 })) {
        const radios = dialog.getByRole("radiogroup", { name: group }).getByRole("radio");
        await expect(radios).toHaveCount(count);
        // A new bot starts on the first body and colour no one has: the Supervisor is Yellow.
        await expect(group === "Color" ? radios.nth(1) : radios.first()).toBeChecked();
      }
      await expectLook(dialog, {
        body: "supervisor",
        palette: "stone",
        material: "solid",
        face: "face-01",
      });
      // Options are named only by their labels and tooltips, never by visible text.
      for (const text of [
        "Supervisor",
        "Upright Ghost",
        "Yellow",
        "Flat",
        "Glass",
        "Fur",
        "Starry",
      ])
        await expect(dialog).not.toContainText(text);
      await expect(dialog).not.toContainText("·");
      // 820px wide, inside the window, nothing scrolls, and the board is as tall as the right side.
      const box = await dialog.boundingBox();
      expect(box && box.y >= 0 && box.y + box.height <= 720).toBe(true);
      expect(box && Math.round(box.width)).toBe(820);
      expect(await dialog.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      const scroll = dialog.locator("[data-bot-dialog-scroll]");
      expect(await scroll.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      const [board, side] = [
        await dialog.locator("[data-bot-board]").boundingBox(),
        await dialog.locator("[data-bot-dialog-side]").boundingBox(),
      ];
      expect(board && side && Math.abs(board.height - side.height)).toBeLessThanOrEqual(1);
      expect(board && side && Math.abs(board.y - side.y)).toBeLessThanOrEqual(1);
      await shot(dialog, "create-default");

      // Tab follows the screen: Name, the name picks, Create (once there is a name to create
      // with), the four groups, then Close.
      await nameField.fill("Tab order");
      await nameField.focus();
      const order: string[] = [];
      for (let step = 0; step < 10; step += 1) {
        await page.keyboard.press("Tab");
        order.push(
          await page.evaluate(() => {
            const el = document.activeElement;
            if (!(el instanceof HTMLElement)) return "";
            const group = el.closest('[role="radiogroup"]');
            const title = group?.getAttribute("aria-labelledby");
            return group && title
              ? `group:${document.getElementById(title)?.textContent ?? ""}`
              : (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
          }),
        );
      }
      expect(order).toEqual([
        "Engineer",
        "Designer",
        "Reviewer",
        "Writer",
        "Create",
        "group:Body",
        "group:Color",
        "group:Material",
        "group:Face",
        "Close",
      ]);
      await nameField.fill("");
      await nameField.focus();

      const tiles = dialog
        .getByRole("radiogroup", { name: "Material", exact: true })
        .locator(".supervisor-character");
      // Material tiles: characters of 56px that never move, while the board's does (all Flat
      // here, which the test browser's software renderer draws quickly).
      for (let index = 0; index < 3; index += 1)
        expect((await tiles.nth(index).boundingBox())?.width).toBeGreaterThanOrEqual(56);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      const tilePictures = () =>
        tiles.evaluateAll((all) =>
          all.map(
            (el) =>
              `${el.querySelector("svg")?.innerHTML ?? ""}|${el.querySelector("canvas")?.toDataURL() ?? ""}`,
          ),
        );
      const boardEyes = () =>
        dialog.locator("[data-bot-preview] .supervisor-character svg").first().innerHTML();
      const [stillBefore, boardBefore] = [await tilePictures(), await boardEyes()];
      const area = await dialog.boundingBox();
      for (let step = 0; step <= 12; step += 1) {
        await page.mouse.move(
          (area?.x ?? 0) + ((area?.width ?? 0) * step) / 12,
          (area?.y ?? 0) + ((area?.height ?? 0) * (step % 3)) / 3,
        );
        await page.waitForTimeout(120);
      }
      expect(await tilePictures()).toEqual(stillBefore);
      expect(await boardEyes()).not.toEqual(boardBefore);
      await page.emulateMedia({ reducedMotion: "reduce" });

      // A pick only fills the name: its word replaces it, focused and selected, and no pick is
      // ever shown as chosen.
      await nameField.fill("Someone");
      await picks.filter({ hasText: "Designer" }).click();
      await expect(nameField).toHaveValue("Designer");
      await expect(nameField).toBeFocused();
      expect(
        await nameField.evaluate((input: HTMLInputElement) => [
          input.selectionStart,
          input.selectionEnd,
        ]),
      ).toEqual([0, "Designer".length]);
      for (const pick of await picks.all()) {
        await expect(pick).not.toHaveAttribute("aria-pressed");
        await expect(pick).toHaveAttribute("data-variant", "outline");
      }
      await shot(dialog, "create-after-pick");

      // Clicks choose: the board follows at once, the tiles once the board has drawn it.
      await choice(dialog, "Body", "Bear").click();
      await expect(radio(dialog, "Body", "Bear")).toBeChecked();
      await choice(dialog, "Color", "Blue").click();
      await choice(dialog, "Face", "Cheeky").click();
      await choice(dialog, "Material", "Fur").click();
      await expectLook(dialog, {
        body: "bear",
        palette: "blue",
        material: "fur",
        face: "face-cheeky",
      });
      await expect(tiles).toHaveCount(3);
      for (const [index, material] of ["solid", "glass", "fur"].entries()) {
        await expect(tiles.nth(index)).toHaveAttribute("data-material", material);
        await expect(tiles.nth(index)).toHaveAttribute("data-body-shape", "bear");
        await expect(tiles.nth(index)).toHaveAttribute("data-palette", "blue");
        await expect(tiles.nth(index)).toHaveAttribute("data-face", "face-cheeky");
      }
      // The Face tiles show the chosen body.
      const faceGlyphs = dialog
        .getByRole("radiogroup", { name: "Face", exact: true })
        .locator("svg[data-body-glyph]");
      await expect(faceGlyphs).toHaveCount(9);
      await expect
        .poll(() => faceGlyphs.evaluateAll((all) => all.map((el) => el.dataset["bodyGlyph"])))
        .toEqual(Array(9).fill("bear"));
      // Body and Face tiles are one family: one grey, one tile size, silhouettes of 40px or more.
      const glyphs = dialog.locator("svg[data-body-glyph]");
      await expect(glyphs).toHaveCount(21);
      const greys = await glyphs.evaluateAll((all) => [
        ...new Set(
          all.map((svg) => {
            const path = svg.querySelector(":scope > path");
            return path
              ? `${getComputedStyle(path).fill} ${path.getAttribute("fill-opacity")}`
              : "";
          }),
        ),
      ]);
      expect(greys).toEqual([expect.stringMatching(/ 0\.3$/)]);
      // A face's black parts keep at least 3:1 on the grey, on chosen and unchosen tiles alike.
      const contrast = await dialog
        .getByRole("radiogroup", { name: "Face", exact: true })
        .locator("label")
        .evaluateAll((labels) => {
          const canvas = document.createElement("canvas");
          canvas.width = 1;
          canvas.height = 1;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          const surface = labels[0]?.closest('[role="dialog"]');
          if (!context || !surface) return [];
          const paint = (color: string, alpha = 1) => {
            context.globalAlpha = alpha;
            context.fillStyle = color;
            context.fillRect(0, 0, 1, 1);
          };
          const luminance = ([r, g, b]: number[]) =>
            [r ?? 0, g ?? 0, b ?? 0]
              .map((value) => value / 255)
              .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
              .reduce((sum, c, index) => sum + c * ([0.2126, 0.7152, 0.0722][index] ?? 0), 0);
          const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          return labels.map((label) => {
            const path = label.querySelector("svg > path");
            context.clearRect(0, 0, 1, 1);
            paint(getComputedStyle(surface).backgroundColor);
            paint(getComputedStyle(label).backgroundColor);
            if (path)
              paint(getComputedStyle(path).fill, Number(path.getAttribute("fill-opacity") ?? 1));
            const grey = luminance([...context.getImageData(0, 0, 1, 1).data]);
            return {
              chosen: label.querySelector("input")?.checked ?? false,
              black: ratio(grey, 0),
              white: ratio(grey, 1),
            };
          });
        });
      expect(contrast).toHaveLength(9);
      for (const tile of contrast) expect(tile.black).toBeGreaterThanOrEqual(3);
      for (const chosen of [false, true]) {
        const tile = contrast.find((entry) => entry.chosen === chosen);
        test.info().annotations.push({
          type: "contrast",
          description: `${scheme} ${chosen ? "selected" : "unselected"}: white ${tile?.white.toFixed(2)}, black ${tile?.black.toFixed(2)}`,
        });
      }
      const tileSizes = await glyphs.evaluateAll((all) => [
        ...new Set(
          all.map((svg) => {
            const tile = svg.closest("label")?.getBoundingClientRect();
            return `${Math.round(tile?.width ?? 0)}x${Math.round(tile?.height ?? 0)} ${svg.getAttribute("width")}`;
          }),
        ),
      ]);
      expect(tileSizes).toHaveLength(1);
      expect(Number(tileSizes[0]?.split(" ")[1])).toBeGreaterThanOrEqual(40);
      // Both grids have six columns; their full rows reach the column's right edge.
      for (const group of ["Body", "Face"]) {
        const rows = await dialog
          .getByRole("radiogroup", { name: group, exact: true })
          .locator("label")
          .evaluateAll((labels) => {
            const grid = labels[0]?.parentElement?.getBoundingClientRect();
            const byRow = new Map<number, DOMRect[]>();
            for (const label of labels) {
              const box = label.getBoundingClientRect();
              byRow.set(Math.round(box.top), [...(byRow.get(Math.round(box.top)) ?? []), box]);
            }
            return {
              right: grid?.right ?? 0,
              left: grid?.left ?? 0,
              rows: [...byRow.values()].map((row) => ({
                count: row.length,
                left: Math.min(...row.map((box) => box.left)),
                right: Math.max(...row.map((box) => box.right)),
              })),
            };
          });
        expect(
          rows.rows.map((row) => row.count),
          group,
        ).toEqual(group === "Body" ? [6, 6] : [6, 3]);
        for (const row of rows.rows) expect(Math.abs(row.left - rows.left)).toBeLessThanOrEqual(1);
        expect(Math.abs((rows.rows[0]?.right ?? 0) - rows.right)).toBeLessThanOrEqual(1);
      }
      await page.mouse.move(0, 0);
      await shot(dialog, "create-with-choices");
      await choice(dialog, "Material", "Glass").click();
      await expect(dialog.locator("[data-bot-preview] .supervisor-character")).toHaveAttribute(
        "data-material",
        "glass",
      );
      await page.mouse.move(0, 0);
      await shot(dialog, "create-glass");

      // The faces on three bodies, side by side: one crop of Body and Face for each.
      const crops: { data: string; width: number; height: number }[] = [];
      for (const [label, id] of [
        ["Supervisor", "supervisor"],
        ["Three Tufts", "tufts"],
        ["Soft Spark", "spark"],
      ] as const) {
        await choice(dialog, "Body", label).click();
        await expect
          .poll(() => faceGlyphs.evaluateAll((all) => all.map((el) => el.dataset["bodyGlyph"])))
          .toEqual(Array(9).fill(id));
        await drawn(dialog);
        const [top, bottom] = [
          await dialog.getByRole("radiogroup", { name: "Body", exact: true }).boundingBox(),
          await dialog.getByRole("radiogroup", { name: "Face", exact: true }).boundingBox(),
        ];
        if (!top || !bottom) throw new Error("No Body or Face group to crop");
        const clip = {
          x: top.x - 8,
          y: top.y - 8,
          width: top.width + 16,
          height: bottom.y + bottom.height - top.y + 16,
        };
        crops.push({
          data: (await page.screenshot({ clip })).toString("base64"),
          width: clip.width,
          height: clip.height,
        });
      }
      const surface = await dialog.evaluate((el) => getComputedStyle(el).backgroundColor);
      const sheet = await page.context().newPage();
      await sheet.setViewportSize({
        width: Math.ceil(crops.reduce((sum, crop) => sum + crop.width + 16, 16)),
        height: Math.ceil(Math.max(...crops.map((crop) => crop.height)) + 32),
      });
      await sheet.setContent(
        `<body style="margin:0;padding:16px;display:flex;gap:16px;background:${surface}">${crops
          .map((crop) => `<img alt="" src="data:image/png;base64,${crop.data}">`)
          .join("")}</body>`,
      );
      await sheet.screenshot({
        path: test.info().outputPath(`faces-on-three-bodies-${scheme}.png`),
      });
      await sheet.close();
      await choice(dialog, "Body", "Bear").click();

      // Arrow keys move within a group, Tab to the next one.
      await nameField.focus();
      await tabInto(page, dialog, "Body");
      await expect(radio(dialog, "Body", "Bear")).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(radio(dialog, "Body", "Pebble")).toBeChecked();
      await expect(dialog.locator("[data-bot-preview] .supervisor-character")).toHaveAttribute(
        "data-body-shape",
        "pebble",
      );
      await shot(dialog, "keyboard-focus-on-a-group");
      await page.keyboard.press("Tab");
      await expect(radio(dialog, "Color", "Blue")).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(radio(dialog, "Color", "Sky")).toBeChecked();
      // Each option names itself in its tooltip when reached by Tab.
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      await expect(page.getByRole("tooltip", { name: "Sky" })).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(radio(dialog, "Material", "Glass")).toBeFocused();
      await page.keyboard.press("ArrowLeft");
      await expect(radio(dialog, "Material", "Flat")).toBeChecked();
      await page.keyboard.press("Tab");
      await expect(radio(dialog, "Face", "Cheeky")).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(radio(dialog, "Face", "Starry")).toBeChecked();
      await expectLook(dialog, {
        body: "pebble",
        palette: "sky",
        material: "solid",
        face: "face-starry",
      });

      // Enter creates with the name and look, and no role.
      const name = `Maker ${String(Date.now()).slice(-5)}`;
      await nameField.fill(name);
      await radio(dialog, "Face", "Starry").focus();
      await page.keyboard.press("Enter");
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      // Its sidebar row and its page's header draw the look it was made with, 36px and 28px.
      const made = { body: "pebble", palette: "sky", material: "solid", face: "face-starry" };
      const botRow = page
        .locator("[data-bot-row]")
        // By CSS: while a dialog is open, the page behind it is hidden from role queries.
        .filter({ has: page.locator(`button[aria-label="${name}"]`) });
      const rowCharacter = botRow.locator("[data-bot-character] .supervisor-character");
      const titleCharacter = page.locator(
        "[data-bot-title] [data-bot-character] .supervisor-character",
      );
      await expectCharacter(rowCharacter, made);
      await expectCharacter(titleCharacter, made);
      await expect(botRow.locator("[data-bot-character]")).toHaveCSS("width", "36px");
      await expect(page.locator("[data-bot-title] [data-bot-character]")).toHaveCSS(
        "width",
        "28px",
      );

      // Escape closes "+" and gives focus back to it.
      await opener.click();
      await expect(dialog.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();

      // An existing bot's role, which the dialog keeps but never shows or sets.
      await setBotRole("ws://127.0.0.1:7429/ws", name, "Engineer");
      // From the bot's avatar: its name and saved look, Save after a change.
      const avatar = page
        .locator("[data-bot-title]")
        .getByRole("button", { name: `${name} settings` });
      await avatar.click();
      const settings = page.getByRole("dialog", { name });
      const save = settings.getByRole("button", { name: "Save", exact: true });
      const settingsPicks = settings.getByRole("group", { name: "Name picks" }).getByRole("button");
      await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
      await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(name);
      for (const pick of await settingsPicks.all())
        await expect(pick).not.toHaveAttribute("aria-pressed");
      await expectLook(settings, {
        body: "pebble",
        palette: "sky",
        material: "solid",
        face: "face-starry",
      });
      await expect(save).toBeDisabled();
      await page.mouse.move(0, 0);
      await shot(settings, "edit-existing-bot");
      // A look is a change too, and choosing the saved one again is not.
      await choice(settings, "Color", "Violet").click();
      await expect(save).toBeEnabled();
      await choice(settings, "Color", "Sky").click();
      await expect(save).toBeDisabled();
      // A pick replaces the name, a change; its own name back is none.
      await settingsPicks.filter({ hasText: "Writer" }).click();
      await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(
        "Writer",
      );
      await expect(save).toBeEnabled();
      await settings.getByRole("textbox", { name: "Name", exact: true }).fill(name);
      await expect(save).toBeDisabled();
      await choice(settings, "Color", "Violet").click();
      // The colours the dialog shows for Sky and Violet, to compare with what is drawn.
      const swatch = async (label: string) =>
        rgb(
          await settings
            .getByRole("radiogroup", { name: "Color" })
            .locator("label")
            .filter({ has: page.getByRole("radio", { name: label }) })
            .locator("[data-swatch]")
            .evaluate((el) => getComputedStyle(el).backgroundColor),
        );
      const [sky, violet] = [await swatch("Sky"), await swatch("Violet")];
      await expect.poll(() => bodyColor(rowCharacter).then((c) => near(c, sky))).toBe(true);
      await save.click();
      await expect(settings).toHaveCount(0);
      // Without a reload, the sidebar and the header draw it in its new colour.
      const changed = { ...made, palette: "violet" };
      await expectCharacter(rowCharacter, changed);
      await expectCharacter(titleCharacter, changed);
      for (const character of [rowCharacter, titleCharacter])
        await expect.poll(() => bodyColor(character).then((c) => near(c, violet))).toBe(true);
      // Saved with the role it had: its empty chat still greets as an Engineer.
      await expect(page.locator("[data-bot-welcome]")).toContainText(
        `Hi, I'm ${name}. I build features and fix bugs`,
      );
      await expect(
        page.getByRole("list", { name: "Quick actions" }).getByRole("button").first(),
      ).toHaveText("Fix a bug");
      await avatar.click();
      await expectLook(settings, {
        body: "pebble",
        palette: "violet",
        material: "solid",
        face: "face-starry",
      });
      await page.keyboard.press("Escape");
      await expect(settings).toHaveCount(0);
      await expect(avatar).toBeFocused();

      // A role in the bot's own words is kept through a rename too.
      await setBotRole("ws://127.0.0.1:7429/ws", name, "keeps the changelog honest");
      await avatar.click();
      await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
      await expect(settings).not.toContainText("keeps the changelog honest");
      const renamed = `${name} B`;
      await settings.getByRole("textbox", { name: "Name", exact: true }).fill(renamed);
      await save.click();
      await expect(settings).toHaveCount(0);
      await expect(page.locator("[data-bot-welcome]")).toHaveText(
        `Hi, I'm ${renamed}. Keeps the changelog honest.`,
      );
    });
  });
}
