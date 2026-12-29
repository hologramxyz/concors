import { seedProject } from "./support/projects.ts";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider, openStepRuns } from "./support/agents.ts";
test("agent controls, uploads, tool details, plans, sub-agents, dictation and queued prompts work together", async ({
  page,
}) => {
  // This end-to-end journey includes uploads, streaming, a reload and narrow-layout checks.
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-composer-"));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await signedIn(page);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.addInitScript(() => {
      class Recognition {
        continuous = false;
        interimResults = false;
        lang = "en";
        onresult: ((event: unknown) => void) | null = null;
        onend: (() => void) | null = null;
        start() {
          this.onresult?.({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: "dictated message" } }],
          });
        }
        stop() {
          this.onend?.();
        }
        abort() {
          this.onend?.();
        }
      }
      Object.defineProperty(window, "SpeechRecognition", { value: Recognition });
    });
    await page.goto("/");
    await seedProject(page, "Composer acceptance", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).waitFor();
    await expect(page.getByLabel("Agent and model")).toBeEnabled();
    await page.getByLabel("Agent and model", { exact: true }).click();
    await expect(page.getByRole("button", { name: "Refresh agent models" })).toHaveCount(0);
    const search = page.getByRole("combobox", { name: "Search models" });
    await expect(search).toBeFocused();
    await search.fill("Fixture");
    await page.getByRole("button", { name: "Back to providers", exact: true }).click();
    const providerSearch = page.getByRole("combobox", { name: "Search providers" });
    await expect(providerSearch).toBeFocused();
    await expect(providerSearch).toHaveValue("");
    await expect(page.getByRole("listbox", { name: "Providers", exact: true })).toBeVisible();
    await providerSearch.fill("Codex");
    await providerSearch.press("Enter");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await search.press("Escape");
    await expect(page.getByLabel("Agent and model", { exact: true })).toBeFocused();
    await page.getByLabel("Agent and model", { exact: true }).click();
    await expect(search).toBeVisible();
    await page.getByRole("combobox", { name: "Search models" }).fill("Fixture");
    await page.getByRole("option", { name: "Fixture model", exact: true }).click();
    await expect(page.getByLabel("Agent and model", { exact: true })).toHaveText("Fixture model");
    await expect(page.getByLabel("Thinking effort")).toBeEnabled();
    await page.getByLabel("Thinking effort", { exact: true }).click();
    await page.getByRole("option", { name: "High", exact: true }).click();
    await expect(page.getByLabel("Thinking effort", { exact: true })).toHaveText("High");
    await expect(page.getByLabel("Permission mode")).toBeEnabled();
    await page.getByLabel("Permission mode", { exact: true }).click();
    await page.getByRole("option", { name: /Auto-review/ }).click();
    await expect(page.getByLabel("Permission mode")).toHaveAttribute("data-value", "auto-review");
    await expect(page.getByLabel("Permission mode", { exact: true })).toHaveText("Auto-review");
    await expect(
      page.getByRole("button", { name: "Attach files", exact: true }).locator("svg"),
    ).toHaveClass(/lucide-plus/);
    await expect(page.getByLabel("Plan mode", { exact: true })).toHaveText("");
    await expect(page.getByLabel("Speed", { exact: true })).toHaveText("");
    await expect(page.getByLabel("Permission mode")).toBeEnabled();
    await page.getByLabel("Upload files").setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("A project note"),
    });
    await expect(page.getByRole("button", { name: "Remove notes.txt", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Start dictation", exact: true }).click();
    await page.getByRole("button", { name: "Edit dictated message", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toHaveValue(
      "dictated message",
    );
    await page.getByLabel("Plan mode", { exact: true }).click();
    await expect(page.getByLabel("Plan mode", { exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByLabel("Speed", { exact: true })).toBeEnabled();
    await page.getByLabel("Speed", { exact: true }).click();
    await page.getByRole("option", { name: /Fast/ }).click();
    await expect(page.getByLabel("Speed", { exact: true })).toBeEnabled();
    await expect(page.getByText("Enter to send", { exact: false })).toHaveCount(0);
    await expect(page.getByTestId("pane-agent-loading")).toHaveCount(0);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("rich hold");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await page.getByRole("log").getByRole("button", { name: "notes.txt", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("A project note");
    await page.getByRole("button", { name: "Close attachment", exact: true }).click();
    await expect(page.getByTestId("pane-agent-loading")).toBeVisible();
    // The dock carries the live timer; the timeline still has its activity disclosure.
    const liveLine = page.locator("[data-chat-footer] [data-live-line]");
    await expect(liveLine).toHaveCount(1);
    await expect(liveLine).toContainText("Running echo fixture");
    const activity = page
      .getByRole("article", { name: "Turn activity" })
      .getByRole("button", { name: /^Ran 1 command and edited 1 file/ });
    await expect(activity).toHaveAttribute("aria-expanded", "false");
    await activity.click();
    await openStepRuns(page.getByRole("article", { name: "Turn activity" }));
    // The finished edit and the running command are both in that activity.
    const edited = page
      .getByRole("article", { name: "Tool call", exact: true })
      .filter({ hasText: "example.ts" });
    await expect(edited).toHaveAttribute("data-tool-status", "completed");
    // The live label breathes in opacity, which WebKit animates without repainting its text.
    const label = liveLine.locator(".agent-shimmer").first();
    await expect(label).toHaveCSS("animation-name", "agent-working-fade");
    await expect(label).toHaveCSS("background-image", "none");
    const opacity = await label.evaluate((el) => getComputedStyle(el).opacity);
    await expect.poll(() => label.evaluate((el) => getComputedStyle(el).opacity)).not.toBe(opacity);
    await expect(page.locator('[data-tool-status="completed"] .agent-shimmer')).toHaveCount(0);
    // One spinner for the turn's steps, the live line's. (A working sub-agent and the plan's
    // current step keep their own on their cards.)
    await expect(
      page
        .getByRole("log")
        .locator('article[aria-label="Tool call"], article[aria-label="Tool calls"]')
        .locator(".braille-spinner"),
    ).toHaveCount(0);
    const spinner = liveLine.locator(".braille-spinner");
    await expect(spinner).toHaveAttribute("aria-hidden", "true");
    const dots = spinner.locator("span");
    await expect(dots).toHaveCount(6);
    // A single row can still animate. Check the Braille layout too.
    const grid = await dots.evaluateAll((nodes) => {
      const boxes = nodes.map((node) => node.getBoundingClientRect());
      return {
        columns: new Set(boxes.map((box) => box.left)).size,
        rows: new Set(boxes.map((box) => box.top)).size,
      };
    });
    expect(grid).toEqual({ columns: 2, rows: 3 });
    const dot = dots.first();
    await expect(dot).toBeVisible();
    const brightness = () => dot.evaluate((el) => getComputedStyle(el).opacity);
    const initial = await brightness();
    await expect.poll(brightness).not.toBe(initial);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(dot).toHaveCSS("animation-name", "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const elapsed = liveLine.getByLabel("Elapsed time", { exact: true });
    await expect(elapsed).toBeVisible();
    const initialElapsed = await elapsed.innerText();
    await expect(elapsed).not.toHaveText(initialElapsed);
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toHaveCSS(
      "font-size",
      "14px",
    );
    await expect(page.getByLabel("Agent plan")).toContainText("Implement the change");
    const subAgent = page.getByRole("region", { name: "Sub-agents" }).getByRole("button");
    // While it works, its one row names its task and that it is running a command, not which.
    await expect(subAgent).toContainText("Check the test coverage");
    await expect(subAgent).toContainText("Running a command");
    await expect(page.getByLabel("Sub-agent activity")).toHaveCount(0);
    await subAgent.click();
    const details = page.getByRole("complementary", { name: "Sub-agent details" });
    const steps = details.getByRole("list", { name: "Steps" });
    await expect(steps.getByRole("listitem")).toHaveCount(2);
    // The command itself is in its opened list of steps.
    await expect(steps).toContainText("pnpm test --coverage");
    await expect(steps.getByRole("listitem").first()).toHaveAttribute(
      "data-step-status",
      "completed",
    );
    await expect(details).toContainText("Inspecting tests");
    await subAgent.click();
    await expect(details).toHaveCount(0);
    await expect(page.getByLabel("Context window")).toContainText("25%");
    await expect(page.getByLabel("Permission mode")).toBeEnabled();
    await page.getByRole("button", { name: "Thinking effort", exact: true }).click();
    await page.getByRole("option", { name: "Low", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Thinking effort", exact: true }),
    ).toHaveAttribute("data-value", "low");
    await expect(page.getByLabel("Thinking effort", { exact: true })).toHaveText("Low");
    await expect(page.getByRole("heading", { name: "Preview", exact: true })).toBeVisible();
    await expect(page.getByRole("log").locator('[data-syntax="keyword"]').first()).toBeVisible();
    await page.getByRole("button", { name: "Copy code", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("const ready = true;");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(liveLine.locator(".agent-shimmer")).toHaveCSS("animation-name", "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // The command is visible in the activity and opens to its streaming output.
    const command = page
      .getByRole("article", { name: "Turn activity" })
      .getByRole("article", { name: "Tool call", exact: true })
      .filter({ hasText: "echo fixture" });
    await command.getByRole("button", { name: /^Running echo fixture/ }).click();
    await expect(
      command.locator('[data-shell-command] [data-syntax="function"]').first(),
    ).toHaveText("echo");
    await command.screenshot({ path: test.info().outputPath("command-colored.png") });
    await expect(liveLine.locator(".agent-shimmer").first()).toHaveCSS(
      "animation-name",
      "agent-working-fade",
    );
    await expect(command).toContainText("fixture output");
    await edited.getByRole("button", { name: /^Edited example\.ts/ }).click();
    await expect(page.getByText("+new line", { exact: true })).toBeVisible();
    await page.getByRole("textbox", { name: "Message Codex" }).fill("queued follow-up");
    // Enter would steer the running turn; ⌘/Ctrl+Enter queues the follow-up instead.
    await page.getByRole("textbox", { name: "Message Codex" }).press("ControlOrMeta+Enter");
    await expect(page.getByText("Queued", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Interrupt agent", exact: true }).click();
    await expect(page.getByText("Queue paused", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Resume queue", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("queued follow-up");
    await expect(page.getByRole("button", { name: "Queue message", exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel("Permission mode")).toHaveAttribute("data-value", "auto-review");
    await expect(page.getByLabel("Permission mode", { exact: true })).toHaveText("Auto-review");
    await expect(
      page.getByRole("button", { name: "Attach files", exact: true }).locator("svg"),
    ).toHaveClass(/lucide-plus/);
    await expect(page.getByLabel("Plan mode", { exact: true })).toHaveText("");
    await expect(page.getByLabel("Speed", { exact: true })).toHaveText("");
    await page.getByRole("log").getByRole("button", { name: "notes.txt", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("A project note");
    await page.getByRole("button", { name: "Close attachment", exact: true }).click();
    await expect(page.getByTestId("pane-agent-loading")).toHaveCount(0);
    await expect(page.getByRole("log").locator(".agent-shimmer")).toHaveCount(0);
    await page.getByLabel("Agent tasks").locator("summary").first().click();
    await expect(page.getByLabel("Agent tasks")).toContainText("Implement the change");
    await page.screenshot({ path: "test-results/agent-composer.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeVisible();
    // Sidebar width animates after the click; visibility does not mean layout has settled.
    await expect
      .poll(async () => {
        const composer = await page.getByRole("textbox", { name: "Message Codex" }).boundingBox();
        return composer ? composer.x + composer.width : Infinity;
      })
      .toBeLessThanOrEqual(390);
    await page.screenshot({ path: "test-results/agent-composer-mobile.png" });
    await page.getByLabel("Agent and model", { exact: true }).click();
    const back = page.getByRole("button", { name: "Back to providers", exact: true });
    await expect(back).toBeVisible();
    const popup = page.getByRole("dialog");
    const bounds = await popup.boundingBox();
    expect(bounds).not.toBeNull();
    if (!bounds) throw new Error("Model picker did not render");
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    await back.click();
    await page.getByRole("option", { name: /^Codex$/ }).click();
    await expect(search).toBeVisible();
    await search.press("Escape");
    await page.getByRole("button", { name: "Pane actions", exact: true }).click();
    for (const name of ["New chat", "Terminal", "Claude Code", "Codex", "OpenCode"])
      await expect(page.getByRole("menuitemradio", { name, exact: true })).toBeEnabled();
    await page.getByRole("menuitemradio", { name: "Terminal", exact: true }).click();
    await expect(page.locator(".concors-terminal .xterm")).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("an unconfirmed message can stop retrying, to edit it or remove its attachment", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-composer-unconfirmed-"));
  let swallow = false;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      // The daemon never hears of the prompt, so its delivery cannot be confirmed.
      if (swallow && event.type === "agent.request" && event.operation.kind === "send") return;
      server.send(raw);
    });
  });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Unconfirmed delivery", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: "spec.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4\n% fixture\n"),
      });
    const remove = page.getByRole("button", { name: "Remove spec.pdf", exact: true });
    await expect(remove).toBeVisible();
    // Uploaded before the clock stops, so only the prompt itself goes unconfirmed.
    await expect(page.locator('[data-upload="uploaded"]')).toHaveCount(1);
    await composer.fill("Here is the full context");
    await page.clock.install();
    swallow = true;
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await page.clock.runFor(36_000);
    await expect(page.getByText("Your message may not have arrived.")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("The machine didn’t answer");
    // Locked so that a retry sends exactly the same message.
    await expect(remove).toBeDisabled();

    await page.getByRole("button", { name: "Edit message", exact: true }).click();
    await expect(page.getByText("Your message may not have arrived.")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(composer).toHaveValue("Here is the full context");
    await remove.click();
    await expect(remove).toHaveCount(0);
    await composer.fill("Just the text");
    swallow = false;
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("Just the text");
    await expect(page.getByRole("log").getByRole("button", { name: "spec.pdf" })).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("an edit's path opens its file, and the rest of its row opens the step", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-edit-path-"));
  try {
    await writeFile(join(directory, "example.ts"), "export const fromDisk = true;\n");
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Edit paths", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    // Open the turn's activity while its command is still running.
    await page.getByRole("textbox", { name: "Message Codex" }).fill("rich hold");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await page
      .getByRole("article", { name: "Turn activity" })
      .getByRole("button", {
        name: /^Ran 1 command and edited 1 file/,
      })
      .click();
    await openStepRuns(page.getByRole("article", { name: "Turn activity" }));
    const edited = page
      .getByRole("log")
      .getByRole("article", { name: "Tool call", exact: true })
      .filter({ hasText: "example.ts" });
    const toggle = edited.getByRole("button", { name: /^Edited example\.ts/ });
    const path = edited.getByRole("button", { name: "example.ts", exact: true });
    await expect(path).toHaveAttribute("title", "example.ts");
    // Anywhere on the row but its path opens and closes the step: here, its icon.
    const icon = { position: { x: 6, y: 8 } };
    await toggle.click(icon);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText("+new line", { exact: true })).toBeVisible();
    await toggle.click(icon);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    // The path is a control of its own, reached by keyboard, and opens the file without the step.
    await path.focus();
    await expect(path).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "Code editor: example.ts" })).toBeVisible();
    // The chat is behind the file now, but its row is still there, and still closed.
    await expect(page.locator("button[aria-labelledby][aria-expanded]")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test.describe("pinned turn status", () => {
  const record = process.env["CONCORS_RECORD_PINNED_PLAN"] === "1";
  const viewport = { width: 1440, height: 900 };

  test("keeps the running plan and timer in view without a finished-turn card", async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(75_000);
    const directory = await mkdtemp(join(tmpdir(), "concors-pinned-plan-"));
    const demoPage = record
      ? await browser.newPage({
          baseURL,
          viewport,
          recordVideo: { dir: test.info().outputDir, size: viewport },
        })
      : null;
    page = demoPage ?? page;
    try {
      if (!demoPage) await page.setViewportSize(viewport);
      await signedIn(page);
      await page.goto("/");
      await seedProject(page, "Workspace review", directory);
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      const composer = page.getByRole("textbox", { name: "Message Codex" });
      const timeline = page.getByRole("log", { name: "Chat timeline" });
      const footer = page.locator("[data-chat-footer]");
      const line = page.locator("[data-live-line]");
      const plan = footer.getByLabel("Agent tasks");
      const summary = plan.locator("summary");
      if (record)
        await composer.pressSequentially("Review the workspace and recommend what to do next", {
          delay: 35,
        });
      else await composer.fill("Review the workspace and recommend what to do next");
      await composer.press("Enter");
      await expect(line).toHaveCount(1);
      await expect(timeline.locator("[data-live-line]")).toHaveCount(0);
      await expect(line).toContainText("Running rg --files");
      await expect(summary).toContainText("0 of 3 tasks");
      await expect(plan.locator('[data-step-status="inProgress"]')).toContainText(
        "Inspect the workspace",
      );
      await expect(plan.locator('[data-step-status="pending"]')).toHaveCount(2);
      await summary.click();
      await expect(plan).not.toHaveAttribute("open");
      await expect(summary.getByText("Inspect the workspace")).toBeVisible();
      await summary.click();
      await expect(plan).toHaveAttribute("open", "");
      await expect(plan.locator('[data-step-status="inProgress"]')).toContainText(
        "Check the regression coverage",
        { timeout: 19_000 },
      );
      await expect(summary).toContainText("1 of 3 tasks");
      await expect(line).toContainText("Running pnpm test");
      await expect(
        timeline.getByRole("heading", { name: "Keyboard paths", exact: true }),
      ).toBeAttached({ timeout: 12_000 });
      await timeline.hover();
      await page.mouse.wheel(0, -450);
      await expect(page.getByRole("button", { name: "Latest", exact: true })).toBeVisible();
      await expect(line).toBeInViewport();
      await expect(plan).toBeInViewport();
      await expect(line.locator(".agent-shimmer")).toHaveCSS(
        "animation-name",
        "agent-working-fade",
      );
      await expect(line.getByLabel("Elapsed time")).toBeVisible();
      if (record)
        await page.screenshot({ path: test.info().outputPath("pinned-while-scrolled.png") });
      await expect(plan.locator('[data-step-status="inProgress"]')).toContainText(
        "Review release notes",
        { timeout: 8000 },
      );
      await expect(summary).toContainText("2 of 3 tasks");
      await expect(line).toContainText("Running pnpm lint");
      if (record) await page.screenshot({ path: test.info().outputPath("plan-progress.png") });
      await expect(timeline.getByText(/^The workspace review is complete\./)).toBeAttached({
        timeout: 15_000,
      });
      await expect(timeline.getByText(/^Worked for /)).toBeAttached();
      await expect(line).toHaveCount(0);
      await expect(
        footer.getByRole("region", { name: "Turn summary", includeHidden: true }),
      ).toHaveCount(0);
      if (record) await page.screenshot({ path: test.info().outputPath("finished-turn.png") });
    } finally {
      await demoPage?.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

test("the composer warns when a chat bills an API key, and says nothing for a subscription", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-billing-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Billing", directory);
    // The fixture's Codex runs on an OpenAI API key, as Tong's Antigravity ran on a Gemini one.
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const key = page.getByRole("button", { name: "Billing: API key", exact: true });
    await expect(key).toBeVisible();
    // The attention pill, where a subscription says nothing, so a per-token bill catches the eye.
    await expect(key).toHaveCSS("background-color", "rgb(254, 206, 0)");
    await expect(key).toHaveCSS("height", "20px");
    await page.screenshot({ path: test.info().outputPath("billing-api-key.png") });
    await key.click();
    const explained = page.getByRole("dialog").filter({ hasText: "Billed per token" });
    await expect(explained).toContainText(
      "Charged per token to OpenAI API key, not a subscription. To use your ChatGPT plan instead, sign in to Codex with ChatGPT.",
    );
    await page.keyboard.press("Escape");
    await expect(explained).toHaveCount(0);

    // Its Claude Code is signed in to Max: a subscription shows nothing, as only a per-token
    // bill needs catching.
    await chooseProvider(page, "Claude Code");
    await expect(page.getByRole("button", { name: "Context window" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Billing:/ })).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
