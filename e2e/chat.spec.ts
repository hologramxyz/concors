import { seedProject } from "./support/projects.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";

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
    // The working badge overlaps the provider logo’s bottom-right corner.
    await expect(status.locator("[data-row-working] svg")).toBeVisible();
    expect(
      await status.evaluate((icon) => {
        const mark = icon.getBoundingClientRect();
        const badge = icon.querySelector("[data-row-working]")?.getBoundingClientRect();
        if (!badge) return false;
        return (
          badge.left < mark.right &&
          badge.right >= mark.right &&
          badge.top < mark.bottom &&
          badge.bottom >= mark.bottom
        );
      }),
    ).toBe(true);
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
    // A nav row: 36px (design system: size.row).
    expect((await row.boundingBox())?.height).toBeLessThanOrEqual(36);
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
    const approval = second.getByRole("region", { name: "Allow Codex to run this command?" });
    await expect(approval).toBeVisible();
    // The question sits on the composer, so the turn's status is above it rather than between them.
    const waiting = second.locator("[data-chat-dock] [data-live-line]");
    await expect(waiting).toHaveText("Waiting for your approval");
    await expect(waiting.locator(".agent-shimmer, .braille-spinner")).toHaveCount(0);
    // What an agent asks can be selected and copied, like the messages above it.
    const asked = approval.getByRole("heading", { name: "Allow Codex to run this command?" });
    await asked.click({ clickCount: 3 });
    expect(
      await asked.evaluate((element) => element.ownerDocument.getSelection()?.toString().trim()),
    ).toBe("Allow Codex to run this command?");
    await second.getByRole("button", { name: "Decline", exact: true }).click();
    // The open chat has seen its finished turn, so it reads as Ready rather than Done.
    // A finished turn reads how long it worked; an activity under a second, what it did.
    const finished = page
      .getByRole("article", { name: "Turn activity" })
      .getByRole("button", { name: /^(?:Worked for|Ran|Read|Created|Edited|Searched|Used) / });
    await expect(finished).toBeVisible();
    await expect(page.getByLabel("Agent status: Ready").first()).toBeVisible();
    await expect(row.getByRole("img", { name: "Agent status: Ready" })).toBeVisible();
    await expect(page.getByText(/^Completed:/)).toHaveCount(0);
    await expect(page.getByLabel("Elapsed time", { exact: true })).toHaveCount(0);
    await expect(agentList.locator("[data-row-state]")).toHaveCount(0);

    await expect(page.getByRole("button", { name: "Allow once", exact: true })).toHaveCount(0);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    // The chat's question card pages: a single question's pick is its answer, sent at once.
    await second.getByRole("radio", { name: "Blue Use blue", exact: true }).click();
    await expect(page.getByLabel("Agent status: Ready").first()).toBeVisible();
    await expect(page.getByText("Questions: Which color?: Blue")).toBeVisible();
    await page.getByRole("textbox", { name: "Message Codex" }).fill("hello again");
    const sentAt = performance.now();
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("Hello from Codex");
    // The second client can take over a second to answer. That gives the question its
    // own duration, but only the approval has activity, and zero seconds stays hidden.
    await expect(page.getByRole("button", { name: "Copy message", exact: true })).toHaveCount(2);
    await expect(finished).toHaveCount(1);
    await expect(page.getByText("Worked for 0s", { exact: true })).toHaveCount(0);
    const replyFooter = page.getByRole("article").filter({ hasText: "Hello from Codex" }).last();
    const copy = replyFooter.getByRole("button", { name: "Copy message", exact: true });
    await expect(copy).toBeVisible();
    // A loaded runner can legitimately take a second or more. Only a short round
    // trip guarantees a zero-second turn. Longer turns still cannot show zero.
    const elapsed = performance.now() - sentAt;
    const duration = replyFooter.getByText(/^Worked for /);
    if (elapsed < 1000) await expect(duration).toHaveCount(0);
    else if (await duration.count()) {
      await expect(duration).toHaveText(/^Worked for [1-9]\d*s$/);
    }
    await expect(copy).not.toHaveAttribute("title");
    await copy.hover();
    await expect(page.getByRole("tooltip")).toContainText("Copy message");
    await page.mouse.move(0, 0);
    await page.getByRole("button", { name: "Pane actions" }).click();
    await page.getByRole("menuitemradio", { name: "Terminal", exact: true }).click();
    await expect(page.locator(".xterm").filter({ visible: true })).toBeVisible();
    // Switching profiles hides the idle chat on both clients.
    const open = "button[data-agent-id]:not([data-agent-closed])";
    const closed = "button[data-agent-closed]";
    await expect(agentList.locator(open)).toHaveCount(0);
    await expect(agentList.locator(closed)).toHaveCount(0);
    const remoteAgents = second.getByRole("list", { name: "Chat acceptance tabs", exact: true });
    await expect(remoteAgents.locator(open)).toHaveCount(0);
    await second.reload();
    await expect(remoteAgents.locator(open)).toHaveCount(0);
    await expect(remoteAgents.locator(closed)).toHaveCount(0);
    await page.getByRole("button", { name: "Pane actions" }).click();
    await page.getByRole("menuitemradio", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    await expect(agentList.locator(open)).toHaveCount(1);
    await page.getByRole("button", { name: "Close pane", exact: true }).click();
    // Neither chat needs attention after the pane closes.
    await expect(agentList.locator(open)).toHaveCount(0);
    await expect(agentList.locator(closed)).toHaveCount(0);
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
    await expect(quote).not.toContainText("browser-complete");
    // A quote has one leading rule, distinct from a fenced code panel.
    await expect(quote).toHaveCSS("border-left-style", "solid");
    await expect(quote).toHaveCSS("border-right-width", "0px");
    await expect(quote).toHaveCSS("border-bottom-width", "0px");
    const widths = await quote.evaluate((element) => ({
      own: element.getBoundingClientRect().right,
      message: element.parentElement?.getBoundingClientRect().right,
      scrolled: element.scrollWidth - element.clientWidth,
    }));
    expect(widths.own).toBeLessThanOrEqual(widths.message ?? 0);
    expect(widths.scrolled).toBe(0);
    // One button for the whole quote, with the quote inside it copied along.
    // The reply is written out, so the quote is whole once its last words are there.
    await expect(page.getByRole("log")).toContainText("That's all.");
    const copy = page.getByRole("button", { name: "Copy quote", exact: true });
    await expect(copy).toHaveCount(1);
    await copy.click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(
        [
          "Put the site live at [the domain](https://example.com).",
          "Then check that it responds.",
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

test("browser-complete markers stay out of agent replies but remain visible as code", async ({
  page,
}, testInfo) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-chat-browser-markers-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Browser check", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("Show browser-check results");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const reply = page.getByRole("article").filter({ hasText: "I checked the development app" });
    await expect(reply.getByText("The first request took longer than expected.")).toBeVisible();
    await expect(reply.locator("p code")).toHaveText('::browser-complete{title="Example"}');
    await expect(reply.locator("pre code")).toHaveText('::browser-complete{title="Example"}');
    await reply.screenshot({
      path: testInfo.outputPath("browser-complete.png"),
      animations: "disabled",
    });
    await expect(reply).not.toContainText(
      '::browser-complete{title="Checked development app startup"}',
    );
    await expect(reply).not.toContainText('::browser-complete{title="Found a startup delay"}');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
