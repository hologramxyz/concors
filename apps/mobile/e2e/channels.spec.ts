import { expect, test, type Page } from "@playwright/test";
import { CHANNELS_FLAG } from "../src/demo/channels";
import { SESSION_CHANGES_FLAG } from "../src/demo/changes";

/**
 * Channels on a phone (docs/channels.md): the sidebar section above Direct messages, a channel
 * with its red New line, reactions and a replies row, a thread that covers the channel with Back,
 * the Start a chat sheet with what it brings along, and Browse with a Join bar. The demo person is
 * in a team with channels only with `?demo-channels` (src/demo/channels.ts).
 */
const workspace = (page: Page) => page.frameLocator('iframe[title="Concors workspace"]');
const SHOTS = process.env["CONCORS_E2E_SHOTS"] ?? "/dev/shm/pw-channel-shots";

async function open(page: Page, flags: string) {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/?view=workspaces${flags}`);
  await page.getByRole("button", { name: "Explore demo" }).click();
  const ui = workspace(page);
  await expect(ui.getByRole("textbox", { name: "Message Codex" })).toBeVisible();
  return ui;
}

test("someone with no team sees no channels on the phone", async ({ page }) => {
  const ui = await open(page, "");
  await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
  await expect(ui.getByRole("region", { name: "Workspaces" })).toBeVisible();
  await expect(ui.getByRole("region", { name: "Channels" })).toHaveCount(0);
});

for (const mode of ["dark", "light"] as const)
  test(`channels on a phone, ${mode}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    // With the demo chat's changes, so its files can come along to a new chat.
    const ui = await open(page, `&${CHANNELS_FLAG}&${SESSION_CHANGES_FLAG}`);
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    const section = ui.getByRole("region", { name: "Channels" });
    await expect(section.getByRole("button", { name: /^launch, / })).toBeVisible();
    await expect(section.getByRole("button", { name: "design", exact: true })).toBeVisible();
    await expect(ui.getByRole("region", { name: "Direct messages" })).toBeVisible();
    await page.screenshot({
      path: `${SHOTS}/phone-1-sidebar-${mode}.png`,
      animations: "disabled",
    });

    // The channel: the New line above what came in, reactions, the replies row.
    await section.getByRole("button", { name: /^launch, / }).click();
    const log = ui.getByRole("log", { name: "#launch" });
    await expect(log).toContainText("Hold the signup email");
    await expect(log.getByRole("separator", { name: "New messages" })).toBeVisible();
    await expect(log.getByRole("button", { name: "2 replies" })).toBeVisible();
    // Under the Yesterday line a message shows only its time.
    const yesterday = log.locator("article", { hasText: "Plan for Thursday" });
    await expect(yesterday.locator("time").first()).toHaveText(/^\d{1,2}:\d{2}\s?[AP]M$/);
    await expect(log.getByRole("button", { name: /^👍 2/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.screenshot({
      path: `${SHOTS}/phone-2-channel-${mode}.png`,
      animations: "disabled",
    });

    // React by tapping someone's reaction.
    await log.getByRole("button", { name: /^👀 1/ }).click();
    await expect(log.getByRole("button", { name: /^👀 2/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.screenshot({
      path: `${SHOTS}/phone-3-reactions-${mode}.png`,
      animations: "disabled",
    });

    // The thread covers the channel; a reply bumps the count.
    await log.getByRole("button", { name: "2 replies" }).click();
    const thread = ui.getByRole("complementary", { name: "Thread" });
    await expect(thread).toContainText("Agreed. I will fix the yearly line.");
    // "Thread #launch" on one line.
    const heading = await thread.getByRole("heading", { name: "Thread" }).boundingBox();
    const where = await thread.locator("[data-thread-channel]").boundingBox();
    expect(Math.abs((where?.y ?? 0) - (heading?.y ?? 0))).toBeLessThan(4);
    await expect(thread).toContainText("Holding it.");
    // The bot's face sits on its name line, as people's faces do.
    const faceToName = async (kind: "person" | "bot", name: string) => {
      const row = thread.locator(`article[data-dm-message="${kind}"]`, { hasText: name }).first();
      const face = await row
        .locator(":scope > div")
        .first()
        .locator(":scope > *")
        .first()
        .boundingBox();
      const label = await row.getByText(name, { exact: true }).boundingBox();
      return (face?.y ?? 0) - (label?.y ?? 0);
    };
    const person = await faceToName("person", "Simone");
    const bot = await faceToName("bot", "Growthooor");
    expect(Math.abs(bot - person)).toBeLessThanOrEqual(3);
    const reply = thread.getByRole("textbox", { name: "Reply in thread" });
    await reply.fill("Checked it on my phone. Looks right.");
    await reply.press("Enter");
    await expect(thread).toContainText("Checked it on my phone.");
    await page.screenshot({
      path: `${SHOTS}/phone-4-thread-${mode}.png`,
      animations: "disabled",
    });

    // Start a chat from the thread: a sheet with the thread brought along.
    await thread.getByRole("button", { name: "Start a chat from this thread" }).click();
    const sheet = ui.getByRole("dialog", { name: "Start a chat" });
    await expect(sheet).toContainText("From a thread in #launch.");
    await expect(sheet.getByRole("list", { name: "Bring along" })).toContainText(
      "Thread: Hold the signup email",
    );
    await expect(sheet.getByRole("button", { name: "Can watch" })).toBeVisible();
    await sheet
      .getByRole("textbox", { name: "What should it do?" })
      .fill("Fix the yearly line on the pricing page.");
    // Add: a file the chat in this channel changed.
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    await ui.getByRole("menuitem", { name: "checklist.ts" }).click();
    await expect(sheet.getByRole("list", { name: "Bring along" })).toContainText("checklist.ts");
    await expect(sheet.getByRole("button", { name: "Add", exact: true })).toBeVisible();
    await page.screenshot({
      path: `${SHOTS}/phone-5-start-chat-${mode}.png`,
      animations: "disabled",
    });
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(sheet).toHaveCount(0);
    await thread.getByRole("button", { name: "Close thread" }).click();
    await expect(thread).toHaveCount(0);

    // Posting clears the New line.
    const composer = ui.getByRole("textbox", { name: "Message #launch" });
    await composer.fill("Looking now.");
    await composer.press("Enter");
    await expect(log).toContainText("Looking now.");
    await expect(log.getByRole("separator", { name: "New messages" })).toHaveCount(0);

    // Browse, read a public channel, then join it.
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await section.getByRole("button", { name: "Browse channels" }).click();
    const list = ui.getByRole("list", { name: "Public channels" });
    await expect(list).toContainText("research");
    await expect(list).not.toContainText("design");
    await page.screenshot({
      path: `${SHOTS}/phone-6-browse-${mode}.png`,
      animations: "disabled",
    });
    await list.getByRole("button", { name: /^research/ }).click();
    await expect(ui.getByText("You are reading #research.")).toBeVisible();
    await ui.getByRole("button", { name: "Join channel" }).click();
    await expect(ui.getByRole("textbox", { name: "Message #research" })).toBeVisible();
  });
