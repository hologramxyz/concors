import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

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
    await page.getByRole("checkbox", { name: "Unit tests Run the focused suite" }).click();
    await page.getByRole("checkbox", { name: "Type check Verify types" }).click();
    await expect(page.getByRole("textbox", { name: "Additional notes", exact: true })).toHaveValue(
      "Keep the public API stable.",
    );
    await page.getByRole("textbox", { name: "Additional notes", exact: true }).fill("");
    await page.getByRole("button", { name: "Submit answers", exact: true }).click();
    // The open chat has seen its finished turn, so it reads as Ready rather than Done.
    await expect(page.getByLabel("Agent status: Ready").first()).toBeVisible();
    const answer = page.getByRole("log").getByText(/^Answered by you:/);
    await expect(answer).toContainText("Unit tests, Type check");
    await send("primitive-plan");
    await expect(
      page.getByRole("heading", { name: "Implementation plan", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Request changes", exact: true }).click();
    await expect(page.getByLabel("Agent status: Ready").first()).toBeVisible();
    await send("primitive-read");
    await page
      .getByRole("article", { name: "Tool call", exact: true })
      .getByRole("button")
      .first()
      .click();
    await expect(
      page.getByText("export const previewWorks = true;", { exact: true }),
    ).toBeVisible();
    await send("primitive-tool-run");
    // A finished turn's calls fold into one summary line that opens to a row per call.
    const run = page.getByRole("article", { name: "Tool calls", exact: true });
    await expect(run).toHaveCount(1);
    await expect(run).toContainText("Used 4 tools");
    await run.getByRole("button").first().click();
    await expect(run.getByRole("article", { name: "Tool call", exact: true })).toHaveCount(4);
    await expect(run).toContainText("Tool search");
    // Supervisor's own calls say what they did, not the tool's name and its operation. The verb
    // and what it acted on are separate spans, set apart by the row's gap.
    await expect(run).toContainText(/Listed\s*workspaces/);
    await expect(run).toContainText(/Listed\s*chats/);
    await expect(run).toContainText(/Checked\s*delivery status/);
    await expect(run).not.toContainText("Concors control");
    await expect(run).not.toContainText("mcp__");
    await page.locator('input[type="file"]').setInputFiles({
      name: "notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Durable attachment preview"),
    });
    const turns = await page.getByText(/^Worked for /).count();
    await send("Read these notes");
    await expect(page.getByText(/^Worked for /)).toHaveCount(turns + 1);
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
