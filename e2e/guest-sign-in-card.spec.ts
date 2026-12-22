import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, signedIn, test } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { cardContrast } from "./support/card-contrast.ts";
import { BEFORE_ZONE, columnOf, expectNoHardLine } from "./support/edge-pixels.ts";
import { openSettingsPage } from "./support/settings-pages.ts";
import { skipSetup } from "./support/setup.ts";

/** No saved session, and a control plane that knows nobody. */
async function asGuest(page: Page) {
  await skipSetup(page);
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, json: { message: "Authentication required" } }),
  );
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
}

const card = (page: Page) =>
  page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("region", { name: "Sign in to Concors" });

async function box(item: Locator) {
  const found = await item.boundingBox();
  if (!found) throw new Error("Expected it on screen");
  return found;
}

test("a guest is offered sign-in above the account row, and it opens the sign-in screen", async ({
  page,
}) => {
  await asGuest(page);
  await expect(card(page).getByText("Sign in to Concors")).toBeVisible();
  await expect(card(page).getByText("Use cloud machines and Concors on your phone.")).toBeVisible();

  const account = page.getByRole("button", { name: "Using this computer without an account" });
  const cardBox = await box(card(page));
  expect(cardBox.y + cardBox.height).toBeLessThanOrEqual((await box(account)).y);

  await card(page).getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Concors" })).toBeVisible();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(card(page)).toBeVisible();
});

test("dismissing the card stays dismissed after a reload, and the account menu keeps Sign in", async ({
  page,
}) => {
  await asGuest(page);
  await card(page).getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(card(page)).toHaveCount(0);

  await page.reload();
  const account = page.getByRole("button", { name: "Using this computer without an account" });
  await expect(account).toBeVisible();
  await expect(card(page)).toHaveCount(0);

  await account.click();
  await expect(page.getByRole("menuitem", { name: "Sign in", exact: true })).toBeVisible();
});

test("the card is reached by Tab, and dismissing it leaves focus on the account row", async ({
  page,
}) => {
  await asGuest(page);
  const dismiss = card(page).getByRole("button", { name: "Dismiss", exact: true });
  await expect(dismiss).toBeVisible();
  // Start beside the card: the workspace and discovered previews can add any number of tab stops.
  const signIn = card(page).getByRole("button", { name: "Sign in", exact: true });
  await signIn.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(dismiss).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(signIn).toBeFocused();
  const account = page.getByRole("button", { name: "Using this computer without an account" });
  // The iOS announcement follows this card; moving back from Sign in still reaches its dismiss.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(card(page)).toHaveCount(0);
  await expect(account).toBeFocused();
});

test("the card goes away with the sidebar and comes back with it", async ({ page }) => {
  await asGuest(page);
  await expect(card(page)).toBeVisible();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(card(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(card(page)).toBeVisible();
});

test("in the shortest window the list scrolls under the card, clear of it at its end, and the account row stays", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-guest-card-"));
  try {
    await page.setViewportSize({ width: 1200, height: 600 });
    await asGuest(page);
    for (let index = 1; index <= 10; index++) {
      const folder = join(directory, String(index));
      await mkdir(folder);
      await seedProject(page, `Project ${index}`, folder);
    }
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const last = sidebar.getByText("Project 10");
    await expect(last).toBeAttached();

    const account = page.getByRole("button", { name: "Using this computer without an account" });
    const list = sidebar.locator("[data-sidebar-list]");
    expect(await list.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    // No scroll bar, and still scrolled by the wheel, over the card as over the rows.
    expect(await list.evaluate((node) => node.offsetWidth - node.clientWidth)).toBe(0);
    await card(page).hover();
    // The last workspace's row may still be opening its room.
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, 2000);
        return list.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop);
      })
      .toBeLessThanOrEqual(1);
    const listBox = await box(list);
    const cardBox = await box(card(page));
    const accountBox = await box(account);
    const lastBox = await box(last);
    expect(listBox.y + listBox.height).toBeGreaterThan(cardBox.y + cardBox.height - 1);
    expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(cardBox.y);
    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(accountBox.y);
    expect(accountBox.y + accountBox.height).toBeLessThanOrEqual(600);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the selected row goes under the cards, blurred, and their text stays readable over it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-guest-fade-"));
  try {
    await page.setViewportSize({ width: 1200, height: 700 });
    // Only the two cards a guest meets: after a whole suite the machine is also near its chat limit.
    await page.addInitScript(() => localStorage.setItem("concors.chatLimitKeptAt", "9999"));
    await asGuest(page);
    for (let index = 1; index <= 10; index++) {
      const folder = join(directory, String(index));
      await mkdir(folder);
      await seedProject(page, `Workspace ${index}`, folder);
    }
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const list = sidebar.locator("[data-sidebar-list]");
    const cards = sidebar.locator('[data-slot="sidebar-card"]');
    await expect(cards).toHaveCount(2);
    // The last workspace's tab is the selected row: ink in light.
    const selected = sidebar.locator(".ds-row-selected").last();
    // The sidebar where nothing is drawn: left of every row.
    const bare = { x: 2, y: 300 };
    for (const colorScheme of ["light", "dark"] as const)
      for (const reducedMotion of ["no-preference", "reduce"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion });
        // Behind the glass the row is seen but has no edge: no step from one pixel to the next is
        // as much as a tenth of the row's own.
        const card = await box(cards.first());
        await expect
          .poll(async () => {
            const away = (await box(selected)).y - card.y - 4;
            await list.evaluate((node, by) => (node.scrollTop += by), away);
            return Math.abs(away);
          })
          .toBeLessThan(1);
        await page.mouse.move(900, 400);
        await page.waitForTimeout(200);
        // Inside the card's right edge, beyond the text and dismiss icon.
        const x = card.x + card.width - 8;
        const steps = await columnOf(page, x, card.y + 4, card.y + card.height - 4, bare);
        const where = `${colorScheme}, ${reducedMotion}: ${steps.join(" ")}`;
        expect(Math.max(...steps) - Math.min(...steps), where).toBeGreaterThan(1);
        for (const [index, step] of steps.entries())
          if (index) expect(Math.abs(step - (steps[index - 1] ?? 0)), where).toBeLessThan(16);
        let worst = { text: "", contrast: 21, at: 0 };
        // From just above the fade to the far end of the second card.
        for (let at = -40; at <= 200; at += 20) {
          const [row, card] = [await box(selected), await box(cards.first())];
          await list.evaluate((node, by) => (node.scrollTop += by), row.y - card.y - at);
          await page.mouse.move(900, 400);
          await page.waitForTimeout(200);
          for (const card of await cards.all())
            for (const found of await cardContrast(card))
              if (found.contrast < worst.contrast)
                worst = { text: found.text, contrast: found.contrast, at };
        }
        const read = `${colorScheme}, ${reducedMotion}: ${JSON.stringify(worst)}`;
        test.info().annotations.push({ type: "contrast", description: read });
        expect(worst.contrast, read).toBeGreaterThanOrEqual(4.5);
      }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a selected row halfway into the sidebar's fade dissolves, with no line where the fade starts", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-guest-line-"));
  try {
    await page.setViewportSize({ width: 1200, height: 560 });
    await asGuest(page);
    for (let index = 1; index <= 10; index++) {
      const folder = join(directory, String(index));
      await mkdir(folder);
      await seedProject(page, `Workspace ${index}`, folder);
    }
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const list = sidebar.locator("[data-sidebar-list]");
    // With no card over it the list fades at its own end.
    const cards = sidebar.locator('[data-slot="sidebar-card"]');
    while (await cards.count()) {
      const left = (await cards.count()) - 1;
      await cards
        .first()
        .getByRole("button", { name: /^Dismiss/ })
        .click();
      await expect(cards).toHaveCount(left);
    }
    // One with rows after it: the last can never be in the fade, which is only there for more.
    const rows = sidebar.getByRole("button", { name: /^Terminal/ });
    await rows.nth((await rows.count()) - 6).click();
    const selected = sidebar.locator(".ds-row-selected").last();
    const blur = list.locator("xpath=..").locator('[data-edge-blur="end"]');
    for (const colorScheme of ["light", "dark"] as const)
      for (const reducedMotion of ["no-preference", "reduce"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
        const place = (await box(selected)).y - (await box(blur)).y + BEFORE_ZONE + 2;
        await list.evaluate((node, by) => (node.scrollTop += by), place);
        const zone = await box(blur);
        expect(zone.height).toBe(32);
        await page.emulateMedia({ colorScheme, reducedMotion });
        await page.mouse.move(900, 400);
        await page.waitForTimeout(200);
        const row = await box(selected);
        const bare = { x: 2, y: 300 };
        // Between the row's name and its time.
        const x = row.x + row.width * 0.6;
        const steps = await columnOf(page, x, zone.y - BEFORE_ZONE, zone.y + zone.height, bare);
        expectNoHardLine(steps, row.y + row.height - zone.y, `${colorScheme}, ${reducedMotion}`);
      }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("Settings → Account offers a sign-in button as wide as its label, centred under its text", async ({
  page,
}) => {
  await asGuest(page);
  await openSettingsPage(page, "Account");
  const section = page.getByRole("region", { name: "Account" });
  const text = await box(section.getByText("Buy a machine, connect a server or link GitHub."));
  const button = await box(section.getByRole("button", { name: "Sign in", exact: true }));
  expect(button.height).toBe(40);
  expect(button.width).toBeLessThan(100);
  expect(Math.abs(button.x + button.width / 2 - (text.x + text.width / 2))).toBeLessThanOrEqual(1);
  expect(button.y).toBeGreaterThan(text.y + text.height);
});

test("someone signed in never sees the card, nor does anyone while their session is checked", async ({
  page,
}) => {
  await signedIn(page);
  const { promise: held, resolve: answer } = Promise.withResolvers<undefined>();
  await page.route("**/api/v1/me", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);

  answer(undefined);
  await expect(page.getByRole("button", { name: /^Account: / })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test("a saved session that cannot be checked never shows the card", async ({ page }) => {
  await skipSetup(page);
  await page.addInitScript(() =>
    localStorage.setItem("concors.auth.session-token.v1", "saved-token"),
  );
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 503, json: { message: "Down" } }),
  );
  await page.goto("/");
  await expect(page.getByText("Your saved session could not be checked.")).toBeVisible();
  await expect(page.getByText("Use cloud machines and Concors on your phone.")).toHaveCount(0);
});
