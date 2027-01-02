import { mkdir } from "node:fs/promises";
import { expect, signedIn, test } from "./signed-in";
import { chooseProvider } from "./support/agents";
import { seedProject } from "./support/projects";

test("shows the bot launcher across project chats, Artifacts and Tasks", async ({
  page,
}, testInfo) => {
  // The same session crosses three pages, two themes and a reload with thirteen bots.
  test.setTimeout(180_000);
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
  // Tasks survive closing a project and follow its directory when reopened.
  const project = test.info().outputPath("project");
  await mkdir(project, { recursive: true });
  await seedProject(page, "Website", project);
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
  await chooseProvider(page);
  await page.getByRole("textbox", { name: "Message Codex" }).fill("Draft the release notes");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("Hello from Codex");
  const globalLauncher = page.getByRole("button", { name: /^Bots(: |$)/ });
  await expect(globalLauncher).toBeVisible();
  // One launcher, a stack of three faces, the unread one first, then a "+N" circle.
  const faces = globalLauncher.locator("[data-bot-character]");
  const faceNames = () =>
    faces.evaluateAll((list) => list.map((face) => face.getAttribute("data-bot-character")));
  const front = async () => (await faceNames())[0];
  await expect(faces).toHaveCount(3);
  await expect.poll(faceNames).toEqual(["pm", "scribe", "research"]);
  await expect(globalLauncher.locator("[data-bot-count]")).toHaveAttribute("data-bot-count", "+10");
  await expect(globalLauncher).not.toContainText(/\d/);
  await expect(globalLauncher).toHaveAccessibleName("Bots: pm, scribe, research and 10 more");
  await expect(globalLauncher).toHaveAccessibleDescription("pm has unread messages");
  await expect(page.getByRole("button", { name: /^Open chat with / })).toHaveCount(0);
  // Several bots make a rail as wide as the circle, tall enough for the stack: 28px circles, each
  // whole, a gap below the one above it.
  const pill = await globalLauncher.boundingBox();
  expect(pill?.width).toBe(44);
  expect(pill?.height).toBeGreaterThan(44);
  // The page is told how tall the rail is, so a list that scrolls under it can end above it.
  const clearance = await globalLauncher.evaluate((rail) => {
    const probe = document.createElement("div");
    probe.style.height = "var(--bot-dock-clearance)";
    rail.closest("[data-content-panel]")?.append(probe);
    const height = probe.offsetHeight;
    probe.remove();
    return height;
  });
  expect(clearance).toBe(Math.round(pill?.height ?? 0) + 32);
  const stacked = await faces.evaluateAll((list) =>
    list.map((face) => face.getBoundingClientRect().y),
  );
  const [one = 0, two = 0, three = 0] = stacked;
  expect(two - one).toBe(32);
  expect(three - two).toBe(32);
  // The unread dot is IconBadge's 6px with no painted ring, so dark has no halo around it.
  const dot = globalLauncher.locator('[title="Unread"]');
  const dotBox = await dot.boundingBox();
  expect(dotBox?.width).toBe(6);
  expect(dotBox?.height).toBe(6);
  // New bot opens from the list, over the page: Cancel leaves its chat and draft as they were.
  const projectDraft = page.getByRole("textbox", { name: "Message Codex" });
  await projectDraft.fill("Add the known issues");
  await globalLauncher.click();
  await page.getByRole("button", { name: "New bot", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Add a bot" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Add a bot" })).toHaveCount(0);
  await expect(page.getByRole("log")).toContainText("Hello from Codex");
  await expect(projectDraft).toHaveValue("Add the known issues");
  await projectDraft.fill("");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect(dot).toHaveCSS("box-shadow", "none");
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
  // The launcher turns into the Bots panel: one surface, grown from the launcher's corner.
  await globalLauncher.click();
  await expect(globalLauncher).toBeHidden();
  await expect(page.getByRole("searchbox", { name: "Search bots" })).toBeFocused();
  await page.getByRole("searchbox", { name: "Search bots" }).fill("scribe");
  await expect(page.getByRole("button", { name: "scribe", exact: true })).toBeVisible();
  const list = page.locator('[data-bot-dock] div[style*="width: 360px"]');
  const listBox = await list.boundingBox();
  if (!listBox) throw new Error("Missing bot list");
  expect(Math.round(listBox.x + listBox.width)).toBe(Math.round(anchor.x + anchor.width));
  expect(Math.round(listBox.y + listBox.height)).toBe(Math.round(anchor.y + anchor.height));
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
  // Wide, the centred composer ends before the launcher.
  const send = page.getByRole("button", { name: "Send message", exact: true });
  await expect(send).toBeVisible();
  const button = await send.boundingBox();
  const launcherBox = await globalLauncher.boundingBox();
  if (!button || !launcherBox) throw new Error("Missing chat controls");
  expect(button.x + button.width).toBeLessThan(launcherBox.x);
  // Without room to be centred clear of it, the reply box ends beside it, or in a pane too narrow
  // for that keeps its width above it.
  for (const size of [
    { width: 760, height: 640 },
    { width: 520, height: 850 },
  ]) {
    await page.setViewportSize(size);
    await expect
      .poll(async () => {
        const input = await send.boundingBox();
        const rail = await globalLauncher.boundingBox();
        return (
          input && rail && (input.x + input.width <= rail.x || input.y + input.height <= rail.y)
        );
      })
      .toBe(true);
  }
  await page.setViewportSize({ width: 760, height: 640 });
  const notice = page.getByRole("button", { name: "Dismiss account connection" });
  await expect(notice).toBeVisible();
  await notice.click({ trial: true });
  await page.screenshot({ path: testInfo.outputPath("chat-launcher.png"), animations: "disabled" });
  await page.setViewportSize({ width: 1360, height: 850 });
  await page.getByRole("button", { name: "Artifacts", exact: true }).click();
  await checkAnchor();
  await expect(faces).toHaveCount(3);
  await globalLauncher.click();
  await expect(page.getByRole("button", { name: "New bot", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const all = dock.getByRole("button", { name: /^Bots(: |$)/ });
  // Every chat, minimized ones included, opens from the Bots list: from the launcher, or, while a
  // chat is open and the launcher hidden, from that chat's All bots.
  const openAll = async () => {
    // While a closing chat shrinks into the launcher, neither is there for a moment.
    const fromChat = dock.getByRole("button", { name: "All bots" }).last();
    await all.or(fromChat).first().waitFor();
    if (await all.isVisible()) await all.click();
    else await fromChat.click();
  };
  const pick = async (name: string) => {
    if (!(await dock.getByRole("searchbox", { name: "Search bots" }).isVisible())) await openAll();
    await dock.getByRole("button", { name, exact: true }).click();
  };
  // The finished turn waits in Needs you, open, with its Mark done button.
  const done = page.getByRole("region", { name: "Needs you", exact: true });
  const dismiss = done.getByRole("button", { name: /Mark done:/ });
  const toggle = done.getByRole("button", { name: /^Needs you\s*1$/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(dismiss).toHaveCount(1);
  await expect(faces).toHaveCount(3);
  await checkAnchor();
  await expect.poll(front).toBe("pm");
  await expect(all).toHaveAccessibleDescription("pm has unread messages");
  await expect(all.locator('[data-bot-character="pm"] svg')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("launcher.png"), animations: "disabled" });
  await pick("pm");
  await expect(
    dock
      .getByRole("region", { name: "pm", exact: true })
      .getByText("The launch checklist is ready for review."),
  ).toBeVisible();
  const pmWindow = dock.getByRole("region", { name: "pm", exact: true });
  // Its full height: an 850-high window has room for it under the page header.
  await expect(pmWindow).toHaveCSS("height", "720px");
  // The panel went back into the rail, which stays in the corner, and the chat rose from the
  // window's bottom edge, beside the rail.
  await expect(all).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length),
    )
    .toBe(0);
  const railBox = await all.boundingBox();
  const chatBox = await pmWindow.boundingBox();
  expect(Math.round((railBox?.x ?? 0) + (railBox?.width ?? 0))).toBe(
    Math.round(anchor.x + anchor.width),
  );
  expect(Math.round((chatBox?.x ?? 0) + (chatBox?.width ?? 0))).toBe(
    Math.round((railBox?.x ?? 0) - 12),
  );
  const pageBox = await page.locator('[data-content-panel=""]').boundingBox();
  expect(Math.round((chatBox?.y ?? 0) + (chatBox?.height ?? 0))).toBe(
    Math.round((pageBox?.y ?? 0) + (pageBox?.height ?? 0)),
  );
  await expect(pmWindow).toHaveCSS("width", "512px");
  // The reply is drawn a bubble per paragraph; the third is its longest.
  const reply = dock.locator("[data-team-message] [data-bot-bubble]").nth(2);
  // The desktop conversation's 70% cap would squeeze long replies inside the dock.
  await expect.poll(async () => (await reply.boundingBox())?.width ?? 0).toBeGreaterThan(300);
  await page.screenshot({ path: testInfo.outputPath("chat.png"), animations: "disabled" });

  const draft = dock.getByPlaceholder("Message @pm");
  await draft.fill("Can you highlight the open items?");
  await dock.getByRole("button", { name: "Close bot chats" }).click();
  await expect(all).not.toHaveAccessibleDescription(/unread/);
  await expect.poll(front).toBe("pm");
  await pick("pm");
  await expect(draft).toHaveValue("Can you highlight the open items?");
  // The pencil and the avatar both open the bot's settings on General; the character is customised
  // from there.
  await pmWindow.getByRole("button", { name: "Edit bot", exact: true }).click();
  await expect(page.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await pmWindow.getByRole("button", { name: "@pm settings", exact: true }).click();
  await expect(page.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Customize character", exact: true }).click();
  await expect(page.locator("[data-team-bot-customize]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-team-bot-customize]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tab", { name: "General" })).toHaveCount(0);
  await expect(draft).toHaveValue("Can you highlight the open items?");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.screenshot({ path: testInfo.outputPath("reply-dark.png"), animations: "disabled" });

  await page.setViewportSize({ width: 1600, height: 900 });
  await pick("scribe");
  const scribeWindow = dock.getByRole("region", { name: "scribe", exact: true });
  const secondDraft = scribeWindow.getByPlaceholder("Message @scribe");
  await secondDraft.fill("Draft a release note.");
  await expect(scribeWindow).toHaveCSS("width", "512px");
  await expect(pmWindow).toHaveCSS("width", "512px");
  // Once they have slid into place.
  await expect
    .poll(() => dock.evaluate((element) => element.getAnimations({ subtree: true }).length))
    .toBe(0);
  const left = await pmWindow.boundingBox();
  const right = await scribeWindow.boundingBox();
  if (!left || !right) throw new Error("Both chat windows should be visible");
  expect(left.x + left.width).toBeLessThan(right.x);
  await expect(draft).toHaveValue("Can you highlight the open items?");
  await page.screenshot({ path: testInfo.outputPath("two-bots-dark.png"), animations: "disabled" });
  // With room for it, the panel opens beside the chats, which stay; their bots are not in it.
  await page.setViewportSize({ width: 2000, height: 900 });
  await openAll();
  await expect(pmWindow).toBeVisible();
  await expect(scribeWindow).toBeVisible();
  await expect(dock.getByRole("button", { name: "pm", exact: true })).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath("bots-directory.png"),
    animations: "disabled",
  });
  await page.setViewportSize({ width: 1600, height: 900 });
  await dock.getByRole("button", { name: "bot-9", exact: true }).click();
  const third = dock.getByRole("region", { name: "bot-9", exact: true });
  await expect(third).toBeVisible();
  // A third does not fit beside the other two: the oldest goes back into its icon, draft intact.
  await expect(pmWindow).toBeHidden();
  await expect(scribeWindow).toBeVisible();
  await expect(secondDraft).toHaveValue("Draft a release note.");
  const row = dock.locator("[data-bot-row]");
  expect(await row.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(false);

  await page.setViewportSize({ width: 720, height: 600 });
  // A narrow window has room for one: the newest, on the bottom edge beside the rail.
  await expect(third).toBeVisible();
  await expect(scribeWindow).toBeHidden();
  const panel = await page.locator('[data-content-panel=""]').boundingBox();
  const rowBox = await row.boundingBox();
  expect(rowBox?.x).toBeGreaterThanOrEqual(panel?.x ?? Infinity);
  expect(rowBox?.height).toBeLessThanOrEqual(540);
  expect(rowBox?.y).toBeGreaterThanOrEqual(0);
  await expect
    .poll(async () => {
      const narrowRail = await all.boundingBox();
      const thirdBox = await third.boundingBox();
      return Math.abs((thirdBox?.x ?? 0) + (thirdBox?.width ?? 0) + 12 - (narrowRail?.x ?? 0));
    })
    .toBeLessThanOrEqual(1);

  await third.getByRole("button", { name: "Close bot chats" }).click();
  await page.setViewportSize({ width: 1360, height: 850 });
  await pick("scribe");
  await expect(secondDraft).toHaveValue("Draft a release note.");
  await scribeWindow.getByRole("button", { name: "Close bot chats" }).click();
  await pick("pm");
  await expect(draft).toHaveValue("Can you highlight the open items?");
  await pmWindow.getByRole("button", { name: "Close bot chats" }).click();
  // The stack keeps the panel's order whichever chat was put away last.
  await expect.poll(faceNames).toEqual(["pm", "scribe", "research"]);
  await page.screenshot({ path: testInfo.outputPath("launcher-dark.png"), animations: "disabled" });
  await openAll();
  await dock.getByRole("button", { name: "bot-9", exact: true }).click();
  await expect(dock.getByPlaceholder("Message @bot-9")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("chat-dark.png"), animations: "disabled" });
  await dock.getByRole("button", { name: "Close bot chats" }).click();
  await expect.poll(faceNames).toEqual(["pm", "scribe", "research"]);

  // The dock takes no press of its own: the page under its empty parts stays usable.
  expect(
    await dock.evaluate((element) => {
      const { left, top } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(left + 1, top + 1));
    }),
  ).toBe(false);
  await dismiss.click();
  await expect(dismiss).toHaveCount(0);

  for (const room of rooms.slice(2, 6)) room.lastAt = lastAt;
  await page.reload();
  // Unread bots go in front of a minimized chat.
  await expect.poll(faceNames).toEqual(["bot-0", "bot-1", "bot-2"]);
  await expect(all).toHaveAccessibleDescription("bot-0 has unread messages");
  await all.click();
  await expect(
    dock.getByRole("button", { name: "bot-3", exact: true }),
  ).toHaveAccessibleDescription("Unread");
  await expect(
    dock.getByRole("button", { name: "pm", exact: true }),
  ).not.toHaveAccessibleDescription("Unread");
  await dock.getByRole("button", { name: "bot-9", exact: true }).click();
  // The rail stays beside the chat, with the other bots' dot.
  await expect(all).toHaveAccessibleDescription("bot-0 has unread messages");
  await expect(all.locator('[title="Unread"]')).toBeVisible();
  const overflowDraft = dock.getByPlaceholder("Message @bot-9");
  await overflowDraft.fill("Keep this draft while other bots are unread.");
  await dock.getByRole("button", { name: "Close bot chats" }).click();
  await expect.poll(faceNames).toEqual(["bot-0", "bot-1", "bot-2"]);
  await pick("bot-9");
  await expect(overflowDraft).toHaveValue("Keep this draft while other bots are unread.");
  await dock.getByRole("button", { name: "Close bot chats" }).click();
  await expect(all).toHaveAccessibleDescription("bot-0 has unread messages");
  await all.click();
  await dock.getByRole("button", { name: "bot-3", exact: true }).click();
  await expect(
    dock
      .getByRole("region", { name: "bot-3", exact: true })
      .getByText("The launch checklist is ready for review."),
  ).toBeVisible();
  await dock.getByRole("button", { name: "Close bot chats" }).click();
  await expect(all).toHaveAccessibleDescription("bot-0 has unread messages");
  await pick("bot-3");
  await dock.getByRole("button", { name: "Close bot chats" }).click();
  // The older minimized conversation keeps its draft and reopens from the list.
  await pick("bot-9");
  await expect(overflowDraft).toHaveValue("Keep this draft while other bots are unread.");
  await dock.getByRole("button", { name: "Close bot chats" }).click();
  await expect(all).toHaveAccessibleDescription("bot-0 has unread messages");
});

test.describe("Empty bot launcher", () => {
  test.use({ deviceScaleFactor: 2, colorScheme: "dark", reducedMotion: "reduce" });
  test("with no bot yet the launcher says New bot and opens Add a bot", async ({
    page,
  }, testInfo) => {
    await signedIn(page);
    await page.goto("/");
    const launcher = page.getByRole("button", { name: "New bot", exact: true });
    await expect(launcher).toHaveText("New bot");
    const mark = launcher.locator("[data-bot-launcher-mark]");
    await expect(mark).toBeVisible();
    await mark.evaluate((image: HTMLImageElement) => image.decode());
    await expect(launcher.locator("[data-bot-character]")).toHaveCount(0);
    const box = await launcher.boundingBox();
    if (!box) throw new Error("Missing bot launcher");
    await page.screenshot({
      path: testInfo.outputPath("default-bot.png"),
      clip: { x: box.x - 12, y: box.y - 12, width: box.width + 24, height: box.height + 24 },
      animations: "disabled",
    });
    await launcher.click();
    await expect(page.getByRole("dialog", { name: "Add a bot" })).toBeVisible();
    await expect(page.getByText("No bots yet", { exact: true })).toHaveCount(0);
  });
});

test("the bots' button lists bots, and a new Custom bot takes a name and instructions", async ({
  page,
}, testInfo) => {
  await signedIn(page, undefined, undefined, { botPlacement: "top" });
  await page.goto("/");
  await page
    .getByRole("group", { name: "Bots", exact: true })
    .getByRole("button", { name: "New bot", exact: true })
    .click();
  const dialog = page.locator("[data-new-bot]");
  await expect(dialog.getByRole("group", { name: "Templates" })).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Custom", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("standup");
  const instructions = dialog.getByRole("textbox", { name: "Instructions" });
  await expect(instructions).toHaveAttribute("placeholder", /optional/i);
  const profile = () =>
    instructions.evaluate((input) =>
      Object.fromEntries(new FormData(input.closest("form") ?? undefined)),
    );
  expect(await profile()).toMatchObject({ name: "standup", instructions: "", template: "Custom" });
  await instructions.fill("Keep it short.");
  await dialog.getByRole("button", { name: "Reviewer", exact: true }).click();
  await expect(instructions).toHaveCount(0);
  await dialog.getByRole("button", { name: "Custom", exact: true }).click();
  expect(await profile()).toMatchObject({
    name: "standup",
    instructions: "Keep it short.",
    template: "Custom",
  });
  await page.screenshot({ path: testInfo.outputPath("custom-bot.png"), animations: "disabled" });
});

test("Explore opens the workspace bot dialog, phone setup and Machines", async ({ page }) => {
  await signedIn(page);
  await page.goto("/");
  const explore = page.getByRole("button", { name: "Explore Concors" });
  const choose = async (name: string) => {
    await explore.click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  await choose("Add a bot");
  const dialog = page.locator("[data-new-bot]");
  await expect(dialog.getByRole("group", { name: "Templates" })).toBeVisible();
  await expect(dialog.getByRole("radio", { name: "Connect your bots" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await choose("Concors for iPhone");
  await expect(page.getByRole("dialog", { name: "Your agents, on your phone." })).toBeVisible();
  await page.keyboard.press("Escape");
  await choose("Machines");
  await expect(page.getByRole("heading", { name: "Machines", level: 2 })).toBeVisible();
});
