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
  const preview = dialog.locator("[data-bot-preview] .supervisor-character");
  await expect(preview).toHaveAttribute("data-body-shape", look.body);
  await expect(preview).toHaveAttribute("data-palette", look.palette);
  await expect(preview).toHaveAttribute("data-material", look.material);
  await expect(preview).toHaveAttribute("data-face", look.face);
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme, reducedMotion: "reduce" });

    test(`the bot dialog shapes a live character beside its name and role (${scheme})`, async ({
      page,
    }) => {
      test.setTimeout(180000);
      await signedIn(page, undefined, undefined, { supervisorLanding: true });
      // A 720px-tall window: the dialog fits with nothing scrolling.
      await page.setViewportSize({ width: 1360, height: 720 });
      await page.goto("/");
      await expect(page.getByTestId("supervisor-page")).toBeVisible();
      const shot = async (dialog: Locator, name: string) => {
        const started = Date.now();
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
      await expect(create).toBeDisabled();
      await expect(dialog.getByRole("textbox", { name: "Role" })).toHaveCount(0);
      for (const [group, count] of Object.entries({ Body: 12, Color: 12, Material: 3, Face: 9 })) {
        const radios = dialog.getByRole("radiogroup", { name: group }).getByRole("radio");
        await expect(radios).toHaveCount(count);
        await expect(radios.first()).toBeChecked();
      }
      await expectLook(dialog, {
        body: "supervisor",
        palette: "yellow",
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

      // A pick sets the role, and names the bot while its name is empty.
      const picks = dialog.getByRole("group", { name: "Role choices" }).getByRole("button");
      await picks.filter({ hasText: "Designer" }).click();
      await expect(nameField).toHaveValue("Designer");
      await expect(picks.filter({ hasText: "Designer" })).toHaveAttribute("aria-pressed", "true");

      // Clicks choose; the board and the material tiles follow at once.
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
      const tiles = dialog
        .getByRole("radiogroup", { name: "Material", exact: true })
        .locator(".supervisor-character");
      await expect(tiles).toHaveCount(3);
      for (const [index, material] of ["solid", "glass", "fur"].entries()) {
        await expect(tiles.nth(index)).toHaveAttribute("data-material", material);
        await expect(tiles.nth(index)).toHaveAttribute("data-body-shape", "bear");
        await expect(tiles.nth(index)).toHaveAttribute("data-palette", "blue");
        await expect(tiles.nth(index)).toHaveAttribute("data-face", "face-cheeky");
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

      // A name of its own stays when the pick changes; Enter creates with name and role.
      const name = `Maker ${String(Date.now()).slice(-5)}`;
      await nameField.fill(name);
      await picks.filter({ hasText: "Engineer" }).click();
      await expect(nameField).toHaveValue(name);
      await radio(dialog, "Face", "Starry").focus();
      await page.keyboard.press("Enter");
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

      // Escape closes "+" and gives focus back to it.
      await opener.click();
      await expect(dialog.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();

      // From the bot's avatar: its name and role, the default look, Save after a change.
      const avatar = page
        .locator("[data-bot-title]")
        .getByRole("button", { name: `${name} settings` });
      await avatar.click();
      const settings = page.getByRole("dialog", { name });
      const save = settings.getByRole("button", { name: "Save", exact: true });
      const settingsPicks = settings
        .getByRole("group", { name: "Role choices" })
        .getByRole("button");
      await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
      await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(name);
      await expect(settingsPicks.filter({ hasText: "Engineer" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expectLook(settings, {
        body: "supervisor",
        palette: "yellow",
        material: "solid",
        face: "face-01",
      });
      await expect(save).toBeDisabled();
      await page.mouse.move(0, 0);
      await shot(settings, "edit-existing-bot");
      // A look alone saves nothing yet, so Save waits for the name or role.
      await choice(settings, "Color", "Violet").click();
      await expect(save).toBeDisabled();
      // Picking the chosen role again clears it, which is a change; the name stays.
      await settingsPicks.filter({ hasText: "Engineer" }).click();
      await expect(settingsPicks.filter({ hasText: "Engineer" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      await expect(save).toBeEnabled();
      await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(name);
      await settingsPicks.filter({ hasText: "Writer" }).click();
      await save.click();
      await expect(settings).toHaveCount(0);
      await avatar.click();
      await expect(settingsPicks.filter({ hasText: "Writer" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.keyboard.press("Escape");
      await expect(settings).toHaveCount(0);
      await expect(avatar).toBeFocused();

      // A role in the bot's own words: no pick is chosen, and it is kept unless one is.
      await setBotRole("ws://127.0.0.1:7429/ws", name, "keeps the changelog honest");
      await avatar.click();
      await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
      for (const pick of await settingsPicks.all())
        await expect(pick).toHaveAttribute("aria-pressed", "false");
      await settingsPicks.filter({ hasText: "Reviewer" }).click();
      await expect(save).toBeEnabled();
      await settingsPicks.filter({ hasText: "Reviewer" }).click();
      await expect(save).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(settings).toHaveCount(0);
    });
  });
}
