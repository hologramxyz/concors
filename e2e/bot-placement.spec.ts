import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { chooseProvider } from "./support/agents";
import { expect, signedIn, test } from "./signed-in";
import { seedProject } from "./support/projects";

const user = "e2e-user";
const team = { id: "pilot", name: "Studio", owner: user };
const lastAt = "2026-12-19T12:00:00.000Z";

// A team with these bots, each with its own chat; the first has a message in it.
async function studio(page: Page, names: string[], some: Record<string, object> = {}) {
  const bots = names.map((name) => ({
    id: name,
    name,
    owner: user,
    model: "fixture",
    sharedWith: [],
    canDm: true,
    ...some[name],
  }));
  const rooms = bots.map((bot, index) => ({
    id: `${bot.id}-chat`,
    name: bot.name,
    kind: "dm",
    people: [user],
    bots: [bot.id],
    ...(index === 0 ? { lastAt } : {}),
  }));
  await page.route("**/api/v1/team/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          personalSpaceId: null,
          teams: [team],
          invitations: [],
          models: ["fixture"],
          held: 0,
          spent: 0,
          micros: 1000000,
          turnReserve: 250000,
          ledger: [],
        },
      });
    if (path.endsWith("/pilot"))
      return route.fulfill({
        json: {
          members: [{ id: user, name: "Maya" }],
          rooms,
          bots,
          tasks: [],
          artifacts: [],
          pulls: [],
        },
      });
    const room = rooms.find((candidate) => path.endsWith(`/rooms/${candidate.id}`));
    if (room)
      return route.fulfill({
        json: {
          messages: room.lastAt
            ? [
                {
                  id: "update",
                  botId: room.name,
                  userId: null,
                  text: "The launch checklist is ready for review.",
                  createdAt: lastAt,
                },
              ]
            : [],
          turns: [],
          actions: [],
        },
      });
    return route.fallback();
  });
  await page.goto("/?view=teams");
  await page.getByRole("button", { name: "Workspace: Personal", exact: true }).click();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
}

test("bots sit top right: pinned faces, the list behind +N, and a chat in a pinned sidebar", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await signedIn(page, "Maya", undefined, { teamPilot: true, botPlacement: "top" });
  await studio(page, ["orchestrator", "scribe", "research", "reviewer", "planner"]);
  const project = testInfo.outputPath("project");
  await mkdir(project, { recursive: true });
  await seedProject(page, "Website", project);

  const bar = page.getByRole("group", { name: "Bots", exact: true });
  // Three faces, each its own button, and the other two behind "+2". Nothing in the corner, and
  // no Manage bots in the left bar.
  await expect(bar.locator("[data-bot-face]")).toHaveCount(3);
  const more = bar.getByRole("button", { name: "2 more bots", exact: true });
  await expect(more).toHaveText("+2");
  await expect(page.locator("[data-bot-dock=float]")).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name: "Manage bots" }),
  ).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("top-closed.png"), animations: "disabled" });

  // The list: every bot by name, a pin on each, New bot and Manage bots at its end.
  await more.click();
  const list = page.getByRole("dialog", { name: "Bots", exact: true });
  await expect(list.getByRole("button", { name: "orchestrator", exact: true })).toBeVisible();
  await expect(list.getByRole("button", { name: /^Unpin /u })).toHaveCount(3);
  // A fourth waits for one to come off.
  await expect(list.getByRole("button", { name: "Pin planner", exact: true })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath("top-list.png"), animations: "disabled" });
  const first = await bar.locator("[data-bot-face]").first().getAttribute("aria-label");
  await list.getByRole("button", { name: `Unpin ${first}`, exact: true }).click();
  await expect(bar.locator("[data-bot-face]")).toHaveCount(2);
  await expect(bar.getByRole("button", { name: "3 more bots", exact: true })).toBeVisible();
  await list.getByRole("button", { name: `Pin ${first}`, exact: true }).click();
  await expect(bar.locator("[data-bot-face]")).toHaveCount(3);

  // Manage bots turns the same list into one that opens a bot's settings, with its way back.
  await list.getByRole("button", { name: "Manage bots", exact: true }).click();
  const managing = page.getByRole("dialog", { name: "Manage bots", exact: true });
  await expect(managing.getByRole("button", { name: /^(Pin|Unpin) /u })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("top-manage.png"), animations: "disabled" });
  await managing.getByRole("button", { name: "Back to bots", exact: true }).click();
  await expect(list.getByRole("button", { name: "New bot", exact: true })).toBeVisible();

  // A bot's chat is a sidebar the full height of the page, on its right edge.
  await list.getByRole("button", { name: "orchestrator", exact: true }).click();
  const chat = page.getByRole("region", { name: "orchestrator", exact: true });
  await expect(chat).toContainText("The launch checklist is ready for review.");
  const box = async (selector: string) =>
    (await page.locator(selector).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const panel = await box('[data-content-panel=""]');
  const side = await box("[data-bot-dock=top]");
  expect(side.height).toBe(panel.height);
  expect(side.x + side.width).toBe(panel.x + panel.width);
  await expect(page.locator("[data-bot-dock=top]")).toHaveAttribute("data-docked", "true");
  await expect(bar.getByRole("button", { name: "orchestrator", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({ path: testInfo.outputPath("top-open.png"), animations: "disabled" });
  await page.emulateMedia({ colorScheme: "light" });
  await page.screenshot({
    path: testInfo.outputPath("top-open-light.png"),
    animations: "disabled",
  });
  await page.emulateMedia({ colorScheme: "dark" });

  // Another face takes the sidebar; there is one chat at a time.
  await bar.getByRole("button", { name: "scribe", exact: true }).click();
  await expect(page.getByRole("region", { name: "scribe", exact: true })).toBeVisible();
  await expect(chat).toBeHidden();

  // A small window: the sidebar covers the page's right side until closed.
  await page.setViewportSize({ width: 1000, height: 760 });
  await expect(page.locator("[data-bot-dock=top]")).toHaveAttribute("data-docked", "false");
  await page.screenshot({
    path: testInfo.outputPath("top-open-small.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Close bot chat", exact: true }).click();
  await expect(page.locator("[data-bot-dock=top]")).toBeHidden();
  await page.setViewportSize({ width: 1360, height: 850 });

  // Appearance moves them to the corner, and back.
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Settings" })
    .getByRole("button", { name: "Appearance", exact: true })
    .click();
  await expect(bar).toBeHidden();
  const placement = page.getByRole("region", { name: "Bot placement", exact: true });
  await expect(placement).toContainText("Choose where your bots sit and how their chats open.");
  await expect(placement.getByRole("radio", { name: "Top right", exact: true })).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath("setting.png"), animations: "disabled" });
  await placement.getByText("Bottom right", { exact: true }).click();
  await page.getByRole("button", { name: "Back to app", exact: true }).click();
  await expect(page.locator("[data-bot-dock=float]")).toBeVisible();
  await expect(bar).toHaveCount(0);

  // Bottom right: chats rise from the foot of the page, side by side, left of the bots.
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/u });
  const openFloating = async (name: string) => {
    await launcher.click();
    await page
      .locator("[data-bot-dock=float]")
      .getByRole("button", { name, exact: true })
      .first()
      .click();
    await expect(page.getByRole("region", { name, exact: true })).toBeVisible();
  };
  await openFloating("orchestrator");
  // Beside one another while the page has the room; one at a time when it does not.
  await openFloating("scribe");
  await expect(page.getByRole("region", { name: "orchestrator", exact: true })).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFloating("orchestrator");
  await expect(page.getByRole("region", { name: "scribe", exact: true })).toBeVisible();
  await expect(launcher).toBeVisible();
  const rect = (name: string) =>
    page
      .getByRole("region", { name, exact: true })
      .evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect);
  const foot = await box('[data-content-panel=""]');
  const rail = (await launcher.boundingBox()) ?? { x: 0 };
  await expect
    .poll(async () => Math.round((await rect("orchestrator")).bottom))
    .toBe(Math.round(foot.y + foot.height));
  const [older, newer] = [await rect("scribe"), await rect("orchestrator")];
  expect(Math.round(older.bottom)).toBe(Math.round(newer.bottom));
  expect(older.right).toBeLessThanOrEqual(newer.left);
  expect(newer.right).toBeLessThanOrEqual(rail.x);
  expect(newer.width).toBe(512);
  await page.screenshot({ path: testInfo.outputPath("float.png"), animations: "disabled" });
  // The Bots list is wider than the rail it opens from. With no room left for both chats, the
  // older goes back to its icon with what was typed in it: none is cut off, and nothing scrolls.
  const scribe = page.getByRole("region", { name: "scribe", exact: true });
  await scribe.getByRole("textbox").fill("Half a thought");
  await launcher.click();
  await expect(scribe).toBeHidden();
  const row = page.locator("[data-bot-row]");
  await expect
    .poll(() => row.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBe(0);
  const [kept, edge] = [await rect("orchestrator"), await box("[data-bot-row]")];
  expect(kept.width).toBe(512);
  expect(kept.left).toBeGreaterThanOrEqual(edge.x);
  await page.screenshot({ path: testInfo.outputPath("float-list.png"), animations: "disabled" });
  await page
    .locator("[data-bot-dock=float]")
    .getByRole("button", { name: "scribe", exact: true })
    .first()
    .click();
  await expect(scribe.getByRole("textbox")).toHaveValue("Half a thought");
  // A third has no room beside them: the oldest goes back to its icon, and nothing scrolls.
  await openFloating("research");
  await expect(page.getByRole("region", { name: "orchestrator", exact: true })).toBeHidden();
  await expect(scribe).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("float-third.png"), animations: "disabled" });
});

test("with no bots, one New bot button top right opens the New bot dialog", async ({
  page,
}, testInfo) => {
  await signedIn(page, "Maya", undefined, { teamPilot: true, botPlacement: "top" });
  await studio(page, []);
  const bar = page.getByRole("group", { name: "Bots", exact: true });
  await expect(bar.getByRole("button")).toHaveCount(1);
  const first = bar.getByRole("button", { name: "New bot", exact: true });
  // Alone, the icon carries its words, and does what they say with no list in between.
  await expect(first).toHaveText("New bot");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({
      path: testInfo.outputPath(`top-empty-${colorScheme}.png`),
      animations: "disabled",
    });
  }
  await first.click();
  await expect(page.locator("[data-new-bot]")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Bots", exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("top-empty-new.png"), animations: "disabled" });
});

test("Manage bots opens a connected bot's chat for its owner, and leaves others' bots alone", async ({
  page,
}) => {
  await signedIn(page, "Maya", undefined, { teamPilot: true, botPlacement: "top" });
  await studio(page, ["orchestrator", "devin", "guest"], {
    devin: { externalProvider: "devin" },
    guest: { owner: "someone-else" },
  });
  const bar = page.getByRole("group", { name: "Bots", exact: true });
  const manage = async (open = false) => {
    if (!open) await bar.locator("[data-bot-more]").click();
    await page
      .getByRole("dialog", { name: "Bots", exact: true })
      .getByRole("button", { name: "Manage bots", exact: true })
      .click();
    return page.getByRole("dialog", { name: "Manage bots", exact: true });
  };
  const managing = await manage();
  await expect(managing.getByRole("button", { name: "guest", exact: true })).toBeDisabled();
  // A connected bot has no settings: its owner renames it from its chat, which opens.
  await managing.getByRole("button", { name: "devin", exact: true }).click();
  const chat = page.getByRole("region", { name: "devin", exact: true });
  await expect(chat).toBeVisible();
  // Chosen again while its chat is open, the chat stays.
  // The list is back on the bots when it opens again.
  await bar.locator("[data-bot-more]").click();
  await expect(page.getByRole("dialog", { name: "Bots", exact: true })).toBeVisible();
  await manage(true);
  await managing.getByRole("button", { name: "devin", exact: true }).click();
  await expect(managing).toBeHidden();
  await expect(chat).toBeVisible();
});

async function rectOf(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("not on screen");
  return found;
}

test("with bots top right, a page's actions follow its title and leave that corner to the bots", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signedIn(page, "Maya", undefined, { teamPilot: true, botPlacement: "top" });
  await studio(page, ["orchestrator", "scribe", "research", "reviewer", "planner"]);
  const header = page.locator("[data-page-header]");
  const actions = header.locator("[data-page-actions]");
  await expect(actions.getByRole("button").first()).toBeVisible();
  const title = await rectOf(header.locator("[data-page-title]"));
  const group = await rectOf(actions);
  const bar = await rectOf(page.getByRole("group", { name: "Bots", exact: true }));
  await expect(page.locator("[data-bot-face] [data-bot-avatar]")).toHaveCount(3);
  // Beside the title, and well clear of the bots.
  expect(group.x - (title.x + title.width)).toBeLessThan(80);
  // Further from the title than its buttons are from each other (12pt), so they read as a group.
  expect(group.x - (title.x + title.width)).toBe(24);
  expect(bar.x - (group.x + group.width)).toBeGreaterThan(200);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(1500);
    await page.screenshot({
      path: testInfo.outputPath(`top-actions-${colorScheme}.png`),
      animations: "disabled",
    });
  }
  // A bot's full-page chat keeps to the same rule.
  await page.emulateMedia({ colorScheme: "light" });
  await page.locator("[data-bot-face]").first().click();
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  const star = header.getByRole("button", { name: "Star conversation", exact: true });
  await expect(star).toBeVisible();
  const chatTitle = await rectOf(header.locator("[data-page-title]"));
  expect((await rectOf(star)).x - (chatTitle.x + chatTitle.width)).toBeLessThan(80);
  await page.screenshot({
    path: testInfo.outputPath("top-chat-light.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  // Bottom right, the corner is free and the actions end the band as before.
  await page.evaluate(() => localStorage.setItem("concors.bot-placement", "float"));
  await page.reload();
  await expect(actions.getByRole("button").first()).toBeVisible();
  const end = await rectOf(actions);
  const band = await rectOf(header);
  expect(band.x + band.width - (end.x + end.width)).toBeLessThan(8);
  // With the sidebar closed the window's own buttons lead the band: the page's header stands as
  // far from them as its actions do from its title with bots top right, so the two read apart.
  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  const expand = page.getByRole("button", { name: "Expand sidebar", exact: true });
  await expect(expand).toBeVisible();
  await expect
    .poll(async () => {
      const buttons = await rectOf(
        expand.locator("xpath=ancestor::div[contains(@class,'window-buttons')]"),
      );
      return (await rectOf(header)).x - (buttons.x + buttons.width);
    })
    .toBe(24);
});

test("with bots top right, a coding chat's changes and actions follow its tabs", async ({
  page,
}, testInfo) => {
  const root = await mkdtemp(join(tmpdir(), "concors-bots-top-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-b", "main");
  git("config", "user.email", "test@example.test");
  git("config", "user.name", "Test");
  await writeFile(join(root, "money.ts"), "export const cents = 100;\n");
  git("add", ".");
  git("commit", "-m", "Start");
  git("checkout", "-b", "checkout-copy");
  await writeFile(join(root, "money.ts"), "export const cents = 2500;\n");
  const prompt = "Say hello to the storefront checkout copy and tidy the money formatting helpers";
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page, "Maya", undefined, { teamPilot: true, botPlacement: "top" });
    await studio(page, ["orchestrator", "scribe", "research", "reviewer", "planner"]);
    await seedProject(page, "Storefront", root);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill(prompt);
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("Hello from");
    const changes = page.getByRole("button", { name: "Changes", exact: true });
    await expect(changes).toBeVisible({ timeout: 20_000 });
    const more = page.getByRole("button", { name: "Pane actions", exact: true });
    const branch = await rectOf(page.locator("[data-chat-branch]"));
    const bar = await rectOf(page.getByRole("group", { name: "Bots", exact: true }));
    const end = await rectOf(more);
    expect((await rectOf(changes)).x - (branch.x + branch.width)).toBeLessThan(120);
    expect(bar.x - (end.x + end.width)).toBeGreaterThan(200);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(1500);
      await page.screenshot({
        path: testInfo.outputPath(`top-coding-${colorScheme}.png`),
        animations: "disabled",
      });
    }
    // A narrow window: the long title gives way, and the chat's actions and the bots stay whole.
    await page.setViewportSize({ width: 760, height: 700 });
    await expect(changes).toBeVisible();
    await expect(more).toBeVisible();
    const narrowBar = await rectOf(page.getByRole("group", { name: "Bots", exact: true }));
    const narrowEnd = await rectOf(more);
    const close = await rectOf(page.getByRole("button", { name: "Close pane", exact: true }));
    expect(narrowEnd.x + narrowEnd.width).toBeLessThanOrEqual(close.x);
    expect(narrowBar.x + narrowBar.width).toBeLessThanOrEqual(760);
    await page.waitForTimeout(1500);
    await page.screenshot({
      path: testInfo.outputPath("top-coding-narrow.png"),
      animations: "disabled",
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("with bots top right, a tab dropped in the blank band past the tabs still moves", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signedIn(page, "Maya", undefined, { teamPilot: true, botPlacement: "top" });
  await studio(page, ["orchestrator"]);
  const project = testInfo.outputPath("project");
  await mkdir(project, { recursive: true });
  await seedProject(page, "Website", project);
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await page.getByRole("menuitem", { name: "Terminal", exact: true }).click();
  const ids = () =>
    page
      .getByLabel("Project tabs")
      .locator("[data-tab-id]")
      .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("data-tab-id")));
  await expect.poll(async () => (await ids()).length).toBe(2);
  const [first, second] = await ids();
  const row = page.locator("[data-workspace-tab-row]");
  const band = await rectOf(row);
  await page
    .locator(`[data-tab-id="${first}"]`)
    .dragTo(row, { targetPosition: { x: band.width - 40, y: band.height / 2 } });
  await expect.poll(ids).toEqual([second, first]);
});
