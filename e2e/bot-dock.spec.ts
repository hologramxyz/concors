import { tmpdir } from "node:os";
import { expect, signedIn, test } from "./signed-in";
import { chooseProvider } from "./support/agents";
import { seedProject } from "./support/projects";

test("shows bot shortcuts across project chats, Artifacts and Tasks", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await signedIn(page, "Maya", undefined, { teamPilot: true });
  const user = "e2e-user";
  const team = { id: "pilot", name: "Studio", owner: user };
  const bots = [
    "scribe",
    "research",
    ...Array.from({ length: 10 }, (_, i) => `bot-${i}`),
    "pm",
  ].map((name) => ({
    id: name,
    name,
    owner: user,
    model: "fixture",
    sharedWith: [],
    canDm: true,
  }));
  const lastAt = "2026-12-19T12:00:00.000Z";
  const rooms = bots.map((bot) => ({
    id: `${bot.id}-chat`,
    name: bot.name,
    kind: "dm",
    people: [user],
    bots: [bot.id],
    ...(bot.id === "pm" ? { lastAt } : {}),
  }));
  await page.route("**/api/v1/team/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/team/")) {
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
    }
    if (path.endsWith("/pilot")) {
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
    }
    const room = rooms.find((candidate) => path.endsWith(`/rooms/${candidate.id}`));
    if (room) {
      return route.fulfill({
        json: {
          messages: room.lastAt
            ? [
                {
                  id: "update",
                  botId: room.name,
                  userId: null,
                  text: [
                    "The launch checklist is ready for review.",
                    "**Two items still need a decision**",
                    "The onboarding email is scheduled for Monday morning. Should we wait until the new sign-in flow is available to everyone before we send it?",
                    "The help center still shows the previous setup screen. I can update the screenshots and check the links in the same pass.",
                  ].join("\n\n"),
                  createdAt: lastAt,
                },
              ]
            : [],
          turns: [],
          actions: [],
        },
      });
    }
    return route.fallback();
  });
  await page.goto("/?view=teams");
  await page.getByRole("button", { name: "Workspace: Personal", exact: true }).click();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
  await seedProject(page, "Website", tmpdir());
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
  await chooseProvider(page);
  await page.getByRole("textbox", { name: "Message Codex" }).fill("Draft the release notes");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("Hello from Codex");
  const globalLauncher = page.getByRole("button", { name: "Open bot chats", exact: true });
  await expect(globalLauncher).toBeVisible();
  const shortcuts = page.getByRole("button", { name: /^Open chat with / });
  await expect(shortcuts).toHaveCount(3);
  await expect(shortcuts.first()).toHaveAccessibleName("Open chat with pm");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.screenshot({ path: testInfo.outputPath("project-bots.png"), animations: "disabled" });
  await page.emulateMedia({ colorScheme: "light" });
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByText("Bots", { exact: true }),
  ).toHaveCount(0);
  const anchor = await globalLauncher.boundingBox();
  if (!anchor) throw new Error("Missing bot launcher");
  const checkAnchor = async () => {
    await expect.poll(() => globalLauncher.boundingBox()).toEqual(anchor);
  };
  await globalLauncher.click();
  await checkAnchor();
  await page.getByRole("searchbox", { name: "Search bots" }).fill("scribe");
  await expect(page.getByRole("button", { name: "scribe", exact: true })).toBeVisible();
  // A popover on the launcher: right-aligned with it, just above it.
  const list = page.locator('[data-bot-dock] div[style*="width: 360px"]');
  const listBox = await list.boundingBox();
  if (!listBox) throw new Error("Missing bot list");
  expect(Math.round(listBox.x + listBox.width)).toBe(Math.round(anchor.x + anchor.width));
  expect(Math.round(anchor.y - (listBox.y + listBox.height))).toBe(16);
  await page.getByRole("button", { name: "Close bot chats" }).click();
  await checkAnchor();
  await expect(globalLauncher).toBeFocused();
  // It may cover the composer, so Escape and any press outside put it away.
  await globalLauncher.click();
  await page.getByRole("searchbox", { name: "Search bots" }).press("Escape");
  await expect(list).toHaveCount(0);
  await expect(globalLauncher).toBeFocused();
  await globalLauncher.click();
  await expect(list).toBeVisible();
  await page.getByRole("log").click({ position: { x: 8, y: 8 } });
  await expect(list).toHaveCount(0);
  await globalLauncher.click();
  await page.getByRole("textbox", { name: "Message Codex" }).click();
  await expect(list).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeFocused();
  await page.setViewportSize({ width: 760, height: 640 });
  const send = page.getByRole("button", { name: "Send message", exact: true });
  await expect(send).toBeVisible();
  const button = await send.boundingBox();
  const launcherBox = await globalLauncher.boundingBox();
  if (!button || !launcherBox) throw new Error("Missing chat controls");
  expect(button.x + button.width).toBeLessThan(launcherBox.x);
  const notice = page.getByRole("button", { name: "Dismiss account connection" });
  await expect(notice).toBeVisible();
  await notice.click({ trial: true });
  await page.screenshot({ path: testInfo.outputPath("chat-launcher.png"), animations: "disabled" });
  await page.setViewportSize({ width: 1360, height: 850 });
  await page.getByRole("button", { name: "Artifacts", exact: true }).click();
  await checkAnchor();
  await expect(shortcuts).toHaveCount(3);
  await expect(shortcuts.first()).toBeVisible();
  await globalLauncher.click();
  await expect(page.getByRole("button", { name: "New bot", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const all = dock.getByRole("button", { name: "Open bot chats", exact: true });
  const pm = dock.getByRole("button", { name: "Open chat with pm", exact: true });
  const scribe = dock.getByRole("button", { name: "Open chat with scribe", exact: true });
  const heads = dock.getByRole("button", { name: /^Open chat with / });
  const done = page.getByRole("region", { name: "Done", exact: true });
  const dismiss = done.getByRole("button", { name: /Dismiss task:/ });
  await expect(dismiss).toHaveCount(1);
  await expect(heads).toHaveCount(3);
  await checkAnchor();
  await expect(heads.first()).toHaveAccessibleName("Open chat with pm");
  await expect(pm).toHaveAccessibleDescription("Unread");
  await expect(scribe).not.toHaveAccessibleDescription("Unread");
  await expect(pm.locator("[data-bot-avatar] svg")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("launcher.png"), animations: "disabled" });
  await pm.click();
  await expect(dock.getByText("The launch checklist is ready for review.")).toBeVisible();
  const pmWindow = dock.getByRole("region", { name: "pm", exact: true });
  // 60% of an 850-high window, so the page header and the first rows stay readable behind it.
  await expect(pmWindow).toHaveCSS("height", "510px");
  await checkAnchor();
  await expect(pmWindow).toHaveCSS("width", "384px");
  const reply = dock.locator("[data-bot-bubble]").first();
  // The desktop conversation's 70% cap would squeeze long replies inside the dock.
  await expect.poll(async () => (await reply.boundingBox())?.width ?? 0).toBeGreaterThan(300);
  await page.screenshot({ path: testInfo.outputPath("chat.png"), animations: "disabled" });

  const draft = dock.getByPlaceholder("Message @pm");
  await draft.fill("Can you highlight the open items?");
  await dock.getByRole("button", { name: "Minimize bot chats" }).click();
  await expect(pm).not.toHaveAccessibleDescription("Unread");
  await pm.click();
  await expect(draft).toHaveValue("Can you highlight the open items?");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.screenshot({ path: testInfo.outputPath("reply-dark.png"), animations: "disabled" });

  await page.setViewportSize({ width: 1600, height: 900 });
  await scribe.click();
  const scribeWindow = dock.getByRole("region", { name: "scribe", exact: true });
  const secondDraft = scribeWindow.getByPlaceholder("Message @scribe");
  await secondDraft.fill("Draft a release note.");
  await expect(scribeWindow).toHaveCSS("width", "384px");
  await expect(pmWindow).toHaveCSS("width", "384px");
  const left = await pmWindow.boundingBox();
  const right = await scribeWindow.boundingBox();
  if (!left || !right) throw new Error("Both chat windows should be visible");
  expect(left.x + left.width).toBeLessThan(right.x);
  await expect(draft).toHaveValue("Can you highlight the open items?");
  await page.screenshot({ path: testInfo.outputPath("two-bots-dark.png"), animations: "disabled" });
  await all.click();
  await expect(pmWindow).toBeHidden();
  await expect(scribeWindow).toBeVisible();
  await expect(dock.getByRole("button", { name: "pm", exact: true })).toContainText(
    "Can you highlight the open items?",
  );
  await page.screenshot({
    path: testInfo.outputPath("bots-directory.png"),
    animations: "disabled",
  });
  await dock.getByRole("button", { name: "bot-9", exact: true }).click();
  const third = dock.getByRole("region", { name: "bot-9", exact: true });
  await expect(third).toBeVisible();
  await expect(pmWindow).toBeHidden();
  await expect(pm).toBeVisible();
  await expect(secondDraft).toHaveValue("Draft a release note.");
  await pm.click();
  await expect(scribeWindow).toBeHidden();
  await expect(draft).toHaveValue("Can you highlight the open items?");

  await page.setViewportSize({ width: 720, height: 600 });
  await expect(draft).toBeVisible();
  await expect(third).toBeHidden();
  const panel = await page.locator('[data-content-panel=""]').boundingBox();
  expect((await dock.boundingBox())?.x).toBeGreaterThanOrEqual(panel?.x ?? Infinity);
  expect(await dock.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const bounds = await dock.boundingBox();
  expect(bounds?.height).toBeLessThanOrEqual(540);
  expect(bounds?.y).toBeGreaterThanOrEqual(0);

  await dock.getByRole("button", { name: "Close bot chats" }).click();
  await page.setViewportSize({ width: 1360, height: 850 });
  await expect(pm).toBeHidden();
  await scribe.click();
  await expect(secondDraft).toHaveValue("Draft a release note.");
  await secondDraft.press("Escape");
  await expect(scribe).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("launcher-dark.png"), animations: "disabled" });
  await all.click();
  await dock.getByRole("button", { name: "bot-9", exact: true }).click();
  await expect(dock.getByPlaceholder("Message @bot-9")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("chat-dark.png"), animations: "disabled" });
  await dock.getByRole("button", { name: "Minimize bot chats" }).click();
  await expect(dock.getByRole("button", { name: "Open chat with bot-9" })).toBeVisible();

  expect(
    await dock.evaluate((element) => {
      const { left, top } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(left + 1, top + 1));
    }),
  ).toBe(false);
  const board = await done.boundingBox();
  const launcher = await dock.boundingBox();
  expect((board?.x ?? Infinity) + (board?.width ?? 0)).toBeLessThanOrEqual(launcher?.x ?? 0);
  await dismiss.click();
  await expect(dismiss).toHaveCount(0);

  for (const room of rooms.slice(2, 6)) room.lastAt = lastAt;
  await page.reload();
  await expect(heads).toHaveCount(3);
  await expect(heads.nth(0)).toHaveAccessibleDescription("Unread");
  await expect(heads.nth(1)).toHaveAccessibleDescription("Unread");
  await expect(heads.nth(2)).toHaveAccessibleDescription("Unread");
  await expect(all).toHaveAccessibleDescription("Unread");
  await all.click();
  await expect(
    dock.getByRole("button", { name: "bot-3", exact: true }),
  ).toHaveAccessibleDescription("Unread");
  await expect(
    dock.getByRole("button", { name: "pm", exact: true }),
  ).not.toHaveAccessibleDescription("Unread");
  await dock.getByRole("button", { name: "bot-9", exact: true }).click();
  const overflowDraft = dock.getByPlaceholder("Message @bot-9");
  await overflowDraft.fill("Keep this draft while other bots are unread.");
  await dock.getByRole("button", { name: "Minimize bot chats" }).click();
  const currentHead = dock.getByRole("button", { name: "Open chat with bot-9" });
  await expect(currentHead).toBeVisible();
  await expect(heads).toHaveCount(3);
  await expect(heads.nth(1)).toHaveAccessibleDescription("Unread");
  await expect(heads.nth(2)).toHaveAccessibleDescription("Unread");
  await currentHead.click();
  await expect(overflowDraft).toHaveValue("Keep this draft while other bots are unread.");
  await dock.getByRole("button", { name: "Minimize bot chats" }).click();
  await expect(all).toHaveAccessibleDescription("Unread");
  await all.click();
  await dock.getByRole("button", { name: "bot-3", exact: true }).click();
  await expect(dock.getByText("The launch checklist is ready for review.")).toBeVisible();
  await dock.getByRole("button", { name: "Minimize bot chats" }).click();
  await expect(
    dock.getByRole("button", { name: "Open chat with bot-3" }),
  ).not.toHaveAccessibleDescription("Unread");
  await expect(all).toHaveAccessibleDescription("Unread");
  await dock.getByRole("button", { name: "Open chat with bot-3" }).click();
  await dock.getByRole("button", { name: "Close bot chats" }).click();
  // The older minimized conversation keeps its shortcut until explicitly closed.
  await currentHead.click();
  await expect(overflowDraft).toHaveValue("Keep this draft while other bots are unread.");
  await dock.getByRole("button", { name: "Close bot chats" }).click();
  await expect(all).not.toHaveAccessibleDescription("Unread");
});
