import { seedProject } from "./support/projects.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import { showClosedChats } from "./support/closed-chats.ts";

test("shared chat streams, handles approvals and removes detached sidebar entries", async ({
  page,
  browser,
}) => {
  // Two clients and repeated reloads need room beyond the short interaction-test budget.
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-chat-browser-"));
  const context = await browser.newContext();
  const second = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  second.on("pageerror", (error) => errors.push(error.message));
  try {
    await Promise.all([signedIn(page), signedIn(second)]);
    await page.goto("/");
    await seedProject(page, "Chat acceptance", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByLabel("Agent status: Ready").first()).toBeVisible();
    const agentList = page.getByRole("list", { name: "Chat acceptance tabs", exact: true });
    await expect(agentList.getByRole("img", { name: "Agent status: Ready" })).toBeVisible();
    await expect(agentList.getByText("Chat acceptance", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    await expect(page.getByRole("heading", { name: "Choose an agent" })).toHaveCount(0);
    // No messages or placeholder text: an empty chat is the start screen, its timeline empty.
    await expect(page.getByRole("log")).toHaveText("");
    await expect(page.getByText("Start a conversation", { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Agent pane", exact: true }).locator("header .truncate"),
    ).toHaveText(
      await agentList.locator("button[data-agent-id]").first().locator(".truncate").innerText(),
    );
    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Back to app", exact: true }).click();
    await agentList.locator("button[data-agent-id]").first().click();
    await expect(page.getByRole("heading", { name: "Chat acceptance", exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeFocused();
    await expect(page.getByRole("complementary", { name: "Agent sessions" })).toHaveCount(0);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("hold this stream");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("Hello from");
    const status = agentList
      .getByRole("button", { name: /hold this stream/ })
      .getByRole("img", { name: "Agent status: Working" });
    await expect(status).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Agent pane", exact: true }).locator("header .truncate"),
    ).toHaveText("hold this stream");
    await expect(status).toHaveAttribute("data-row-state", "working");
    const row = agentList.locator("button[data-agent-id]").first();
    // Working indicators animate whole elements in CSS. WebKit (the Mac app) lays the whole window
    // out again for each frame of an animated part inside an SVG, or for a character swapped by a
    // timer, which with long chats on screen kept a core busy while an agent worked.
    expect(
      await page.evaluate(() =>
        document
          .getAnimations()
          .map((animation) => (animation.effect as KeyframeEffect | null)?.target)
          .filter((target) => target instanceof SVGElement && !(target instanceof SVGSVGElement))
          .map((target) => (target as Element).tagName),
      ),
    ).toEqual([]);
    const mutations = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const log = document.querySelector('[role="log"]');
          if (!log) return resolve(-1);
          let count = 0;
          const observer = new MutationObserver((records) => (count += records.length));
          observer.observe(log, { subtree: true, childList: true, characterData: true });
          setTimeout(() => {
            observer.disconnect();
            resolve(count);
          }, 600);
        }),
    );
    // Only the elapsed time may change, once a second.
    expect(mutations).toBeLessThanOrEqual(2);
    // A working row spins at its end, where its age would only say "now".
    await expect(row.locator("[data-row-working] svg")).toBeVisible();
    await expect(row.locator(".tabular-nums")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("working-row.png") });
    // Folded, the workspace keeps showing that one of its chats is working.
    const fold = page.locator("[data-workspace-toggle]").first();
    await fold.hover({ force: true });
    await fold.click();
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    const folded = page.locator('[data-workspace-attention="working"]');
    await expect(folded).toHaveAttribute("aria-label", "1 chat working");
    await expect(folded.locator("svg")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("working-workspace.png") });
    await fold.hover({ force: true });
    await fold.click();
    await expect(fold).toHaveAttribute("aria-expanded", "true");
    await expect(folded).toHaveCount(0);
    expect((await row.boundingBox())?.height).toBeLessThanOrEqual(28);
    await expect(row.locator(".truncate")).toHaveCSS("white-space", "nowrap");
    await expect(row.locator(".truncate")).toHaveCSS("text-overflow", "ellipsis");

    await second.goto(test.info().project.use.baseURL ?? "http://localhost:1420");
    await expect(second.getByRole("log")).toContainText("Hello from");
    await second.reload();
    await expect(second.getByRole("log")).toContainText("hold this stream");
    await expect(
      second.getByRole("log").getByText("hold this stream", { exact: true }),
    ).toHaveCount(1);
    await second.getByRole("button", { name: "Interrupt agent", exact: true }).click();
    await expect(page.getByLabel("Agent status: Interrupted").first()).toBeVisible();
    await page.getByRole("textbox", { name: "Message Codex" }).fill("approve command");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const approval = second.getByRole("region", { name: "Allow command execution?" });
    await expect(approval).toBeVisible();
    // What an agent asks can be selected and copied, like the messages above it.
    const asked = approval.getByRole("heading", { name: "Allow command execution?" });
    await asked.click({ clickCount: 3 });
    expect(
      await asked.evaluate((element) => element.ownerDocument.getSelection()?.toString().trim()),
    ).toBe("Allow command execution?");
    await second.getByRole("button", { name: "Decline", exact: true }).click();
    // The open chat has seen its finished turn, so it reads as Ready rather than Done.
    await expect(page.getByText(/^Worked for /)).toBeVisible();
    await expect(page.getByLabel("Agent status: Ready").first()).toBeVisible();
    await expect(row.getByRole("img", { name: "Agent status: Ready" })).toBeVisible();
    await expect(page.getByText(/^Completed:/)).toHaveCount(0);
    await expect(page.getByLabel("Elapsed time", { exact: true })).toHaveCount(0);
    await expect(agentList.locator("[data-row-state]")).toHaveCount(0);

    await expect(page.getByRole("button", { name: "Allow once", exact: true })).toHaveCount(0);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await second.getByRole("radio", { name: "Blue Use blue", exact: true }).click();
    await second.getByRole("button", { name: "Submit answer", exact: true }).click();
    await expect(page.getByText(/^Worked for /)).toHaveCount(2);
    await expect(page.getByLabel("Agent status: Ready").first()).toBeVisible();
    await page.getByRole("textbox", { name: "Message Codex" }).fill("hello again");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("Hello from Codex");
    const replyFooter = page.getByRole("article").filter({ hasText: "Hello from Codex" }).last();
    await expect(replyFooter.getByText(/^Worked for /)).toBeVisible();
    const copy = replyFooter.getByRole("button", { name: "Copy message", exact: true });
    await expect(copy).toBeVisible();
    await expect(copy).not.toHaveAttribute("title");
    await copy.hover();
    await expect(page.getByRole("tooltip")).toContainText("Copy message");
    await page.mouse.move(0, 0);
    await page.getByRole("button", { name: "Pane actions" }).click();
    await page.getByRole("menuitemradio", { name: "Terminal", exact: true }).click();
    await expect(page.locator(".xterm").filter({ visible: true })).toBeVisible();
    // The chat leaves its tab but stays under its workspace, in "Closed chats", to come back.
    const open = "button[data-agent-id]:not([data-agent-closed])";
    const closed = "button[data-agent-closed]";
    await expect(agentList.locator(open)).toHaveCount(0);
    await showClosedChats(page, "Chat acceptance");
    await expect(agentList.locator(closed)).toHaveCount(1);
    const remoteAgents = second.getByRole("list", { name: "Chat acceptance tabs", exact: true });
    await expect(remoteAgents.locator(open)).toHaveCount(0);
    await second.reload();
    await expect(remoteAgents.locator(open)).toHaveCount(0);
    await showClosedChats(second, "Chat acceptance");
    await expect(remoteAgents.locator(closed)).toHaveCount(1);
    await page.getByRole("button", { name: "Pane actions" }).click();
    await page.getByRole("menuitemradio", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    await expect(agentList.locator(open)).toHaveCount(1);
    await page.getByRole("button", { name: "Close pane", exact: true }).click();
    // The new chat never sent a message, so only the first one is kept.
    await expect(agentList.locator(open)).toHaveCount(0);
    await expect(agentList.locator(closed)).toHaveCount(1);
    await expect(remoteAgents.locator(open)).toHaveCount(0);
    await second.reload();
    await expect(remoteAgents.locator(open)).toHaveCount(0);
    await page.screenshot({ path: "test-results/chat.png" });
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("a quoted prompt in a reply copies as the Markdown the agent wrote", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-chat-quote-"));
  try {
    await signedIn(page);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/");
    await seedProject(page, "Chat quote", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("quoted-prompt");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const quote = page.getByRole("log").locator(".chat-quote");
    await expect(quote.getByText("Part 1: Railway")).toBeVisible();
    // A complete block, and no wider than the message it sits in.
    await expect(quote).toHaveCSS("border-right-style", "solid");
    await expect(quote).toHaveCSS("border-bottom-style", "solid");
    const widths = await quote.evaluate((element) => ({
      own: element.getBoundingClientRect().right,
      message: element.parentElement?.getBoundingClientRect().right,
      scrolled: element.scrollWidth - element.clientWidth,
    }));
    expect(widths.own).toBeLessThanOrEqual(widths.message ?? 0);
    expect(widths.scrolled).toBe(0);
    // One button for the whole quote, with the quote inside it copied along.
    const copy = page.getByRole("button", { name: "Copy quote", exact: true });
    await expect(copy).toHaveCount(1);
    await copy.click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(
        [
          "Put the site live at [the domain](https://example.com).",
          "",
          "**Part 1: Railway**",
          "",
          "1. Open the project.",
          "2. Click **+ New**.",
          "",
          "> A note inside the prompt.",
        ].join("\n"),
      );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a chat's tool steps read in plain words, with what ran behind each chevron", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-plain-steps-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Plain steps", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await composer.fill("primitive-plain-steps");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const log = page.getByRole("log");
    await expect(log).toContainText("Fixed the cart total");
    // The finished turn's steps are one line; opened, each reads as what it did, in plain words.
    await log.getByRole("button", { name: /^Ran 2 commands/ }).click();
    const steps = log.getByRole("article", { name: "Tool call", exact: true });
    await expect(steps).toHaveCount(5);
    // A command the agent described reads as its description; one it did not, as a command.
    const line = (index: number) => steps.nth(index).getByRole("button").first();
    await expect(line(0)).toHaveAccessibleName("Run test suite before the fix");
    await expect(line(1)).toHaveAccessibleName("Ran a command");
    // A file by its own name, never its folder; a search as searching the project.
    await expect(line(2)).toHaveAccessibleName("Read README.md");
    await expect(line(3)).toHaveAccessibleName(/^Edited cart\.js/);
    await expect(line(4)).toHaveAccessibleName("Searched the project");
    // One space's width between the verb and what it acted on, not the row's wider gap.
    for (const index of [1, 2, 4]) {
      const gap = await steps.nth(index).evaluate((row) => {
        const words = [...row.querySelectorAll("span")].filter(
          (span) => span.children.length === 0 && span.textContent?.trim(),
        );
        const [verb, target] = words;
        if (!verb || !target) return -1;
        return target.getBoundingClientRect().left - verb.getBoundingClientRect().right;
      });
      expect(gap).toBeGreaterThan(1);
      expect(gap).toBeLessThan(6);
    }
    expect(await log.innerText()).not.toContain(directory);
    await page.screenshot({
      path: test.info().outputPath("chat-tool-steps.png"),
      animations: "disabled",
    });
    // The command itself, its output and the search's pattern stay behind the chevron.
    await line(0).click();
    await expect(steps.nth(0)).toContainText("pnpm test --filter cart");
    await expect(steps.nth(0)).toContainText("Tests 12 passed");
    await line(4).click();
    await expect(steps.nth(4)).toContainText("calculateTotal");

    // An approval leads with the same plain words; its command is behind "Review request details".
    await composer.fill("Please approve the described command");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const card = page.locator("[data-pending-input]");
    await expect(card.locator("[data-pending-plain]")).toHaveText("Run the test suite");
    await expect(card).not.toContainText("pnpm test");
    const details = card.getByRole("button", { name: "Review request details" });
    await expect(details).toHaveAttribute("aria-expanded", "false");
    await details.click();
    await expect(card).toContainText("pnpm test");
    await card.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(card).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
