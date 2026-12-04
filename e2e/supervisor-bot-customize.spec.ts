import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";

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

/** Tabs forward until focus is on a radio in `group`, as a keyboard user would reach it. */
async function tabInto(page: Page, dialog: Locator, group: string) {
  const target = dialog.getByRole("radiogroup", { name: group, exact: true });
  for (let step = 0; step < 12; step += 1) {
    if (await target.evaluate((element) => element.contains(document.activeElement))) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${group}`);
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme, reducedMotion: "reduce" });

    test(`the bot dialog customizes a character beside its name and role (${scheme})`, async ({
      page,
    }) => {
      test.setTimeout(60000);
      await signedIn(page, undefined, undefined, { supervisorLanding: true });
      // A 720px-tall window: the dialog fits, and only its choices column may scroll.
      await page.setViewportSize({ width: 1360, height: 720 });
      await page.goto("/");
      await expect(page.getByTestId("supervisor-page")).toBeVisible();
      const shot = (name: string) =>
        page.screenshot({ path: test.info().outputPath(`${name}-${scheme}.png`) });

      // From "+": the title and button as before, focus on Name, the first of each group chosen.
      const opener = page.getByRole("button", { name: "New bot", exact: true });
      await opener.click();
      const dialog = page.getByRole("dialog", { name: "New bot" });
      const create = dialog.getByRole("button", { name: "Create", exact: true });
      const nameField = dialog.getByRole("textbox", { name: "Name", exact: true });
      await expect(nameField).toBeFocused();
      await expect(create).toBeDisabled();
      const groups = {
        Body: 12,
        Color: 12,
        Material: 3,
        Face: 9,
      };
      for (const [group, count] of Object.entries(groups)) {
        const radios = dialog.getByRole("radiogroup", { name: group }).getByRole("radio");
        await expect(radios).toHaveCount(count);
        await expect(radios.first()).toBeChecked();
      }
      const materials = dialog.getByRole("radiogroup", { name: "Material" }).getByRole("radio");
      for (const [index, label] of ["Flat", "Glass", "Fur"].entries())
        await expect(materials.nth(index)).toHaveAccessibleName(label);
      const preview = dialog.locator("[data-bot-preview]");
      await expect(preview).toHaveCSS("color", "rgb(254, 206, 0)");
      const box = await dialog.boundingBox();
      expect(box && box.y >= 0 && box.y + box.height <= 720).toBe(true);
      expect(box && Math.round(box.width)).toBe(820);
      // The dialog itself never scrolls; the choices column does if it must.
      expect(await dialog.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      await expect(dialog).not.toContainText("·");
      await shot("create-default");

      // Clicks choose, and the preview follows at once.
      await choice(dialog, "Body", "Bear").click();
      await expect(radio(dialog, "Body", "Bear")).toBeChecked();
      await expect(preview).toHaveAttribute("data-body", "bear");
      await choice(dialog, "Color", "Blue").click();
      await expect(radio(dialog, "Color", "Blue")).toBeChecked();
      await expect(preview).toHaveCSS("color", "rgb(51, 106, 255)");
      await choice(dialog, "Material", "Glass").click();
      await expect(preview).toHaveAttribute("data-material", "glass");
      await choice(dialog, "Face", "Cheeky").click();
      await expect(preview).toHaveAttribute("data-face", "face-cheeky");
      const name = `Maker ${String(Date.now()).slice(-5)}`;
      await nameField.fill(name);
      await dialog.getByRole("group", { name: "Role choices" }).getByText("Designer").click();
      await page.mouse.move(0, 0);
      await shot("create-with-choices");

      // Arrow keys move within a group, Tab to the next one.
      await nameField.focus();
      await tabInto(page, dialog, "Body");
      await expect(radio(dialog, "Body", "Bear")).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(radio(dialog, "Body", "Pebble")).toBeChecked();
      await expect(preview).toHaveAttribute("data-body", "pebble");
      await shot("keyboard-focus-on-a-group");
      await page.keyboard.press("Tab");
      await expect(radio(dialog, "Color", "Blue")).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(radio(dialog, "Color", "Sky")).toBeChecked();
      await expect(preview).toHaveCSS("color", "rgb(0, 163, 254)");
      // The swatch names itself in its tooltip when reached by Tab.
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
      await expect(radio(dialog, "Face", "Goofy")).toBeChecked();
      await expect(preview).toHaveAttribute("data-face", "face-goofy");

      // Enter creates with the name and role; the bot opens.
      await page.keyboard.press("Enter");
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

      // Escape closes "+" and gives focus back to it.
      await opener.click();
      await expect(dialog.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();

      // From the bot's avatar: its name and role, the same starting choices, Save after a change.
      const avatar = page
        .locator("[data-bot-title]")
        .getByRole("button", { name: `${name} settings` });
      await avatar.click();
      const settings = page.getByRole("dialog", { name });
      const save = settings.getByRole("button", { name: "Save", exact: true });
      await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
      await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(name);
      await expect(settings.getByRole("textbox", { name: "Role", exact: true })).toHaveValue(
        "Designer",
      );
      await expect(radio(settings, "Body", "Supervisor")).toBeChecked();
      await expect(radio(settings, "Color", "Yellow")).toBeChecked();
      await expect(save).toBeDisabled();
      await shot("edit-existing-bot");
      // A character choice alone saves nothing yet, so Save waits for the name or role.
      await choice(settings, "Color", "Violet").click();
      await expect(settings.locator("[data-bot-preview]")).toHaveCSS("color", "rgb(129, 106, 239)");
      await expect(save).toBeDisabled();
      await settings.getByRole("group", { name: "Role choices" }).getByText("Writer").click();
      await expect(save).toBeEnabled();
      await save.click();
      await expect(settings).toHaveCount(0);
      await avatar.click();
      await expect(settings.getByRole("textbox", { name: "Role", exact: true })).toHaveValue(
        "Writer",
      );
      await page.keyboard.press("Escape");
      await expect(settings).toHaveCount(0);
      await expect(avatar).toBeFocused();
    });
  });
}
