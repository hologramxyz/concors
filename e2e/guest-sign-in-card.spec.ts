import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, signedIn, test } from "./signed-in.ts";
import { AGENT_SESSION_WARNING } from "../packages/protocol/src/index.ts";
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

test("guest footer has one full-width action per row without promotional cards", async ({
  page,
}) => {
  await asGuest(page);
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  const account = sidebar.getByRole("button", { name: "Settings" });
  const signIn = sidebar.getByRole("button", { name: "Sign in", exact: true });
  await expect(account).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await expect(sidebar.getByRole("region", { name: "Concors for iOS" })).toHaveCount(0);
  await account.hover();
  const a = await box(account);
  await signIn.hover();
  const b = await box(signIn);
  await expect(account).toHaveText("Settings");
  const explore = await box(sidebar.getByRole("button", { name: "Explore Concors" }));
  expect(explore.y + explore.height).toBeLessThanOrEqual(a.y);
  expect(a.y + a.height).toBeLessThanOrEqual(b.y);
  for (const row of [a, b]) {
    expect(row.x).toBe(explore.x);
    expect(row.width).toBe(explore.width);
  }
  await account.focus();
  await page.keyboard.press("Tab");
  await expect(signIn).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Sign in to Concors" })).toBeVisible();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(signIn).toBeVisible();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(signIn).toHaveCount(0);
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(signIn).toBeVisible();
});

test("project and chat labels line up in both themes", async ({ page }, testInfo) => {
  const folder = await mkdtemp(join(tmpdir(), "concors-sidebar-align-"));
  try {
    await page.setViewportSize({ width: 1000, height: 600 });
    await asGuest(page);
    await seedProject(page, "Project 2", folder, { initialPane: "default" });
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const project = sidebar.getByText("Project 2", { exact: true });
    const chat = sidebar.getByText("New chat", { exact: true });
    await expect(chat).toBeVisible();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width: colorScheme === "light" ? 680 : 1000, height: 600 });
      await project.hover();
      await expect
        .poll(async () => Math.abs((await box(project)).x - (await box(chat)).x))
        .toBeLessThan(1);
      expect(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      const toolbar = page.locator("[data-workspace-tab-row]");
      const pane = page.getByRole("region", { name: "Agent pane", exact: true });
      const actions = { name: "Pane actions", exact: true };
      if (colorScheme === "dark") {
        await expect(toolbar.getByRole("button", actions)).toBeVisible();
        await expect(toolbar.getByRole("button", { name: "Close pane" })).toHaveCount(0);
        await expect(toolbar.getByRole("button", { name: /^Close .+ tab$/ })).toHaveCount(1);
        await expect(pane.locator("header")).toHaveCount(0);
      } else {
        await expect(pane.getByRole("button", actions)).toBeVisible();
      }
      await page.mouse.move(400, 300);
      await page.screenshot({
        path: testInfo.outputPath("workspace-" + colorScheme + ".png"),
        animations: "disabled",
      });
      await sidebar.screenshot({
        path: testInfo.outputPath("sidebar-" + colorScheme + ".png"),
        animations: "disabled",
      });
    }
    await page.getByRole("button", { name: "Pane actions" }).click();
    await page.getByRole("menuitem", { name: "Rename pane" }).click();
    const input = page.getByRole("textbox", { name: "Pane name" });
    await input.fill("Release notes");
    await input.press("Enter");
    await expect(page.locator("[data-workspace-tab-row]")).toContainText("Release notes");
    await page.getByRole("button", { name: "Pane actions" }).click();
    await page.getByRole("menuitem", { name: "Split horizontally" }).click();
    await expect(page.locator("[data-pane-id]:visible > div > header")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Close pane" })).toHaveCount(2);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("the project list scrolls clear of Explore and the account row in a short window", async ({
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

    const account = page.getByRole("button", { name: "Settings" });
    const list = sidebar.locator("[data-sidebar-list]");
    expect(await list.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    // The list scrolls with the wheel without a visible scroll bar.
    expect(await list.evaluate((node) => node.offsetWidth - node.clientWidth)).toBe(0);
    await list.hover();
    // The last workspace's row may still be opening its room.
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, 2000);
        return list.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop);
      })
      .toBeLessThanOrEqual(1);
    const listBox = await box(list);
    const explore = await box(sidebar.getByRole("button", { name: "Explore Concors" }));
    const accountBox = await box(account);
    const lastBox = await box(last);
    expect(listBox.y + listBox.height).toBeLessThanOrEqual(explore.y);
    expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(explore.y);
    expect(explore.y + explore.height).toBeLessThanOrEqual(accountBox.y);
    expect(accountBox.x).toBe(explore.x);
    expect(accountBox.y + accountBox.height).toBeLessThanOrEqual(600);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the chat limit notice stays readable over the blurred selected row", async ({ page }) => {
  test.setTimeout(90_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-guest-fade-"));
  try {
    await page.setViewportSize({ width: 1200, height: 700 });
    // Model a full machine on this connection only, without creating saved chats on the daemon.
    await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
      const server = socket.connectToServer();
      let seeded = false;
      server.onMessage((raw) => {
        const event = JSON.parse(String(raw));
        if (!seeded && event.type === "agent.state") {
          seeded = true;
          const agents = Array.from({ length: AGENT_SESSION_WARNING }, () => ({
            ...event.agent,
            id: crypto.randomUUID(),
          }));
          socket.send(JSON.stringify({ type: "agent.list", agents }));
        }
        socket.send(raw);
      });
    });
    await asGuest(page);
    for (let index = 1; index <= 10; index++) {
      const folder = join(directory, String(index));
      await mkdir(folder);
      await seedProject(page, `Workspace ${index}`, folder);
    }
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const list = sidebar.locator("[data-sidebar-list]");
    const cards = sidebar.locator('[data-slot="sidebar-card"]');
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await expect(cards).toHaveCount(1);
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
        // From just above the fade to the bottom of the notice.
        for (let at = -40; at <= card.height; at += 20) {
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
  await openSettingsPage(page, "Concors account");
  const section = page.getByRole("region", { name: "Concors account" });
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
