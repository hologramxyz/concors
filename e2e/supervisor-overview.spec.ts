import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";

test("Overview loads activity before showing its empty state", async ({ page }) => {
  const release = Promise.withResolvers<undefined>();
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const request = JSON.parse(String(raw));
      if (request.type === "supervisor.request" && request.operation.kind === "status") {
        void release.promise.then(() => server.send(raw));
      } else {
        server.send(raw);
      }
    });
  });
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await page.getByRole("button", { name: /^Overview/ }).click();
  const overview = page.getByRole("complementary", { name: "Overview" });
  const loading = overview.getByRole("status").filter({ hasText: "Loading Overview…" });
  await expect(loading.locator("svg")).toBeVisible();
  await expect(overview.getByText("Sessions appear here", { exact: false })).toBeHidden();
  release.resolve(undefined);
  await expect(loading).toBeHidden();
});

test("the Overview dock can be resized, reset and restored", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const toggle = page.getByRole("button", { name: /^Overview/ });
  await toggle.click();
  const overview = page.getByRole("complementary", { name: "Overview" });
  const handle = overview.getByRole("separator", { name: "Resize Overview" });
  await expect(overview).toHaveCSS("transition-property", "width");
  await expect(overview).toHaveCSS("width", "340px");
  const grip = await handle.boundingBox();
  if (!grip) throw new Error("Missing Overview resize handle");
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 100);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 - 80, grip.y + 100, { steps: 8 });
  await page.mouse.up();
  await expect(overview).toHaveCSS("width", "420px");
  await handle.press("ArrowLeft");
  await expect(handle).toHaveAttribute("aria-valuenow", "436");
  await handle.press("Home");
  await expect(overview).toHaveCSS("width", "240px");
  await handle.press("End");
  await expect(overview).toHaveCSS("width", "560px");
  await handle.dblclick();
  await expect(overview).toHaveCSS("width", "340px");
  await handle.press("ArrowLeft");
  await expect(overview).toHaveCSS("width", "356px");
  await overview.getByRole("button", { name: "Close overview" }).click();
  await expect(toggle).toBeFocused();
  await expect(overview).toBeHidden();
  await page.reload();
  await toggle.click();
  await expect(overview).toHaveCSS("width", "356px");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(overview).not.toHaveCSS("transition-property", "width");
});

test("Overview shows each session's status, what it needs, and the gist of its output", async ({
  page,
}) => {
  test.setTimeout(90_000);
  // The agents get their work directly: the Supervisor conversation is shared by later specs.
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
    delegate: false,
    work: true,
  });
  try {
    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    const dismissAccount = page.getByRole("button", { name: "Dismiss account connection" });
    if (await dismissAccount.isVisible()) await dismissAccount.click();
    const dismissAnnouncement = page.getByRole("button", { name: "Dismiss iOS app announcement" });
    if (await dismissAnnouncement.isVisible()) await dismissAnnouncement.click();

    await page.getByRole("button", { name: "Overview, 1 need you" }).click();
    const overview = page.getByRole("complementary", { name: "Overview" });
    const needsYou = overview.getByRole("region", { name: "Needs you" });
    await expect(needsYou).toContainText("Game QA");
    await expect(needsYou).toContainText(
      "The agent is waiting for your approval before continuing.",
    );
    await expect(needsYou).toContainText("Task: Please approve the test command.");
    const review = needsYou.getByRole("button", { name: /Game QA/ });
    const approvalRow = review.locator("..");
    await expect(approvalRow).not.toHaveClass(/supervisor-tone-/);
    await expect(approvalRow).toHaveCSS("animation-name", "supervisor-row-enter");
    const working = overview.getByRole("region", { name: "In progress" });
    await expect(working).toContainText("HUD polish");
    // A working session shows its latest update as it streams, refreshed while it works.
    await expect(working).toContainText("Hello from");
    // Done starts folded to its header, which shows the rows' dot for a finish nobody opened.
    const done = overview.getByRole("region", { name: "Done" });
    const doneToggle = done.getByRole("button", { name: "Done", exact: true });
    const headerDot = done.locator("[data-header-unseen]");
    await expect(doneToggle).toHaveAttribute("aria-expanded", "false");
    await expect(done.getByRole("button", { name: /Release editor/ })).toBeHidden();
    await expect(headerDot).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath("desktop-overview-done-folded.png"),
      animations: "disabled",
    });
    // Its header opens it, and the open group's rows carry the dot instead.
    await doneToggle.click();
    await expect(doneToggle).toHaveAttribute("aria-expanded", "true");
    await expect(headerDot).toHaveCount(0);
    await expect(done.getByRole("button", { name: /Release editor/ })).toBeVisible();
    // A finished session says what it produced, so it need not be opened to find out.
    await expect(done).toContainText("Release editor");
    await expect(done).toContainText("Hello from Codex");
    await page.screenshot({
      path: test.info().outputPath("desktop-overview.png"),
      animations: "disabled",
    });

    // Ask Supervisor drafts the question; it is not sent, as later specs share this conversation.
    const composer = page.getByRole("textbox", { name: "Message Codex", exact: true });
    await review.click();
    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(card).toContainText("pnpm test");
    await card.getByRole("button", { name: "Ask Supervisor" }).click();
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue("Should I approve @Game QA’s request “pnpm test”?");
    await composer.fill("");

    // The approval is answered in its review card; its result then reads in Done.
    await review.click();
    await card.getByRole("button", { name: "Allow once", exact: true }).click();
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId("supervisor-page")).toBeVisible();
    await expect(overview.getByRole("region", { name: "Needs you" })).toHaveCount(0);
    await expect(done).toContainText("The fixture test suite finished.");
    await page.screenshot({
      path: test.info().outputPath("desktop-overview-resolved.png"),
      animations: "disabled",
    });

    // A row opens its session.
    await done.getByRole("button", { name: /Game QA/ }).click();
    await expect(page.getByTestId("supervisor-page")).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

test("Needs you groups blockers and navigates between full review cards", async ({ page }) => {
  test.setTimeout(90_000);
  const url = "ws://127.0.0.1:7429/ws";
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "Needs you review", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    for (const [sessionId, text] of [
      [cleanup.notes, "Please approve the long command"],
      [cleanup.tests, "I have a question"],
    ] as const) {
      const sent = await control.requestAgent(
        { kind: "send", sessionId, text },
        crypto.randomUUID(),
      );
      expect(sent.outcome.status).toBe("ok");
      await expect
        .poll(() => control.agents.find((a) => a.id === sessionId)?.status)
        .toBe("needs_input");
    }

    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    await page.getByRole("button", { name: "Overview, 2 need you" }).click();
    const needsYou = page
      .getByRole("complementary", { name: "Overview" })
      .getByRole("region", { name: "Needs you" });
    const approval = needsYou.getByRole("group", { name: "Approvals" });
    const question = needsYou.getByRole("group", { name: "Questions" });
    const review = approval.getByRole("button", { name: /Release editor/ });
    await expect(approval).toContainText("Task: Please approve the long command.");
    await expect(approval).not.toContainText("echo TIMEOUT");
    await expect(question).toContainText("Which color?");
    await expect(needsYou.getByRole("button", { name: "Allow once" })).toHaveCount(0);
    await review.click();

    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(card.getByRole("status")).toHaveText("Needs you · 1 of 2");
    await expect(card).toContainText("echo TIMEOUT");
    await expect(card).toContainText("Runs in ");
    await expect(card.getByRole("button", { name: "Decline" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Previous item" })).toBeDisabled();
    await card.getByRole("button", { name: "Next item" }).click();
    await expect(card.getByRole("status")).toHaveText("Needs you · 2 of 2");
    await expect(card).toContainText("Which color?");
    await expect(card.getByRole("button", { name: "Allow once" })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Next item" })).toBeDisabled();
    await card.getByRole("button", { name: "Previous item" }).click();
    await expect(card).toContainText("echo TIMEOUT");
    await card.getByRole("button", { name: "Close review" }).click();
    await expect(card).toHaveCount(0);
    await expect(review).toBeFocused();

    await question.getByRole("button", { name: /Game QA/ }).click();
    await card.getByRole("button", { name: "Open chat" }).click();
    await expect(page.getByTestId("supervisor-page")).toHaveCount(0);
    await expect(page.getByText("Which color?", { exact: true })).toBeVisible();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});
