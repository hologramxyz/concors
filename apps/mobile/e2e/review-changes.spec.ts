import { expect, test, type Locator, type Page } from "@playwright/test";
import { SESSION_CHANGES_FLAG } from "../src/demo/changes";

/**
 * Review changes on a phone: the header counts the chat's uncommitted files, and the count opens
 * desktop's Review changes panel over the chat, where Commit and Open PR work as on desktop. The
 * demo's commit and pull request are simulated (`src/demo/changes.ts`).
 */
const workspace = (page: Page) => page.frameLocator('iframe[title="Concors workspace"]');
const shots = process.env["CONCORS_CHANGES_SHOTS"];
async function shot(page: Page, name: string) {
  const options = { animations: "disabled" as const };
  await page.screenshot({ ...options, path: test.info().outputPath(`${name}.png`) });
  if (shots) await page.screenshot({ ...options, path: `${shots}/${name}.png` });
}

async function box(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error("Element is not visible");
  return bounds;
}

async function open(page: Page, flags = `&${SESSION_CHANGES_FLAG}`) {
  await page.goto(`/?view=workspaces${flags}`);
  await page.getByRole("button", { name: "Explore demo" }).click();
  const ui = workspace(page);
  await expect(ui.getByRole("textbox", { name: "Message Codex" })).toBeVisible();
  return ui;
}

test("the header counts a chat's changes and opens Review changes, which commits them", async ({
  page,
}) => {
  const ui = await open(page);
  const header = ui.locator(".mobile-header");
  const button = header.getByRole("button", { name: "Review changes, 2 files changed" });
  await expect(button).toBeVisible();
  await expect(button).toHaveText("2 files");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  // It sits in the header's row, between the workspace name and Files, without pushing either out.
  const row = await box(header.locator(".mobile-header-row"));
  const files = await box(header.getByRole("button", { name: "Project files" }));
  const pill = await box(button);
  const name = await box(header.getByRole("button", { name: /^Workspace: / }));
  expect(name.x + name.width).toBeLessThanOrEqual(pill.x);
  expect(pill.x + pill.width).toBeLessThanOrEqual(files.x);
  expect(files.x + files.width).toBeLessThanOrEqual(row.x + row.width + 0.5);
  await shot(page, "phone-review-changes-header");

  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  const panel = ui.getByRole("complementary", { name: "Review changes" });
  await expect(panel).toBeVisible();
  const list = panel.getByRole("list", { name: "Changed files" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list).toContainText("apps/mobile/src/launch/checklist.ts");
  // The panel takes the chat's whole width on a phone.
  const pane = await box(ui.locator(".mobile-pane"));
  expect((await box(panel)).width).toBeGreaterThan(pane.width - 2);
  await expect(panel.getByRole("textbox", { name: "Commit message" })).toHaveValue("Mobile launch");
  await shot(page, "phone-review-changes-panel");

  await panel
    .getByRole("button", { name: "Show changes in apps/mobile/src/launch/notes.md" })
    .click();
  await expect(panel).toContainText("+# Launch notes");
  await shot(page, "phone-review-changes-diff");

  await panel.getByRole("button", { name: "Commit", exact: true }).click();
  await expect(panel.getByRole("status", { name: "Review result" })).toContainText(
    "Committed 2 files to main.",
  );
  // Nothing left to review: the count goes, and the pill stays only to close the open panel.
  await expect(header.getByRole("button", { name: "Review changes", exact: true })).toHaveText(
    "Review",
  );
  await shot(page, "phone-review-changes-committed");
  await header.getByRole("button", { name: "Review changes", exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(header.getByRole("button", { name: /^Review changes/ })).toHaveCount(0);
  await expect(ui.getByRole("textbox", { name: "Message Codex" })).toBeVisible();
});

test("Open PR from the phone makes a branch and reports the pull request", async ({ page }) => {
  const ui = await open(page);
  await ui.getByRole("button", { name: "Review changes, 2 files changed" }).click();
  const panel = ui.getByRole("complementary", { name: "Review changes" });
  await panel.getByRole("button", { name: "Open PR", exact: true }).click();
  // The demo folder is on main, so the pull request needs a branch of its own.
  await expect(panel.getByRole("textbox", { name: "Branch" })).toHaveValue("mobile-launch");
  await shot(page, "phone-review-changes-open-pr");
  await panel.getByRole("button", { name: "Open pull request", exact: true }).click();
  await expect(panel.getByRole("status", { name: "Review result" })).toContainText(
    "Opened pull request #128",
  );
  await expect(ui.getByRole("button", { name: /^Review changes, / })).toHaveCount(0);
  await shot(page, "phone-review-changes-pull-request");
});

test("a chat without changes, or a machine that does not track them, shows no count", async ({
  page,
}) => {
  const ui = await open(page, "");
  await expect(
    ui.locator(".mobile-header").getByRole("button", { name: "Project files" }),
  ).toBeVisible();
  await expect(ui.getByRole("button", { name: /^Review changes/ })).toHaveCount(0);
});

test("the count leaves the workspace name room on a 320-point-wide phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const ui = await open(page);
  const header = ui.locator(".mobile-header");
  const pill = await box(header.getByRole("button", { name: /^Review changes, / }));
  const name = await box(header.getByRole("button", { name: /^Workspace: / }));
  const files = await box(header.getByRole("button", { name: "Project files" }));
  expect(name.width).toBeGreaterThanOrEqual(80);
  expect(name.x + name.width).toBeLessThanOrEqual(pill.x);
  expect(pill.x + pill.width).toBeLessThanOrEqual(files.x);
  expect(files.x + files.width).toBeLessThanOrEqual(320);
  await shot(page, "phone-review-changes-narrow");
});
