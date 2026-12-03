import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { test as base, expect, signedIn } from "./signed-in.ts";
import { seedOverview } from "./support/overview-fixture.ts";

const URL = "ws://127.0.0.1:7429/ws";

/** The screen as it is, dark and then light; the fade between them is waited out. */
async function shots(page: Page, name: string) {
  // Kept with the run's output unless a folder is named, as the real-app shots for a review are.
  const directory = process.env["CONCORS_OVERVIEW_SHOTS"] ?? test.info().outputDir;
  await mkdir(directory, { recursive: true });
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(directory, `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: null });
}

/** Overview from the sidebar, where the app also opens. */
async function toOverview(page: Page) {
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: /^Overview/ })
    .click();
  const overview = page.getByTestId("overview-page");
  await expect(overview).toBeVisible();
  return overview;
}

async function openOverview(page: Page) {
  await signedIn(page, "Tong", undefined, { supervisorLanding: true });
  await page.goto("/");
  for (const name of ["Dismiss account connection", "Dismiss iOS app announcement"]) {
    const dismiss = page.getByRole("button", { name });
    if (await dismiss.isVisible()) await dismiss.click();
  }
  return toOverview(page);
}

// The sessions are seeded after the page's daemons are cleared, for every test.
const test = base.extend<{ seeded: Awaited<ReturnType<typeof seedOverview>> }>({
  seeded: async ({ page }, use) => {
    void page;
    const fixture = await seedOverview(URL);
    await use(fixture);
    await fixture.cleanup();
  },
});

const cardOf = (region: Locator, chat: string) =>
  region
    .locator("[data-overview-card]")
    .filter({ has: region.page().getByText(chat, { exact: true }) });

test("Overview lists every session as a card beside the Supervisor chat", async ({
  page,
  seeded,
}) => {
  void seeded;
  test.setTimeout(90_000);
  const overview = await openOverview(page);
  const needs = overview.getByRole("region", { name: "Needs you" });
  await expect(needs.locator("[data-overview-card]")).toHaveCount(3);
  await expect(page.getByTestId("supervisor-panel")).toBeVisible();

  // An approval: the plain sentence, then the command in monospace, then its state line.
  const changelog = cardOf(needs, "Changelog page");
  await expect(changelog).toContainText("Concors site /");
  await expect(changelog.locator("[data-overview-command]")).toHaveText("pnpm test");
  await expect(changelog.getByRole("button", { name: "1 file changed" })).toBeVisible();
  await expect(changelog.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
  await expect(changelog.getByRole("button", { name: "Decline", exact: true })).toBeVisible();
  // A question offers its answers, a paused queue its queue.
  const launch = cardOf(needs, "Launch post");
  await expect(launch.getByRole("button", { name: "Pick answer" })).toBeVisible();
  const growth = cardOf(needs, "Growthooor");
  await expect(growth).toContainText(
    "Growthooor has one message waiting because its queue is paused.",
  );
  await expect(growth).toContainText("Then draft the signup email for Thursday");
  await expect(growth.getByRole("button", { name: "Review queue" })).toBeVisible();

  await expect(overview.getByRole("region", { name: "Working" })).toContainText("QA Engineer");
  const review = overview.getByRole("region", { name: "Ready for review" });
  await expect(
    cardOf(review, "Pricing page fix").getByRole("button", { name: "4 files changed" }),
  ).toBeVisible();
  // Done starts folded; its heading opens it.
  const done = overview.getByRole("region", { name: "Done" });
  await expect(done.getByRole("button", { name: "Open Hiring notes" })).toBeHidden();
  await shots(page, "d01-list");
  await done.getByRole("button", { name: "Done", exact: true }).click();
  await expect(done.getByRole("button", { name: "Open Hiring notes" })).toBeVisible();
  await done.getByRole("button", { name: "Open Hiring notes" }).scrollIntoViewIfNeeded();
  await shots(page, "d06-done-open");

  // The chat's name opens the chat.
  await changelog.getByRole("link", { name: "Changelog page", exact: true }).click();
  await expect(overview).toHaveCount(0);
});

test("A Needs you card opens its review card and steps through the others", async ({
  page,
  seeded,
}) => {
  void seeded;
  test.setTimeout(90_000);
  const overview = await openOverview(page);
  const needs = overview.getByRole("region", { name: "Needs you" });
  await needs.getByRole("button", { name: "Review Changelog page" }).click();
  const card = page.getByRole("dialog", { name: "Review Needs you item" });
  await expect(card.getByRole("status")).toHaveText("Needs you 1 of 3");
  await expect(card.getByRole("button", { name: "Previous item" })).toBeDisabled();
  await expect(needs.getByRole("button", { name: "Review Changelog page" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await shots(page, "d02-review-card");
  await card.getByRole("button", { name: "Next item" }).click();
  await expect(card.getByRole("status")).toHaveText("Needs you 2 of 3");
  await card.getByRole("button", { name: "Next item" }).click();
  await expect(card.getByRole("status")).toHaveText("Needs you 3 of 3");
  await expect(card.getByRole("button", { name: "Next item" })).toBeDisabled();
  await card.getByRole("button", { name: "Previous item" }).click();
  await expect(card.getByRole("status")).toHaveText("Needs you 2 of 3");
  // The keyboard's arrows step the same way, and stop at the ends.
  await page.keyboard.press("ArrowUp");
  await expect(card.getByRole("status")).toHaveText("Needs you 1 of 3");
  await page.keyboard.press("ArrowUp");
  await expect(card.getByRole("status")).toHaveText("Needs you 1 of 3");
  await page.keyboard.press("ArrowDown");
  await expect(card.getByRole("status")).toHaveText("Needs you 2 of 3");
  await card.getByRole("button", { name: "Close review" }).click();
  await expect(card).toHaveCount(0);
});

test("The Supervisor panel folds, and Ask Supervisor brings it back", async ({ page, seeded }) => {
  void seeded;
  test.setTimeout(90_000);
  const overview = await openOverview(page);
  const panel = page.getByTestId("supervisor-panel");
  const header = page.locator("header");
  await expect(header.getByRole("button", { name: "Ask Supervisor" })).toHaveCount(0);
  await page.getByRole("button", { name: "Fold Supervisor" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Supervisor, folded" })).toBeVisible();
  await shots(page, "d03-supervisor-folded");
  await header.getByRole("button", { name: "Ask Supervisor" }).click();
  const composer = panel.getByRole("textbox", { name: "Message Codex", exact: true });
  await expect(composer).toBeFocused();
  await expect(header.getByRole("button", { name: "Ask Supervisor" })).toHaveCount(0);

  // Asking about a card mentions its chat in the Supervisor's message.
  await page.getByRole("button", { name: "Fold Supervisor" }).click();
  await cardOf(overview.getByRole("region", { name: "Needs you" }), "Changelog page")
    .getByRole("button", { name: "Ask Supervisor" })
    .click();
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue("@Changelog page ");
  await composer.fill("");
  // The choice is kept: open after a reload.
  await page.reload();
  await toOverview(page);
  await expect(page.getByTestId("supervisor-panel")).toBeVisible();
});

test("Board shows a column per stage, Done and Supervisor folded", async ({ page, seeded }) => {
  void seeded;
  test.setTimeout(90_000);
  const overview = await openOverview(page);
  const layout = overview.getByRole("tablist", { name: "Overview layout" });
  await expect(layout.getByRole("tab", { name: "List" })).toHaveAttribute("aria-selected", "true");
  await layout.getByRole("tab", { name: "Board" }).click();
  await expect(overview.locator("[data-overview-board]")).toBeVisible();
  for (const [name, count] of [
    ["Needs you", 3],
    ["Working", 1],
    ["Ready for review", 1],
  ] as const)
    await expect(
      overview.getByRole("region", { name, exact: true }).locator("[data-overview-card]"),
    ).toHaveCount(count);
  // Done is a thin folded column, and the Supervisor starts folded on the board.
  const folded = overview.getByRole("region", { name: "Done, folded" });
  await expect(folded.getByRole("button", { name: /^Open Done, \d+$/ })).toBeVisible();
  await expect(page.getByTestId("supervisor-panel")).toHaveCount(0);
  await shots(page, "b01-board");

  await page.getByRole("button", { name: "Open Supervisor" }).click();
  await expect(page.getByTestId("supervisor-panel")).toBeVisible();
  await shots(page, "b02-board-supervisor-open");
  await page.getByRole("button", { name: "Fold Supervisor" }).click();

  await folded.getByRole("button", { name: /^Open Done, \d+$/ }).click();
  const done = overview.getByRole("region", { name: "Done", exact: true });
  await expect(done.getByRole("button", { name: "Open Hiring notes" })).toBeVisible();
  await shots(page, "b03-done-open");
  await done.getByRole("button", { name: "Fold Done" }).click();
  await expect(overview.getByRole("region", { name: "Done, folded" })).toBeVisible();

  // The review card opens beside a board card too.
  await overview.getByRole("button", { name: "Review Launch post" }).click();
  await expect(
    page.getByRole("dialog", { name: "Review Needs you item" }).getByRole("status"),
  ).toHaveText("Needs you 2 of 3");
  await shots(page, "b04-board-review-card");
  await page.keyboard.press("Escape");

  // The layout is remembered; back on the list, the Supervisor is open again.
  await page.reload();
  await toOverview(page);
  await expect(page.getByTestId("overview-page").locator("[data-overview-board]")).toBeVisible();
  await expect(page.getByTestId("supervisor-panel")).toHaveCount(0);
  await page
    .getByTestId("overview-page")
    .getByRole("tablist", { name: "Overview layout" })
    .getByRole("tab", { name: "List" })
    .click();
  await expect(page.getByTestId("supervisor-panel")).toBeVisible();
});

test("Allow once answers an approval from its card", async ({ page, seeded }) => {
  void seeded;
  test.setTimeout(90_000);
  const overview = await openOverview(page);
  const needs = overview.getByRole("region", { name: "Needs you" });
  await cardOf(needs, "Changelog page")
    .getByRole("button", { name: "Allow once", exact: true })
    .click();
  await expect(needs.locator("[data-overview-card]")).toHaveCount(2);
  await expect(cardOf(needs, "Changelog page")).toHaveCount(0);
});

test("In a narrow window the Supervisor folds, and opens over the list", async ({
  page,
  seeded,
}) => {
  void seeded;
  test.setTimeout(90_000);
  const overview = await openOverview(page);
  const needs = overview.getByRole("region", { name: "Needs you" });
  await expect(needs.locator("[data-overview-card]")).toHaveCount(3);
  await expect(page.getByTestId("supervisor-panel")).toBeVisible();
  // Narrower, the open Supervisor folds away and the cards get the page's width.
  await page.setViewportSize({ width: 700, height: 844 });
  await expect(page.getByTestId("supervisor-panel")).toHaveCount(0);
  const card = cardOf(needs, "Changelog page");
  await expect.poll(async () => (await card.boundingBox())?.width ?? 0).toBeGreaterThan(400);
  // Asking opens it over the list, and folding it shows the list again.
  await page.locator("header").getByRole("button", { name: "Ask Supervisor" }).click();
  const panel = page.getByRole("complementary", { name: "Supervisor", exact: true });
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("supervisor-panel")).toBeVisible();
  const [over, list] = [await panel.boundingBox(), await overview.boundingBox()];
  expect(over?.width).toBeCloseTo(list?.width ?? 0, 0);
  await panel.getByRole("button", { name: "Fold Supervisor" }).click();
  await expect(panel).toHaveCount(0);
  await expect(card).toBeVisible();
  // Wide again, the panel is beside the list as it was left.
  await page.setViewportSize({ width: 1360, height: 850 });
  await expect(page.getByTestId("supervisor-panel")).toBeVisible();
});

test("Overview's title row keeps one height, Supervisor open, folded or on the board", async ({
  page,
  seeded,
}) => {
  void seeded;
  test.setTimeout(90_000);
  const overview = await openOverview(page);
  await expect(page.getByTestId("supervisor-panel")).toBeVisible();
  const titleRow = page.locator("header").filter({ hasText: "Overview" }).first();
  const height = async () => (await titleRow.boundingBox())?.height ?? 0;
  const open = await height();
  // Folded, the title row gains Ask Supervisor and keeps its height; so it does on the board.
  await page.getByRole("button", { name: "Fold Supervisor" }).click();
  await expect(titleRow.getByRole("button", { name: "Ask Supervisor" })).toBeVisible();
  expect(await height()).toBeCloseTo(open, 0);
  await overview
    .getByRole("tablist", { name: "Overview layout" })
    .getByRole("tab", { name: "Board" })
    .click();
  await expect(overview.locator("[data-overview-board]")).toBeVisible();
  expect(await height()).toBeCloseTo(open, 0);
});

test("Board columns fit a 900 pixel window beside the folded Supervisor", async ({
  page,
  seeded,
}) => {
  void seeded;
  test.setTimeout(90_000);
  const overview = await openOverview(page);
  await overview
    .getByRole("tablist", { name: "Overview layout" })
    .getByRole("tab", { name: "Board" })
    .click();
  await page.setViewportSize({ width: 900, height: 850 });
  const columns = overview.locator("[data-overview-columns]");
  await expect(columns).toBeVisible();
  await expect
    .poll(() => columns.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
  for (const name of ["Needs you", "Working", "Ready for review"])
    await expect(columns.getByRole("region", { name })).toBeInViewport({ ratio: 1 });
  await expect(columns.getByRole("button", { name: /^Open Done/ })).toBeInViewport({ ratio: 1 });
});

test("A paused queue's card keeps its label apart, and its message ends at the card's edge", async ({
  page,
  seeded,
}) => {
  void seeded;
  test.setTimeout(90_000);
  const overview = await openOverview(page);
  const needs = overview.getByRole("region", { name: "Needs you" });
  await page.setViewportSize({ width: 390, height: 844 });
  // The title bar keeps Ask Supervisor's face only, so "Overview" beside it is not cut off.
  const title = page.locator("header").getByRole("heading", { name: "Overview" });
  await expect.poll(() => title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(
    page.locator("header").getByRole("button", { name: "Ask Supervisor" }),
  ).toBeVisible();
  const growth = cardOf(needs, "Growthooor");
  const queued = growth.locator("[data-overview-queued]");
  await expect(queued.locator("span").first()).toHaveText("Queued:");
  await expect(queued.locator("span").last()).toHaveText(/^Then draft the signup email/);
  await expect
    .poll(async () => {
      const [line, box] = [await queued.boundingBox(), await growth.boundingBox()];
      return !!line && !!box && line.x + line.width <= box.x + box.width;
    })
    .toBe(true);
  // Too long for the card: it ends early instead of running past it.
  expect(
    await queued
      .locator("span")
      .last()
      .evaluate((el) => el.scrollWidth > el.clientWidth),
  ).toBe(true);
});
