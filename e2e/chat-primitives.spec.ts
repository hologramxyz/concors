import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider, openStepRuns } from "./support/agents.ts";

test("chat presents native forms, plan review, file content and durable attachment previews", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-primitives-ui-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Chat primitives", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const input = page.getByRole("textbox", { name: "Message Codex" });
    const send = async (text: string) => {
      await input.fill(text);
      await page.getByRole("button", { name: "Send message", exact: true }).click();
    };
    await send("primitive-form");
    await expect(page.getByLabel("Agent status: Needs input").first()).toBeVisible();
    // One question at a time: the checks, then the optional notes, which Skip leaves out.
    const card = page.locator("[data-paged-questions]");
    await expect(card).toContainText("1 of 2");
    await expect(page.getByRole("button", { name: "Cancel turn", exact: true })).toHaveCount(0);
    await page.getByRole("checkbox", { name: "Unit tests Run the focused suite" }).click();
    await page.getByRole("checkbox", { name: "Type check Verify types" }).click();
    await expect(card).toContainText("2 selected");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(card).toContainText("2 of 2");
    await expect(page.getByRole("textbox", { name: "Additional notes", exact: true })).toHaveValue(
      "Keep the public API stable.",
    );
    await page.getByRole("textbox", { name: "Additional notes", exact: true }).fill("");
    // Right after a change of question the card ignores a pointer's click for a moment.
    await expect(card).not.toHaveAttribute("data-settling");
    await expect(card).not.toHaveAttribute("data-skip-settling");
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    // The open chat has seen its finished turn, so it reads as Ready rather than Done.
    await expect(page.getByLabel("Agent status: Ready").first()).toBeVisible();
    await expect(page.getByRole("log")).toContainText("Unit tests, Type check");
    await send("primitive-plan");
    await expect(
      page.getByRole("heading", { name: "Implementation plan", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Request changes", exact: true }).click();
    await expect(page.getByLabel("Agent status: Ready").first()).toBeVisible();
    await send("primitive-read");
    const activity = page.getByRole("article", { name: "Turn activity", exact: true });
    await activity
      .last()
      .getByRole("button", { name: /^(?:Worked for|Ran|Read|Created|Edited|Searched|Used) / })
      .click();
    await activity
      .last()
      .getByRole("article", { name: "Tool call", exact: true })
      .getByRole("button")
      .first()
      .click();
    await expect(
      page.getByText("export const previewWorks = true;", { exact: true }),
    ).toBeVisible();
    await send("primitive-tool-run");
    const run = activity.last();
    await expect(activity).toHaveCount(2);
    await run
      .getByRole("button", { name: /^(?:Worked for|Ran|Read|Created|Edited|Searched|Used) / })
      .click();
    await openStepRuns(run);
    await expect(run.getByRole("article", { name: "Tool call", exact: true })).toHaveCount(4);
    await expect(run).toContainText("Tool search");
    // MCP tools read by name, never by their raw `mcp__server__tool` form.
    await expect(run).not.toContainText("mcp__");
    await page.locator('input[type="file"]').setInputFiles({
      name: "notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Durable attachment preview"),
    });
    const turns = await page.getByRole("button", { name: "Copy message", exact: true }).count();
    await send("Read these notes");
    await expect(page.getByRole("button", { name: "Copy message", exact: true })).toHaveCount(
      turns + 1,
    );
    await expect(page.getByLabel("Agent status: Ready").first()).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "notes.md", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("# Durable attachment preview");
    await page.getByRole("button", { name: "Close attachment" }).click();
    await page.screenshot({ path: test.info().outputPath("chat-primitives.png") });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a command failure and its retry stay in one timed activity group", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-activity-ui-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Turn activity", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("primitive-activity-recovery");
    await page.getByRole("button", { name: "Send message", exact: true }).click();

    const timeline = page.getByRole("log");
    const activity = timeline.getByRole("article", { name: "Turn activity", exact: true });
    await expect(activity).toHaveCount(1);
    const activityButton = activity.getByRole("button", {
      name: /^Ran 4 commands 1 command failed$/,
    });
    await expect(activityButton).toHaveAttribute("aria-expanded", "false");
    // The question sits on the composer, so the turn's status is above it rather than between them.
    const waiting = page.locator("[data-chat-dock] [data-live-line]");
    await expect(waiting).toHaveText("Waiting for your approval");
    await expect(waiting.getByLabel("Elapsed time")).toHaveCount(0);
    await expect(timeline.getByText("I found the issue and will retry the command.")).toBeVisible();
    const copies = timeline.getByRole("button", { name: "Copy message", exact: true });
    // A turn still running has no last word yet, so its progress line has nothing to copy.
    await expect(copies).toHaveCount(0);
    const allow = page.getByRole("button", { name: "Allow once", exact: true });
    await expect(allow).toBeVisible();
    await activityButton.click();
    await openStepRuns(activity);

    const calls = activity.getByRole("article", { name: "Tool call", exact: true });
    // The retry is already visible while it waits for approval.
    await expect(calls).toHaveCount(4);
    await expect(calls.nth(0)).toContainText("git status --short");
    await expect(calls.nth(1)).toContainText(/pnpm test.*Exit code 103/);
    await expect(calls.nth(1)).toContainText("Error: fixture could not load");
    await expect(calls.nth(2)).toContainText("git diff --stat");
    await expect(calls.nth(3)).toContainText("pnpm test --run");
    await calls
      .nth(1)
      .getByRole("button", { name: /pnpm test.*Exit code 103/ })
      .click();
    await expect(calls.nth(1).getByText("Tests: 1 failed", { exact: false })).toBeVisible();

    await allow.click();
    await expect(timeline.getByText("The retry passed.")).toBeVisible();
    // Only the reply the turn ended with can be copied, not the progress line before it.
    await expect(copies).toHaveCount(1);
    await expect(
      timeline
        .getByRole("article")
        .filter({ hasText: "I found the issue and will retry the command." })
        .getByRole("button", { name: "Copy message", exact: true }),
    ).toHaveCount(0);
    const worked = activity.getByRole("button", { name: /^Worked for .*1 command failed/ });
    await expect(worked).toHaveAttribute("aria-expanded", "true");
    await expect(timeline.getByText(/^Worked for /)).toHaveCount(1);
    await expect(activity).toHaveCount(1);
    await expect(calls).toHaveCount(4);
    await expect(calls.nth(1).getByText("Tests: 1 failed", { exact: false })).toBeVisible();
    await expect(calls.nth(3)).toContainText("pnpm test --run");
    await worked.click();
    await expect(timeline.getByText("The retry passed.")).toBeVisible();
    await expect(worked).toHaveAttribute("aria-expanded", "false");

    await page.reload();
    await expect(worked).toBeVisible();
    await expect(activity).toHaveCount(1);
    await worked.click();
    await openStepRuns(activity);
    await expect(calls).toHaveCount(4);
    await expect(calls.nth(1)).toContainText(/pnpm test.*Exit code 103/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a turn whose only command failed says so once", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-failed-ui-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Failed command", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("primitive-failed-command");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const activity = page.getByRole("log").getByRole("article", { name: "Turn activity" });
    // The turn ends within a second, so the row keeps what it says rather than a time.
    const header = activity.getByRole("button", { name: "1 command failed", exact: true });
    await expect(header).toBeVisible();
    await expect(activity).not.toContainText("Ran 1 command");
    await header.click();
    await expect(activity.getByRole("article", { name: "Tool call", exact: true })).toContainText(
      "Exit code 1",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
