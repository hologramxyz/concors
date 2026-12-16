import { tmpdir } from "node:os";
import { chooseProvider } from "./support/agents";
import { seedProject } from "./support/projects";
import { expect, signedIn, test } from "./signed-in";

test("a personal bot runs independently of coding projects while team bots stay managed", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  const writes: string[] = [];
  await page.route("**/api/v1/team/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fallback();
    if (req.method() !== "GET") {
      writes.push(new URL(req.url()).pathname);
      return route.fulfill({ status: 400, json: { message: "No managed turns in this test" } });
    }
    return route.fulfill({
      json: new URL(req.url()).pathname.endsWith("/team/")
        ? {
            personalSpaceId: null,
            teams: [{ id: "studio", name: "Studio", owner: "e2e-user" }],
            invitations: [],
            models: ["fixture"],
            held: 0,
            spent: 0,
            micros: 0,
            turnReserve: 250000,
            ledger: [],
          }
        : { members: [], bots: [], rooms: [], tasks: [], artifacts: [], pulls: [] },
    });
  });
  await page.goto("/");
  await seedProject(page, "Website", tmpdir());
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const item = (name: string) => page.getByRole("menuitem", { name, exact: true });
  await button("New bot").click();
  await expect(item("Personal bot")).toHaveText("Personal");
  await expect(item("Team bot")).toHaveText("Team");
  for (const choice of ["Personal bot", "Team bot"]) {
    expect(
      await item(choice).evaluate(
        (el) => el.scrollWidth <= el.clientWidth && getComputedStyle(el).whiteSpace === "nowrap",
      ),
    ).toBe(true);
  }
  await page.screenshot({ path: testInfo.outputPath("menu.png"), animations: "disabled" });
  await item("Personal bot").click();
  const own = page.getByRole("radio", { name: "Your agent" });
  await expect(own).toBeChecked();
  await expect(page.getByRole("combobox", { name: "Agent", exact: true })).toContainText(
    /Codex|Claude|OpenCode/,
  );
  await expect(page.getByRole("combobox", { name: "Project", exact: true })).toHaveCount(0);
  await page.getByLabel("Bot name").fill("scribe");
  await page.getByRole("textbox", { name: "Role", exact: true }).fill("Editor");
  await page
    .getByRole("textbox", { name: "Responsibilities", exact: true })
    .fill("Turn release notes into clear announcements.");
  await page.screenshot({ path: testInfo.outputPath("personal-bot.png") });
  await page.getByText("Concors Managed", { exact: true }).click();
  await expect(page.getByText(/Each reply reserves/)).toBeVisible();
  await expect(page.getByLabel("Bot name")).toHaveValue("scribe");
  await page.screenshot({ path: testInfo.outputPath("managed-bot.png") });
  await page.getByText("Your agent", { exact: true }).click();
  await page.getByRole("combobox", { name: "Agent", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Codex", exact: true }).click();
  await button("Create bot").click();
  const row = page.locator("[data-window-band] [data-page-header]");
  await expect(row.getByRole("heading", { name: "scribe", exact: true })).toBeVisible();
  await expect(row).toContainText("Your agentCodex");
  // Its avatar and name float at the panel's top.
  await expect(page.locator("[data-agent-header] [data-agent-name]")).toHaveText("scribe");
  await expect(button("Open in project")).toHaveCount(0);
  const prompt = page.getByPlaceholder("Message @scribe");
  await expect(prompt).toBeInViewport();
  await expect(page.getByText(/Uses your Codex account/)).toBeInViewport();
  await page.screenshot({ animations: "disabled", path: testInfo.outputPath("workspace-bot.png") });
  await prompt.fill("Draft the announcement.");
  await prompt.press("Enter");
  await expect(page.getByText("Hello from Codex", { exact: true })).toBeVisible({ timeout: 15000 });
  // Messages fade out below the name, never behind it, and the first starts 16 under it.
  const pill = await page.locator("[data-agent-name]").boundingBox();
  const log = page.getByRole("log");
  const top = (await log.boundingBox())?.y ?? 0;
  const below = Math.round((pill?.y ?? 0) + (pill?.height ?? 0) - top);
  const fade = log.locator("xpath=..");
  expect(
    await fade.evaluate((e) =>
      Math.round(parseFloat(getComputedStyle(e).getPropertyValue("--edge-inset-start"))),
    ),
  ).toBe(below);
  expect(await log.evaluate((e) => Math.round(parseFloat(getComputedStyle(e).paddingTop)))).toBe(
    below + 16,
  );
  await page.reload();
  await button("scribe").click();
  await expect(page.getByText("Hello from Codex", { exact: true })).toBeVisible();
  await button("Bot settings").click();
  await expect(page.getByRole("textbox", { name: "Responsibilities", exact: true })).toHaveValue(
    "Turn release notes into clear announcements.",
  );
  await button("Cancel").click();
  // A task is a separate coding chat. The bot never opens a project tab of its own.
  await button("Website").click();
  await button("New tab options").click();
  await item("New chat").click();
  await chooseProvider(page);
  await page.getByRole("textbox", { name: "Message Codex" }).fill("Draft the release notes");
  await button("Send message").click();
  await expect(page.getByRole("log")).toContainText("Hello from Codex");
  await button("Tasks").click();
  const done = page.getByRole("region", { name: "Done", exact: true });
  await done
    .locator("[data-session-card]")
    .filter({ hasText: "Website" })
    .getByRole("button", { name: /^Ask a bot about / })
    .click();
  await page.getByLabel("Bot request").fill("@scribe Shorten this draft");
  await expect(page.getByText(/Your agent can read this chat/)).toBeVisible();
  await button("Send to @scribe").click();
  await button("Open bot chat").click();
  await expect(page.getByRole("log")).toContainText("Shorten this draft");
  await button("New bot").click();
  await item("Team bot").click();
  await expect(page.getByText(/Concors Managed runs team bots/)).toBeVisible();
  await expect(own).toHaveCount(0);
  await button("Cancel").click();
  await button("Workspace: Studio").click();
  await item("Personal").click();
  await button("scribe").click();
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expect(button("scribe")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("a user outside Teams can create a bot on a machine with no projects", async ({ page }) => {
  test.setTimeout(60000);
  await signedIn(page);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/team/")) requests.push(request.method());
  });
  await page.goto("/");

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("New bot").click();
  await expect(page.getByRole("radio", { name: "Your agent" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Concors Managed" })).toBeDisabled();
  await page.getByLabel("Bot name").fill("solo");
  await page.getByLabel("Responsibilities", { exact: true }).fill("Keep a changelog");
  await button("Create bot").click();
  await expect(page.getByPlaceholder("Message @solo")).toBeInViewport();
  await button("Bot settings").click();
  await page
    .getByRole("textbox", { name: "Responsibilities" })
    .fill("Update the release checklist.");
  await button("Save changes").click();
  await expect(page.getByText("Update the release checklist.", { exact: true })).toBeInViewport();
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expect(button("solo")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("a personal bot's conversation is bubble chat, as a team bot's is", async ({ page }) => {
  test.setTimeout(60_000);
  await signedIn(page);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("New bot").click();
  await page.getByLabel("Bot name").fill("bubbles");
  await page.getByLabel("Responsibilities", { exact: true }).fill("Keep the plan current.");
  await page.getByRole("combobox", { name: "Agent", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Codex", exact: true }).click();
  await button("Create bot").click();
  const prompt = page.getByPlaceholder("Message @bubbles");
  // 16 from the name to what comes first, while the first message is sent and once it is.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const gaps = await page.evaluateHandle(() => {
    const seen = new Set<number>();
    const look = () => {
      const name = document.querySelector("[data-agent-header] [data-agent-name]");
      const first = document.querySelector(
        "[data-bubble-chat] :is([data-time-divider], [data-own-bubble], [data-bot-bubble])",
      );
      if (name && first)
        seen.add(
          Math.round(first.getBoundingClientRect().top - name.getBoundingClientRect().bottom),
        );
      requestAnimationFrame(look);
    };
    look();
    return seen;
  });
  await prompt.fill("What is left?");
  await prompt.press("Enter");
  await expect(page.getByText("Hello from Codex", { exact: true })).toBeVisible();
  expect(await gaps.evaluate((seen) => [...seen])).toEqual([16]);
  const log = page.getByRole("log", { name: "Chat timeline" });
  const replies = log.locator("[data-bot-bubble]");
  const own = log.locator("[data-own-bubble]");
  await expect(replies).toHaveCount(1);
  await prompt.fill("primitive-tool-run");
  await prompt.press("Enter");
  const fold = log.getByRole("button", { name: "Used 4 tools" });
  await expect(fold).toBeVisible();
  await expect(own).toHaveCount(2);
  // One stretch, so one divider; a message's time is in its toolbar.
  await expect(log.locator("[data-time-divider]")).toHaveCount(1);

  // The raised surface, 16 with the bot's corner at 8, 12 by 16; yours in the bot's colour.
  const first = replies.first();
  await expect(first).toHaveCSS("border-top-left-radius", "16px");
  await expect(first).toHaveCSS("border-bottom-left-radius", "8px");
  await expect(first).toHaveCSS("padding", "12px 16px");
  await expect(own.first()).toHaveAttribute("data-tinted", "");
  await expect(own.first()).toHaveCSS("border-bottom-right-radius", "8px");
  const box = async (target: typeof first) => {
    const rect = await target.boundingBox();
    if (!rect) throw new Error("Not on screen");
    return rect;
  };
  const column = await box(log.locator("[data-bubble-chat]"));
  const [asked, answered] = [await box(own.first()), await box(first)];
  expect(Math.round(asked.x + asked.width)).toBe(Math.round(column.x + column.width));
  expect(Math.round(answered.y - asked.y - asked.height)).toBe(16);
  expect(answered.width).toBeLessThanOrEqual(column.width * 0.7 + 1);
  const avatar = await box(
    log.locator('[data-bubble-row="bot"]').first().locator("[data-bot-avatar]"),
  );
  expect(Math.round(avatar.width)).toBe(24);
  expect(Math.round(avatar.y + avatar.height)).toBe(Math.round(answered.y + answered.height));
  // Work is a quiet 12px row on the bubbles' left edge.
  await expect(fold).toHaveCSS("font-size", "12px");
  expect(Math.round((await box(fold)).x)).toBe(Math.round(answered.x));

  // The toolbar: the time and the actions, on hover, moving nothing.
  const article = first.locator("xpath=ancestor::article[1]");
  const toolbar = article.getByRole("toolbar", { name: "Message actions" });
  await expect(toolbar).toHaveCSS("opacity", "0");
  await first.hover();
  await expect(toolbar).toHaveCSS("opacity", "1");
  await expect(toolbar.locator("time")).toHaveText(/\d:\d\d/);
  await expect(toolbar.getByRole("button", { name: "Copy message" })).toBeVisible();
  expect(await box(first)).toEqual(answered);
  // The daemon outlives this test, and so would its bot.
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
  await expect(button("bubbles")).toHaveCount(0);
});
