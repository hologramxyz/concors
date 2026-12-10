import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedSupervisorWorkspaces, setSupervisorLook } from "./support/supervisor-fixture.ts";

const URL = "ws://127.0.0.1:7429/ws";
/** The package's default look: Supervisor body, Yellow, Flat ("solid"), face 01. */
const DEFAULT_LOOK = {
  schemaVersion: 2,
  body: "supervisor",
  palette: "yellow",
  material: "solid",
  face: "face-01",
  accessories: [],
};

const choose = async (dialog: Locator, group: string, name: string) =>
  dialog
    .getByRole("radiogroup", { name: group, exact: true })
    .getByRole("radio", { name, exact: true })
    .check({ force: true });

/** The Supervisor's page, opened from its sidebar row. */
async function openPage(page: Page) {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const main = page.locator("[data-supervisor-main]");
  await expect(main).toBeVisible();
  return main;
}

test("Customize opens from the row's menu and the page's avatar, as the prototype's dialog, and saves with the machine", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const seeded = await seedSupervisorWorkspaces(URL, { delegate: false });
  try {
    const main = await openPage(page);
    const row = page.locator("[data-supervisor-nav]");

    // From the page's avatar: titled "Customize Supervisor", on the default look, the Name field
    // under the character and no name picks; Save waits for a change.
    await main.getByRole("button", { name: "Customize Supervisor" }).click();
    const dialog = page.getByRole("dialog", { name: "Customize Supervisor" });
    await expect(dialog).toBeVisible();
    const name = dialog.getByRole("textbox", { name: "Name" });
    await expect(name).toHaveValue("Supervisor");
    await expect(name).toBeFocused();
    await expect(dialog.getByRole("group", { name: "Name picks" })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Create" })).toHaveCount(0);
    const preview = dialog.locator("[data-bot-preview] .supervisor-character");
    await expect(preview).toHaveAttribute("data-body-shape", "supervisor");
    await expect(preview).toHaveAttribute("data-palette", "yellow");
    await expect(preview).toHaveAttribute("data-material", "solid");
    await expect(preview).toHaveAttribute("data-face", "face-01");
    // The prototype's layout: the board at the left (character, Name, Save under it), the four
    // groups at the right in order.
    const groups = dialog.getByRole("radiogroup");
    await expect(groups).toHaveCount(4);
    expect(
      await groups.evaluateAll((all) => all.map((group) => group.firstElementChild?.textContent)),
    ).toEqual(["Body", "Color", "Material", "Face"]);
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    await expect(save).toBeDisabled();
    const [board, field, button, side] = [
      await dialog.locator("[data-bot-board] [data-bot-preview]").boundingBox(),
      await name.boundingBox(),
      await save.boundingBox(),
      await dialog.locator("[data-bot-dialog-side]").boundingBox(),
    ];
    expect((field?.y ?? 0) > (board?.y ?? 0) + (board?.height ?? 0) - 1).toBe(true);
    expect((button?.y ?? 0) > (field?.y ?? 0)).toBe(true);
    expect((side?.x ?? 0) > (board?.x ?? 0) + (board?.width ?? 0)).toBe(true);

    // A change enables Save; back to where it started, nothing to save.
    await choose(dialog, "Body", "Bear");
    await choose(dialog, "Color", "Blue");
    await expect(save).toBeEnabled();
    await choose(dialog, "Body", "Supervisor");
    await choose(dialog, "Color", "Yellow");
    await expect(save).toBeDisabled();
    await name.fill("Ada");
    await expect(save).toBeEnabled();
    await name.fill("");
    await expect(save).toBeDisabled();
    await name.fill("Ada");
    await choose(dialog, "Body", "Bear");
    await choose(dialog, "Color", "Blue");
    await save.click();
    await expect(dialog).toHaveCount(0);

    // Kept by the machine: after a reload it opens again on the saved name and look, from the
    // sidebar row's menu.
    await page.reload();
    await expect(page.locator("[data-supervisor-main]")).toBeVisible();
    // Its page and composer take the name.
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("Ada");
    await expect(main.getByRole("textbox", { name: /Message/ })).toHaveAttribute(
      "placeholder",
      "Message Ada",
    );
    await row.hover();
    await row.getByRole("button", { name: /^Actions for / }).click();
    await page.getByRole("menuitem", { name: "Customize" }).click();
    await expect(dialog).toBeVisible();
    await expect(name).toHaveValue("Ada");
    await expect(preview).toHaveAttribute("data-body-shape", "bear");
    await expect(preview).toHaveAttribute("data-palette", "blue");
    await expect(save).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  } finally {
    // Other specs share the daemon: the default look and name again.
    await setSupervisorLook(URL, DEFAULT_LOOK, "Supervisor");
    await seeded();
  }
});

test("the saved name shows everywhere the Supervisor appears", async ({ page }) => {
  test.setTimeout(120_000);
  const seeded = await seedSupervisorWorkspaces(URL, { delegate: false, work: true });
  try {
    await setSupervisorLook(URL, DEFAULT_LOOK, "Ada");
    const main = await openPage(page);
    const row = page.locator("[data-supervisor-nav]");
    // The sidebar row, the page's heading and its avatar's button.
    await expect(row.locator("[data-supervisor-nav-name]")).toHaveText("Ada");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("Ada");
    await expect(main.getByRole("button", { name: "Customize Ada" })).toBeVisible();
    // Asking on a List row and a Board card: named and titled for it.
    await page.locator("[data-overview-nav]").click();
    const views = page.getByRole("tablist", { name: "Overview view" });
    await views.getByRole("tab", { name: "List" }).click();
    const waiting = page.locator("[data-overview-needs-row]").first();
    await expect(waiting).toBeVisible({ timeout: 20_000 });
    const rowAsk = waiting.getByRole("button", { name: "Ask Ada", exact: true });
    await rowAsk.hover();
    await expect(page.getByRole("tooltip")).toHaveText("Ask Ada");
    await expect(page.getByRole("button", { name: "Ask Supervisor" })).toHaveCount(0);
    await views.getByRole("tab", { name: "Board" }).click();
    const cardAsk = page
      .locator('[data-board-column="Needs you"] [data-board-card]')
      .first()
      .getByRole("button", { name: "Ask Ada", exact: true });
    await cardAsk.hover();
    await expect(page.getByRole("tooltip")).toHaveText("Ask Ada");
    // The Needs you popup's reply box.
    await row.locator("[data-needs-you-label]").click();
    const popup = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(popup).toBeVisible();
    await expect(popup.getByPlaceholder("Message Ada")).toBeVisible();
    await expect(popup.getByRole("button", { name: "Send to Ada" })).toBeAttached();
    await page.keyboard.press("Escape");
  } finally {
    await setSupervisorLook(URL, DEFAULT_LOOK, "Supervisor");
    await seeded();
  }
});
