import { test, expect } from "./fixtures";
import { mobileDesktopSocket } from "../../../e2e/support/mobile-direct-ports.cjs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import type { WorkspaceOperation } from "@concors/protocol";
import { demoMe } from "../src/demo/fixtures";
import { scrollTimelineUp } from "../e2e/support/swipe";
import { chooseProvider, openStepRuns } from "../../../e2e/support/agents.ts";

test("mobile connects without cloud login and shares real daemon chat, panes and terminal sessions", async ({
  page,
}) => {
  // Exercise connection, chat, navigation, terminal and independent profile sign-in.
  test.setTimeout(180_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-mobile-direct-project-"));
  const desktop = new DaemonConnection({
    endpoint: describeDaemonEndpoint(mobileDesktopSocket),
    client: { kind: "desktop", name: "direct-acceptance-desktop", version: "0.1.0" },
  });
  const cloudRequests: string[] = [];
  const profileRequests: string[] = [];
  await page.route("https://github.com/mobile-profile-fixture.png?size=96", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="blue"/></svg>',
    }),
  );
  await page.route("**/profile-api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    profileRequests.push(path);
    if (path.endsWith("/sign-in/email")) {
      expect(request.postDataJSON()).toEqual({
        email: "demo@concors.dev",
        password: "profile-fixture-password",
      });
      await route.fulfill({ json: { user: demoMe.user, token: "profile-fixture-token" } });
    } else {
      expect(request.headers()["authorization"]).toBe("Bearer profile-fixture-token");
      await route.fulfill({
        json: path.endsWith("/me")
          ? demoMe
          : path.endsWith("/github/")
            ? {
                configured: true,
                connected: true,
                login: "mobile-profile-fixture",
                updatedAt: null,
                manageUrl: null,
              }
            : { success: true },
      });
    }
  });
  await page.addInitScript(() => {
    window.addEventListener("message", (event) => {
      if (
        event.data?.concorsMobile &&
        /profile-fixture-(token|password)/.test(JSON.stringify(event.data))
      )
        (window as Window & { leakedProfileCredential?: boolean }).leakedProfileCredential = true;
    });
  });
  const workspaceSockets: string[] = [];
  const accountStatuses: string[] = [];
  page.on("websocket", (socket) => {
    if (new URL(socket.url()).pathname !== "/ws") return;
    workspaceSockets.push(socket.url());
    socket.on("framereceived", ({ payload }) => {
      if (typeof payload !== "string") return;
      const event = JSON.parse(payload);
      if (event.type === "agent.result" && event.outcome?.account)
        accountStatuses.push(event.outcome.account.status);
    });
  });
  const unsubscribe = desktop.subscribeWorkspace(() => undefined);
  const errors: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/") && !request.url().includes("/profile-api/"))
      cloudRequests.push(request.url());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const projectId = crypto.randomUUID(),
    tabId = crypto.randomUUID(),
    paneId = crypto.randomUUID();
  const agents = () => desktop.agents.filter((agent) => agent.projectId === projectId);
  const snapshot = () => {
    const current = desktop.workspace;
    if (!current) throw new Error("Desktop control client has no project snapshot");
    return current;
  };
  const execute = async (operation: WorkspaceOperation) => {
    const result = await desktop.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: snapshot().epoch,
      operation,
    });
    expect(result.outcome.status).toBe("accepted");
  };
  try {
    await desktop.connect();
    await expect.poll(() => desktop.workspace?.machineId).toBeTruthy();
    await execute({ kind: "project.add", projectId, name: "Direct acceptance", directory });
    const project = () => {
      const current = snapshot().projects.find((item) => item.id === projectId);
      if (!current) throw new Error("Acceptance project is missing");
      return current;
    };
    await execute({
      kind: "tab.create",
      projectId,
      expectedVersion: project().version,
      tabId,
      paneId,
      name: "Shared chat",
      profile: "chat",
    });
    await page.goto("/?view=workspaces");
    await expect(page.getByRole("textbox", { name: "Email", exact: true })).toHaveCount(0);
    await expect(page.getByText(/Live desktop connection/)).toBeVisible();
    await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    await expect(page.getByText("Before you connect", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Allow AI data sharing" })).toHaveCount(0);
    const ui = page.frameLocator('iframe[title="Concors project"]');
    await chooseProvider(ui);
    const input = ui.getByRole("textbox", { name: "Message Codex" });
    await expect(input).toBeEnabled();
    // Main's provider account flow must also cross the mobile relay without a real OAuth login.
    const signIn = ui.getByRole("region", { name: "Codex account connection", exact: true });
    await signIn.getByRole("button", { name: "Sign in with ChatGPT", exact: true }).click();
    // Account flows are socket-scoped: observe the phone's result, not the separate
    // desktop control connection's fixture account. Completed sign-in has no chat badge.
    await expect.poll(() => accountStatuses, { timeout: 10_000 }).toContain("connected");
    await expect(signIn).toHaveCount(0);
    await expect(ui.getByText(/Codex connected|fixture-account@example\.test/)).toHaveCount(0);
    await input.fill("hello over the real daemon transport");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(ui.getByRole("log")).toContainText("Hello from Codex");
    await expect.poll(() => agents().length).toBe(1);
    // The chat's row in the sidebar tree shows desktop's spinner while it works.
    await input.fill("hold");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    const agentId = agents()[0]?.id;
    if (!agentId) throw new Error("Missing fixture agent");
    const agentRow = ui.locator(`button[data-agent-id="${agentId}"]`);
    await expect(agentRow.locator('[data-provider="codex"]')).toBeVisible();
    await expect(agentRow.getByRole("img", { name: "Agent status: Working" })).toBeVisible();
    await expect(agentRow.locator("[data-row-working]")).toBeVisible();
    await agentRow.focus();
    await expect(ui.getByRole("tooltip")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("mobile-agent-status.png") });
    await agentRow.click();
    await ui.getByRole("button", { name: "Interrupt agent", exact: true }).click();
    await expect.poll(() => agents()[0]?.status).not.toBe("working");
    await input.fill("approve command");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(ui.getByRole("region", { name: "Allow command execution?" })).toBeVisible();
    await ui.getByRole("button", { name: "Allow once", exact: true }).click();
    await expect.poll(() => agents()[0]?.status).toBe("done");
    await input.fill("primitive-form");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(
      ui.getByRole("checkbox", { name: "Unit tests Run the focused suite" }),
    ).toBeVisible();
    // The question arrives at the bottom of the pinned chat; scroll up to its first option.
    await scrollTimelineUp(page, ui.getByRole("log", { name: "Chat timeline" }));
    await ui.getByRole("checkbox", { name: "Unit tests Run the focused suite" }).click();
    await ui.getByRole("checkbox", { name: "Type check Verify types" }).click();
    await ui.getByRole("button", { name: "Next", exact: true }).click();
    await ui
      .getByRole("textbox", { name: "Additional notes", exact: true })
      .fill("  Keep indentation.\n");
    // Right after a change of question the card ignores a pointer's click for a moment.
    await expect(ui.locator("[data-paged-questions]")).not.toHaveAttribute("data-settling");
    await ui.getByRole("button", { name: "Submit answers", exact: true }).click();
    await expect.poll(() => agents()[0]?.status).toBe("done");
    await input.fill("primitive-form");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    await ui.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect.poll(() => agents()[0]?.status).toBe("done");
    await input.fill("primitive-plan");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(
      ui.getByRole("heading", { name: "Implementation plan", exact: true }),
    ).toBeVisible();
    await ui.getByRole("button", { name: "Approve plan", exact: true }).click();
    await expect.poll(() => agents()[0]?.status).toBe("done");
    await input.fill("primitive-read");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    const activity = ui.getByRole("article", { name: "Turn activity", exact: true }).last();
    await activity
      .getByRole("button", { name: /^(?:Worked for|Ran|Read|Created|Edited|Searched|Used) / })
      .click();
    await openStepRuns(activity);
    await activity
      .getByRole("article", { name: "Tool call", exact: true })
      .filter({ hasText: "src/app.ts" })
      .getByRole("button")
      .first()
      .click();
    await expect(ui.getByText("export const previewWorks = true;", { exact: true })).toBeVisible();
    const viewport = await ui
      .locator("body")
      .evaluate((el) => ({ scroll: el.scrollWidth, width: el.clientWidth }));
    expect(viewport.scroll).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: test.info().outputPath("mobile-chat-primitives.png") });
    await ui.getByRole("button", { name: "Browse your messages" }).click();
    const messages = ui.getByRole("dialog", { name: "Your messages", exact: true });
    await expect(
      messages.getByRole("button", { name: /hello over the real daemon transport/ }),
    ).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("mobile-message-navigation.png") });
    await messages.getByRole("button", { name: /hello over the real daemon transport/ }).click();
    await expect(messages).not.toBeVisible();
    await expect(
      ui.getByRole("log").getByText("hello over the real daemon transport", { exact: true }),
    ).toBeInViewport();

    await execute({
      kind: "tab.rename",
      projectId,
      expectedVersion: project().version,
      tabId,
      name: "Renamed from desktop",
    });
    // The strip's current tab, under the header.
    const picker = ui.locator('.mobile-tab-strip [data-pane-choice][aria-pressed="true"]');
    await expect(picker).toContainText("Renamed from desktop");
    await ui
      .getByRole("group", { name: "Tabs", exact: true })
      .getByRole("button", { name: "New tab", exact: true })
      .click();
    await ui
      .getByRole("dialog", { name: "New tab", exact: true })
      .getByRole("button", { name: "Terminal", exact: true })
      .click();
    await expect(ui.getByLabel("Terminal output", { exact: true })).toBeVisible();
    await ui.getByLabel("Terminal output", { exact: true }).click();
    await page.keyboard.type("printf 'mobile-%s\\n' direct-terminal");
    await page.keyboard.press("Enter");
    await expect(ui.getByLabel("Terminal output", { exact: true })).toContainText(
      "mobile-direct-terminal",
    );
    await expect.poll(() => project().tabs.length).toBe(2);
    expect(project().tabs.map((tab) => tab.name)).toEqual(["Renamed from desktop", "Tab 2"]);
    await expect.poll(() => desktop.terminals.length).toBe(1);
    const terminalId = desktop.terminals[0]?.id;
    await ui
      .locator(`.mobile-tab-strip [data-pane-choice][data-value="${tabId}:${paneId}"]`)
      .click();
    await expect(input).toBeEnabled();
    await input.fill("Unsent draft survives reconnect");
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await ui.getByRole("button", { name: "Account: Your profile", exact: true }).click();
    const account = ui.getByRole("dialog", { name: "Account", exact: true });
    await expect(ui.getByRole("dialog", { name: "Settings", exact: true })).toHaveCount(0);
    await expect(account.getByRole("combobox", { name: "Workspace", exact: true })).toHaveCount(0);
    await expect(account.getByRole("button", { name: /Add machine|Manage machines/ })).toHaveCount(
      0,
    );
    await expect(account).not.toContainText("Sign in to your Concors account");
    expect(profileRequests).toEqual([]);
    const socketsBeforeProfile = workspaceSockets.length;
    await account.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Sign in to Concors", exact: true })).toHaveCSS(
      "font-size",
      "16px",
    );
    await page.getByRole("textbox", { name: "Email", exact: true }).fill("demo@concors.dev");
    await page.getByLabel("Password", { exact: true }).fill("profile-fixture-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      ui.getByRole("button", { name: "Account: Alex Morgan", exact: true }),
    ).toBeVisible();
    await ui.getByRole("button", { name: "Account: Alex Morgan", exact: true }).click();
    await expect(account.locator("[data-account-avatar] img")).toHaveAttribute(
      "src",
      "https://github.com/mobile-profile-fixture.png?size=96",
    );
    await expect(account).toContainText("demo@concors.dev");
    await expect(account.getByRole("combobox", { name: "Workspace", exact: true })).toHaveCount(0);
    await account.getByRole("button", { name: "Your profile", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Your profile", exact: true })).toHaveCSS(
      "font-size",
      "16px",
    );
    await page.getByRole("button", { name: "Sign out of profile", exact: true }).click();
    await page.getByRole("button", { name: "Back to project", exact: true }).click();
    expect(workspaceSockets).toHaveLength(socketsBeforeProfile);
    expect(desktop.terminals[0]?.id).toBe(terminalId);
    expect(profileRequests).toEqual([
      "/profile-api/api/auth/sign-in/email",
      "/profile-api/api/v1/me",
      "/profile-api/api/v1/github/",
      "/profile-api/api/auth/sign-out",
    ]);
    expect(
      await page.evaluate(
        () => (window as Window & { leakedProfileCredential?: boolean }).leakedProfileCredential,
      ),
    ).toBeUndefined();
    await ui.getByRole("button", { name: "Account: Your profile", exact: true }).click();
    await account.getByRole("button", { name: "Settings", exact: true }).click();
    const settings = ui.getByRole("dialog", { name: "Settings", exact: true });
    await expect(settings.getByRole("button", { name: "Reconnect", exact: true })).toHaveCount(0);
    await settings.getByRole("combobox", { name: "Settings section" }).click();
    await ui.getByRole("option", { name: "Machines", exact: true }).click();
    await expect(settings).toContainText(snapshot().machineId);
    await settings.getByRole("button", { name: "Add machine", exact: true }).click();
    const addMachine = ui.getByRole("dialog", { name: "Add machine", exact: true });
    await expect(addMachine).toContainText("Add machines in the Concors desktop app.");
    await addMachine.getByRole("button", { name: "Close", exact: true }).click();
    await expect(settings.getByRole("button", { name: "Add machine", exact: true })).toBeFocused();
    await settings.getByRole("combobox", { name: "Settings section" }).click();
    await expect(ui.getByRole("option", { name: "Billing", exact: true })).toHaveCount(0);
    await expect(ui.getByRole("option", { name: "Providers", exact: true })).toHaveCount(0);
    await ui.getByRole("option", { name: "Shortcuts", exact: true }).click();
    await expect(settings.getByRole("heading", { name: "Tabs", exact: true })).toBeVisible();
    await expect(settings.getByRole("heading", { name: "Panes", exact: true })).toHaveCount(0);
    await expect(settings).not.toContainText("An external keyboard");
    await expect(settings.getByText("New pane beside current", { exact: true })).toHaveCount(0);
    await settings.getByRole("combobox", { name: "Settings section" }).click();
    await ui.getByRole("option", { name: "Machines", exact: true }).click();
    await settings.getByRole("button", { name: "Reconnect", exact: true }).click();
    await settings.getByRole("button", { name: "Close", exact: true }).click();
    await expect(input).toBeEnabled();
    await expect(input).toHaveValue("Unsent draft survives reconnect");
    await expect(ui.getByRole("log")).toContainText("Hello from Codex");
    expect(desktop.terminals[0]?.id).toBe(terminalId);
    // Disconnect closes this viewer, not the remote terminal or cloud account.
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await ui.getByRole("button", { name: "Account: Your profile", exact: true }).click();
    await account.getByRole("button", { name: "Settings", exact: true }).click();
    await settings.getByRole("combobox", { name: "Settings section" }).click();
    await ui.getByRole("option", { name: "Machines", exact: true }).click();
    await settings.getByRole("button", { name: "Disconnect desktop", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Connect to desktop", exact: true }),
    ).toBeVisible();
    expect(desktop.terminals[0]?.status).toBe("running");
    await page.goto(
      `/session?machineId=${snapshot().machineId}&projectId=${projectId}&tabId=${tabId}&paneId=${paneId}`,
    );
    await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    // Reconnect goes straight to the workspace, without a second onboarding gate.
    await expect(input).toBeEnabled();
    await expect(ui.getByRole("log")).toContainText("Hello from Codex");
    await expect(input).toHaveValue("");
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await ui.getByRole("button", { name: "Account: Your profile", exact: true }).click();
    await account.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(settings.getByText("AI data sharing", { exact: true })).toHaveCount(0);
    await expect(settings.getByRole("button", { name: "Review AI data sharing" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Allow AI data sharing" })).toHaveCount(0);
    await settings.getByRole("combobox", { name: "Settings section" }).click();
    await ui.getByRole("option", { name: "Machines", exact: true }).click();
    await settings.getByRole("button", { name: "Disconnect desktop", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Connect to desktop", exact: true }),
    ).toBeVisible();
    await expect(page.locator('iframe[title="Concors project"]')).toHaveCount(0);
    expect(desktop.terminals[0]?.status).toBe("running");
    expect(cloudRequests).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    // The dedicated fixture daemon is stopped by Playwright; only this test's folder is removed.
    desktop.disconnect();
    unsubscribe();
    await rm(directory, { recursive: true, force: true });
  }
});
