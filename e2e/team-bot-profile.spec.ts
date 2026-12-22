import { expect, test } from "./signed-in";
import { openBot } from "./support/team-bot";

test("an owner can rename a bot without losing its character or the current draft", async ({
  page,
}) => {
  test.setTimeout(60000);
  const button = await openBot(page);
  const character = (name: string) =>
    page
      .locator('[data-team-page] [data-bot-character="' + name + '"]')
      .locator('[data-material-status="ready"], [data-body-glyph]')
      .first()
      .evaluate((el) => [
        el.getAttribute("data-body-shape") ?? el.getAttribute("data-body-glyph"),
        el.getAttribute("data-face") ?? el.getAttribute("data-face-glyph"),
        el.getAttribute("data-palette"),
      ]);
  const before = await character("chief");
  await page.getByPlaceholder("Message @chief").fill("Keep this draft");
  await button("Bot settings").click();
  await button("Edit bot").click();
  const dialog = page.getByRole("dialog", { name: "Edit bot" });
  const role = dialog.getByRole("textbox", { name: "Role", exact: true });
  const duties = dialog.getByLabel("Responsibilities");
  await expect(duties).toHaveValue("Coordinate QA");
  await dialog.getByLabel("Bot name").fill("Dispatch");
  await role.fill("Release manager");
  await duties.fill("Check releases.\nReport blockers.");
  await button("Save changes").click();
  await expect(page.getByRole("tabpanel", { name: "General" })).toContainText("Release manager");
  await button("Close bot settings").click();
  await expect(page.getByPlaceholder("Message @dispatch")).toHaveValue("Keep this draft");
  expect(await character("dispatch")).toEqual(before);

  await page.reload();
  await button("Account: Pilot member").click();
  await page.getByRole("menuitem", { name: "Team settings" }).click();
  await button("Edit @dispatch").click();
  await page.setViewportSize({ width: 390, height: 680 });
  await expect(role).toHaveValue("Release manager");
  await expect(duties).toHaveValue("Check releases.\nReport blockers.");
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await role.clear();
  await button("Save changes").click();
  await expect(dialog).toHaveCount(0);
  await button("Edit @dispatch").click();
  await expect(role).toHaveValue("");
  await expect(duties).toHaveValue("Check releases.\nReport blockers.");
});

test("a teammate can read a shared bot's responsibilities but cannot edit them", async ({
  page,
}) => {
  const button = await openBot(page, false);
  await button("Bot settings").click();
  await expect(page.getByRole("tabpanel", { name: "General" })).toContainText("Coordinate QA");
  await expect(button("Edit bot")).toHaveCount(0);
  await button("Close bot settings").click();
  await button("Account: Pilot member").click();
  await page.getByRole("menuitem", { name: "Team settings" }).click();
  await expect(page.getByRole("region", { name: "Bots", exact: true })).toContainText("@chief");
  await expect(button("Edit @chief")).toHaveCount(0);
});
