import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

test("a sub-agent's conversation opens beside its chat, read-only, and follows it live", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-sub-agent-pane-"));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Sub-agents", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    // "hold" keeps the turn, and so the sub-agent it started, running.
    await composer.fill("rich hold");
    await page.getByRole("button", { name: "Send message", exact: true }).click();

    // While it works it shows once, above the composer, and not as a second row in the timeline.
    const row = page.getByRole("region", { name: "Sub-agents" }).getByRole("button");
    await expect(row).toContainText("Check the test coverage");
    await expect(page.getByLabel("Sub-agent activity")).toHaveCount(0);
    await row.click();

    const panel = page.getByRole("complementary", { name: "Sub-agent details" });
    await expect(panel).toBeVisible();
    // Beside the chat its header shares the pane's own row, on one line, as the card names it.
    const header = page.getByRole("group", { name: "Sub-agent details" });
    await expect(header.getByRole("status")).toHaveText("Working");
    await expect(header).toContainText("Check the test coverage");
    const rowOf = async (locator: typeof header) => {
      const box = await locator.boundingBox();
      if (!box) throw new Error("Header missing");
      return [Math.round(box.y), Math.round(box.height)];
    };
    expect(await rowOf(header)).toEqual(
      await rowOf(page.locator("[data-pane-id] header").filter({ visible: true }).first()),
    );
    // Progress first: how far it has got, and the plan it set itself.
    const progress = panel.getByRole("log", { name: "Sub-agent progress" });
    await expect(progress.getByRole("list", { name: "Steps" })).toContainText(
      "pnpm test --coverage",
    );
    await expect(panel.getByLabel("Agent plan")).toContainText("1 of 2 tasks");
    await expect(panel.getByLabel("Agent plan")).toContainText("Measure coverage");
    await page.screenshot({ path: test.info().outputPath("sub-agent-progress.png") });
    await panel.getByRole("tab", { name: "conversation" }).click();
    const timeline = panel.getByRole("log", { name: "Sub-agent timeline" });
    // Drawn as the chat draws its own: the prompt, then the command it ran.
    await expect(timeline).toContainText("Check the test coverage");
    await expect(timeline).toContainText("rg --files tests");
    // Read again while it works: its reply arrives without reopening anything.
    await expect(timeline).toContainText("Coverage is 82%.", { timeout: 10_000 });
    await expect(timeline.locator("strong")).toHaveText("82%");
    // Read-only: no composer of its own, and the chat's stays usable beside it.
    await expect(panel.getByRole("textbox")).toHaveCount(0);
    await expect(composer).toBeVisible();

    // A wide pane shows both side by side.
    const chatBox = await page.getByRole("log", { name: "Chat timeline" }).boundingBox();
    const panelBox = await panel.boundingBox();
    if (!chatBox || !panelBox) throw new Error("Chat or panel missing");
    expect(panelBox.x).toBeGreaterThanOrEqual(chatBox.x + chatBox.width - 1);
    await page.screenshot({ path: test.info().outputPath("sub-agent-wide.png") });

    // A narrow one shows the sub-agent over the chat instead of squeezing both.
    await page.setViewportSize({ width: 700, height: 850 });
    await expect
      .poll(async () => {
        const [pane, chat] = await Promise.all([
          panel.boundingBox(),
          page.locator(".chat-with-sub-agent").boundingBox(),
        ]);
        return pane && chat ? Math.round(chat.width - pane.width) : -1;
      })
      .toBe(0);
    await page.screenshot({ path: test.info().outputPath("sub-agent-narrow.png") });

    await timeline.click();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(row).toBeVisible();
    // Closing the panel is all Escape did: the turn behind it is still running. Stopping one takes
    // a moment to show, so give it the chance to.
    await page.waitForTimeout(1000);
    await expect(row).toHaveAttribute("data-sub-agent-state", "running");
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toHaveAttribute(
      "placeholder",
      /Steer/,
    );
    expect(errors).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a sub-agent sent to the background stays live after its turn ends, until it reports back", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-background-sub-agent-"));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Background sub-agents", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    // Allow time for three panel transitions before the fixture reports completion.
    await composer.fill("background pinned controls");
    await page.getByRole("button", { name: "Send message", exact: true }).click();

    // The turn that started it is over, yet the sub-agent is still working.
    await expect(page.getByRole("button", { name: "Copy message", exact: true })).toBeVisible();
    // It shows once, above the composer; its row joins the timeline when it ends.
    const row = page.getByLabel("Sub-agent activity");
    const pinned = page.getByRole("region", { name: "Sub-agents" });
    await expect(pinned).toBeVisible();
    await expect(row).toHaveCount(0);
    // Its steps keep arriving after the turn ended.
    await expect(pinned).toContainText("pnpm test --coverage");
    // The chat is done and free to take a message; the sidebar still says something runs for it.
    const agents = page.getByRole("list", { name: "Background sub-agents tabs", exact: true });
    const marker = agents.locator("[data-background-agents]");
    await expect(marker).toHaveAttribute("data-background-agents", "1");
    await expect(marker).toHaveAttribute("data-row-state", "working");
    await expect(agents.getByRole("img", { name: "Agent status: Ready" })).toBeVisible();

    // It stays pinned there however far the timeline scrolls, and it opens from there.
    await composer.fill("long-reply");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("All ten steps pass.");
    const pin = pinned.getByRole("button", { name: /Explore/ });
    await expect(pin).toContainText("Check the test coverage");
    await expect(pin).toContainText("pnpm test --coverage");
    await expect(pin).toContainText(/1 step/);
    await page.screenshot({ path: test.info().outputPath("sub-agent-pinned.png") });
    await pin.click();
    const panel = page.getByRole("complementary", { name: "Sub-agent details" });
    const header = page.getByRole("group", { name: "Sub-agent details" });
    await expect(header.getByRole("status")).toHaveText("Working");
    await expect(pin).toHaveAttribute("aria-pressed", "true");
    // Pressing it again closes the panel, and once more brings it back.
    await pin.click();
    await expect(panel).toHaveCount(0);
    await pin.click();
    await expect(panel).toBeVisible();

    // It finishes on its own and reports back, and leaves the pin; its card shows how it ended.
    await expect(row).toHaveAttribute("data-tool-status", "completed", { timeout: 10_000 });
    await expect(row).toHaveAttribute("aria-busy", "false");
    await expect(marker).toHaveCount(0);
    await expect(pinned).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("sub-agent-pinned-done.png") });
    await expect(header.getByRole("status")).toHaveText("Done");
    await expect(panel.getByRole("log", { name: "Sub-agent progress" })).toContainText(
      "Coverage is 82%.",
    );
    await page.keyboard.press("Escape");
    // Leave live follow the way a reader does before opening an older activity row.
    await expect(panel).toHaveCount(0);
    const timeline = page.getByRole("log", { name: "Chat timeline" });
    await timeline.hover();
    await page.mouse.wheel(0, -10000);
    await expect(row).toBeInViewport();
    await row.getByRole("button", { expanded: false }).click();
    await expect(row).toContainText("Coverage is 82%.");
    expect(errors).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

for (const [prompt, state, report] of [
  ["siblings hold", "completed", "Coverage is 82%."],
  ["siblings-error hold", "failed", "No access to the repository."],
] as const) {
  test(`a sub-agent that ${state} stays in the timeline while its sibling works on`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const directory = await mkdtemp(join(tmpdir(), "concors-sibling-sub-agents-"));
    try {
      await signedIn(page);
      await page.goto("/");
      await seedProject(page, "Sibling sub-agents", directory);
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      const composer = page.getByRole("textbox", { name: "Message Codex" });
      await expect(composer).toBeEnabled();
      await composer.fill(prompt);
      await page.getByRole("button", { name: "Send message", exact: true }).click();

      // Both work: each shows once, above the composer.
      const pinned = page.getByRole("region", { name: "Sub-agents" }).getByRole("button");
      const card = page.getByLabel("Sub-agent activity");
      await expect(pinned).toHaveCount(2);
      await expect(card).toHaveCount(0);

      // The first ends: it leaves the strip for the timeline, with how it ended. The second
      // stays in the strip, and is not in the timeline as well.
      await expect(pinned).toHaveCount(1);
      await expect(pinned).toContainText("Sub-agent 2");
      await expect(card).toHaveCount(1);
      await expect(card).toHaveAttribute("aria-busy", "false");
      await expect(card).toContainText("Sub-agent 1");
      await card.getByRole("button", { expanded: false }).click();
      await expect(card.getByRole("region", { name: "Sub-agent 1" })).toContainText(state);
      await expect(card).toContainText(report);
      await expect(card.getByRole("region", { name: "Sub-agent 2" })).toHaveCount(0);
      // Let the row finish opening before the picture.
      await page.waitForTimeout(500);
      await page.screenshot({ path: test.info().outputPath(`sibling-${state}.png`) });
      // The held turn counts against the agents that may run at once: end it for the specs after.
      const stop = page.getByRole("button", { name: "Interrupt agent", exact: true });
      await stop.click();
      await expect(stop).toHaveCount(0);
      await expect(pinned).toHaveCount(0);
      // Stopping it is not an error: only the one that failed marks its row so.
      const header = card.getByRole("button", { name: /Check coverage and lint/ });
      const badge = card.locator("[data-sub-agent-badge]");
      await expect(header).toContainText(state === "failed" ? "failed" : "interrupted");
      if (state === "failed") await expect(badge).toContainClass("bg-destructive");
      else await expect(badge).not.toContainClass("bg-destructive");
      await page.screenshot({ path: test.info().outputPath(`stopped-${state}.png`) });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}

test("sub-agents Codex starts in one call and waits on in another report once when they end", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-spawn-wait-sub-agents-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Spawn and wait", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    await composer.fill("spawn-wait hold");
    await page.getByRole("button", { name: "Send message", exact: true }).click();

    // While they work, each shows once, above the composer, for both of the calls about it.
    const pinned = page.getByRole("region", { name: "Sub-agents" }).getByRole("button");
    const card = page.getByLabel("Sub-agent activity");
    await expect(pinned).toHaveCount(2);
    await expect(card).toHaveCount(0);

    // Ended, they leave the strip for one row: the call that heard their reports.
    await expect(pinned).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Interrupt agent", exact: true })).toHaveCount(0);
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("Wait for the reviewers");
    await card.getByRole("button", { expanded: false }).click();
    await expect(page.getByText("Alpha approved.")).toHaveCount(1);
    await expect(page.getByText("Beta approved.")).toHaveCount(1);
    await expect(card.getByText("running")).toHaveCount(0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: test.info().outputPath("spawn-wait-done.png") });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a sub-agent that failed keeps its row marked failed once its sibling finishes", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-failed-sub-agent-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Failed sub-agent", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    await composer.fill("siblings-end error hold");
    await page.getByRole("button", { name: "Send message", exact: true }).click();

    // Marked while the sibling works on, as its own row.
    const pinned = page.getByRole("region", { name: "Sub-agents" }).getByRole("button");
    const card = page.getByLabel("Sub-agent activity");
    const badge = card.locator("[data-sub-agent-badge]");
    const header = card.getByRole("button", { name: /Check coverage and lint/ });
    await expect(pinned).toHaveCount(1);
    await expect(header).toContainText("failed");
    await expect(badge).toContainClass("bg-destructive");

    // The call completed, having waited for both; the one that failed still marks the row.
    await expect(pinned).toHaveCount(0);
    await expect(card).toHaveAttribute("data-tool-status", "completed");
    await expect(card).toHaveCount(1);
    await expect(header).toContainText("failed");
    await expect(badge).toContainClass("bg-destructive");
    await header.click();
    await expect(card.getByRole("region", { name: "Sub-agent 1" })).toContainText("failed");
    await expect(card.getByRole("region", { name: "Sub-agent 2" })).toContainText("Lint passed.");
    await page.waitForTimeout(500);
    // Its details say the same as its row.
    const first = card.getByRole("region", { name: "Sub-agent 1" });
    if (!(await first.isVisible())) await header.click();
    await first.getByRole("button", { name: "Open agent 1 details" }).click();
    await expect(
      page.getByRole("group", { name: "Sub-agent details" }).getByRole("status"),
    ).toHaveText("Failed");
    await page.screenshot({ path: test.info().outputPath("failed-after-sibling.png") });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a sub-agent that was interrupted is not marked failed once its sibling finishes", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-stopped-sub-agent-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Stopped sub-agent", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    await composer.fill("siblings-end stopped hold");
    await page.getByRole("button", { name: "Send message", exact: true }).click();

    const pinned = page.getByRole("region", { name: "Sub-agents" }).getByRole("button");
    const card = page.getByLabel("Sub-agent activity");
    const badge = card.locator("[data-sub-agent-badge]");
    const header = card.getByRole("button", { name: /Check coverage and lint/ });
    await expect(pinned).toHaveCount(1);
    await expect(header).toContainText("interrupted");
    await expect(badge).not.toContainClass("bg-destructive");

    await expect(pinned).toHaveCount(0);
    await expect(card).toHaveAttribute("data-tool-status", "completed");
    await expect(header).toContainText("interrupted");
    await expect(header).not.toContainText("failed");
    await expect(badge).not.toContainClass("bg-destructive");

    // Its details say the same as its row.
    const first = card.getByRole("region", { name: "Sub-agent 1" });
    if (!(await first.isVisible())) await header.click();
    await first.getByRole("button", { name: "Open agent 1 details" }).click();
    await expect(
      page.getByRole("group", { name: "Sub-agent details" }).getByRole("status"),
    ).toHaveText("Interrupted");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the steps a sub-agent took under an earlier call stay listed when a later call takes over", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-early-steps-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Early steps", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    await composer.fill("spawn-wait steps hold");
    await page.getByRole("button", { name: "Send message", exact: true }).click();

    // Working: the wait speaks for it, and its details still list what it did under the spawn.
    const pinned = page.getByRole("region", { name: "Sub-agents" }).getByRole("button");
    await expect(pinned).toHaveCount(2);
    await expect(pinned.first()).toContainText("2 steps");
    await pinned.first().click();
    const panel = page.getByRole("complementary", { name: "Sub-agent details" });
    await expect(panel).toContainText("README.md");
    await expect(panel).toContainText("pnpm lint");
    await page.waitForTimeout(500);
    await page.screenshot({ path: test.info().outputPath("early-steps-working.png") });

    // Ended: the one row left for it lists both as well, each once.
    const card = page.getByLabel("Sub-agent activity");
    await expect(pinned).toHaveCount(0);
    await expect(card).toHaveCount(1);
    await card.getByRole("button", { expanded: false }).click();
    const first = card.getByRole("region", { name: "Sub-agent 1" });
    await expect(first.getByText("README.md")).toHaveCount(1);
    await expect(first.getByText("pnpm lint")).toHaveCount(1);
    await expect(
      card.getByRole("region", { name: "Sub-agent 2" }).getByText("README.md"),
    ).toHaveCount(0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: test.info().outputPath("early-steps-done.png") });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
