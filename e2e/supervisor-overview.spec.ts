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
    await expect(needsYou).toContainText("Approve: pnpm test");
    const approvalRow = needsYou.getByRole("button", { name: "Open Game QA" }).locator("..");
    await expect(approvalRow).toHaveClass(/supervisor-tone-attention/);
    await expect(approvalRow).toHaveCSS("animation-name", "supervisor-row-enter");
    const working = overview.getByRole("region", { name: "In progress" });
    await expect(working).toContainText("HUD polish");
    await expect(working).toHaveClass(/supervisor-tone-working/);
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
    await expect(done).toHaveClass(/supervisor-tone-done/);
    // A finished session says what it produced, so it need not be opened to find out.
    await expect(done).toContainText("Release editor");
    await expect(done).toContainText("Hello from Codex");
    await page.screenshot({
      path: test.info().outputPath("desktop-overview.png"),
      animations: "disabled",
    });

    // Ask Supervisor drafts the question; it is not sent, as later specs share this conversation.
    const composer = page.getByRole("textbox", { name: "Message Codex", exact: true });
    await needsYou.getByRole("button", { name: "Ask Supervisor" }).click();
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue("Should I approve @Game QA’s request “pnpm test”?");
    await composer.fill("");

    // The approval is answered on its row, as in its chat; its result then reads in Done.
    await needsYou.getByRole("button", { name: "Allow once", exact: true }).click();
    await expect(page.getByTestId("supervisor-page")).toBeVisible();
    await expect(overview.getByRole("region", { name: "Needs you" })).toHaveCount(0);
    await expect(done).toContainText("The fixture test suite finished.");
    await page.screenshot({
      path: test.info().outputPath("desktop-overview-resolved.png"),
      animations: "disabled",
    });

    const connection = new DaemonConnection({
      endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
      client: { kind: "test", name: "Overview failure", version: "0.0.0" },
    });
    const off = connection.subscribeWorkspace(() => undefined);
    try {
      await connection.connect();
      await expect.poll(() => connection.workspace).not.toBeNull();
      const result = await connection.requestAgent(
        { kind: "send", sessionId: cleanup.notes, text: "fail" },
        crypto.randomUUID(),
      );
      expect(result.outcome.status).toBe("ok");
    } finally {
      off();
      connection.disconnect();
    }
    const failedRow = overview.getByRole("button", { name: "Open Release editor" }).locator("..");
    await expect(failedRow).toHaveClass(/supervisor-tone-failed/);

    // A row opens its session.
    await done.getByRole("button", { name: /Game QA/ }).click();
    await expect(page.getByTestId("supervisor-page")).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

test("Overview's approval rows start at the same place, and a long command unfolds from its chevron", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
    delegate: false,
    work: true,
  });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "approval rows", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    // Release editor asks to run a command too long for one line; Game QA's "pnpm test" fits.
    const sent = await control.requestAgent(
      { kind: "send", sessionId: cleanup.notes, text: "Please approve the long command" },
      crypto.randomUUID(),
    );
    expect(sent.outcome.status).toBe("ok");
    await expect
      .poll(() => control.agents.find((a) => a.id === cleanup.notes)?.status)
      .toBe("needs_input");
    await signedIn(page, "Simone", undefined, { supervisorLanding: true });
    await page.goto("/");
    await page.getByRole("button", { name: "Overview, 2 need you" }).click();
    const needsYou = page
      .getByRole("complementary", { name: "Overview" })
      .getByRole("region", { name: "Needs you" });
    const short = needsYou.getByRole("listitem").filter({ hasText: "Game QA" });
    const long = needsYou.getByRole("listitem").filter({ hasText: "Release editor" });
    await expect(short).toContainText("Approve: pnpm test");
    // Both dots stand at the same place, whether or not the row can unfold.
    const dotLeft = async (row: typeof short) =>
      (await row.getByText("Approve:").evaluate((el) => {
        const dot = el.previousElementSibling;
        return dot ? dot.getBoundingClientRect().left : NaN;
      })) as number;
    expect(await dotLeft(long)).toBe(await dotLeft(short));
    // The short one fits and has nothing to unfold; the long one is one line, cut, and unfolds.
    await expect(short.getByRole("button", { expanded: false })).toHaveCount(0);
    const toggle = long.getByRole("button", { expanded: false });
    await expect(toggle).toBeVisible();
    const code = long.locator("code");
    const box = await code.evaluate((el) => {
      const line = el.parentElement as HTMLElement;
      return {
        lines: line.getBoundingClientRect().height / parseFloat(getComputedStyle(line).lineHeight),
        cut: line.scrollWidth > line.clientWidth,
      };
    });
    expect(box.lines).toBe(1);
    expect(box.cut).toBe(true);
    const before = await dotLeft(long);
    await toggle.click();
    await expect(long.getByRole("button", { expanded: true })).toBeVisible();
    await expect(code).toContainText("echo TIMEOUT");
    expect(
      (await code.evaluate((el) => el.parentElement?.getBoundingClientRect().height)) ?? 0,
    ).toBeGreaterThan(20);
    expect(await dotLeft(long)).toBe(before);
    await page.screenshot({
      path: test.info().outputPath("desktop-approval-unfolded.png"),
      animations: "disabled",
    });
    await long.getByRole("button", { expanded: true }).click();
    await expect(toggle).toBeVisible();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});
