import { managedHost } from "./support/managed-host.ts";
import { projectMenu, seedProject } from "./support/projects.ts";
import type { WebSocketRoute } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import { tab } from "./support/tabs.ts";

test("two devices share workspace edits, reconnect, and switch isolated machines", async ({
  browser,
  page: first,
}) => {
  // This two-client flow includes a reload, a real reconnect delay, machine
  // switching and teardown. Keep individual assertions on their normal deadline.
  test.setTimeout(60_000);
  const otherDevice = await browser.newContext();
  let disconnected = false;
  const sockets: WebSocketRoute[] = [];
  await otherDevice.routeWebSocket("**/ws", (socket) => {
    if (disconnected) {
      socket.close();
      return;
    }
    socket.connectToServer();
    sockets.push(socket);
  });
  const second = await otherDevice.newPage();
  const errors: string[] = [];
  first.on("pageerror", (error) => errors.push(error.message));
  second.on("pageerror", (error) => errors.push(error.message));
  try {
    await Promise.all([signedIn(first), signedIn(second)]);
    const managed = await managedHost(first);
    await Promise.all([
      first.goto("/"),
      second.goto(test.info().project.use.baseURL ?? "http://localhost:1420"),
    ]);
    await seedProject(first, "Concors acceptance", "/tmp");
    await expect(
      second.getByRole("heading", { name: "Concors acceptance", exact: true }),
    ).toBeVisible();
    const sidebar = first.getByRole("navigation", { name: "Primary" });
    const projectsSection = sidebar.getByRole("button", { name: "Projects", exact: true });
    await projectsSection.click();
    await expect(projectsSection).toHaveAttribute("aria-expanded", "false");
    await expect(
      sidebar.getByRole("button", { name: "Concors acceptance", exact: true }),
    ).toBeHidden();
    await projectsSection.click();
    await expect(
      sidebar.getByRole("button", { name: "Concors acceptance", exact: true }),
    ).toBeVisible();
    await expect(first.getByRole("button", { name: "Sessions", exact: true })).toHaveCount(0);
    await expect(second.getByRole("region", { name: "Terminal pane", exact: true })).toHaveCount(1);
    await first.getByRole("button", { name: "Pane actions", exact: true }).click();
    await first.getByRole("menuitem", { name: "Split horizontally", exact: true }).click();
    await expect(second.getByRole("region", { name: "Terminal pane", exact: true })).toHaveCount(2);
    await expect(first.locator(".concors-terminal .xterm")).toHaveCount(2);
    await expect(second.locator(".concors-terminal .xterm")).toHaveCount(2);
    await expect(first.getByRole("button", { name: "Start terminal", exact: true })).toHaveCount(0);
    await second.getByRole("button", { name: "Pane actions", exact: true }).last().click();
    await second.getByRole("menuitemradio", { name: "New chat", exact: true }).click();
    await chooseProvider(second);
    await expect(first.getByRole("region", { name: "Agent pane", exact: true })).toHaveCount(1);
    await expect(first.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    await expect(second.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    // The empty chat is the start screen: the prompt box and the terminal chips.
    await expect(
      first.getByRole("group", { name: "Start with" }).getByRole("button", { name: "Terminal" }),
    ).toBeEnabled();
    await first.getByRole("separator", { name: "Resize split" }).focus();
    await first.keyboard.press("ArrowRight");
    await expect(second.getByRole("separator", { name: "Resize split" })).toHaveAttribute(
      "aria-valuenow",
      "55",
    );
    await tab(first, 0).click({ button: "right" });
    await first.getByRole("menuitem", { name: "Rename tab", exact: true }).click();
    await first.getByLabel("Tab name", { exact: true }).fill("Build and review");
    await first.keyboard.press("Enter");
    await expect(
      second
        .getByLabel("Project tabs", { exact: true })
        .getByRole("button", { name: "Build and review", exact: true }),
    ).toBeVisible();
    await second.reload();
    await expect(second.getByRole("region", { name: "Agent pane", exact: true })).toHaveCount(1);
    await expect(second.getByRole("separator", { name: "Resize split" })).toHaveAttribute(
      "aria-valuenow",
      "55",
    );

    disconnected = true;
    for (const socket of sockets.splice(0)) socket.close();
    await expect(second.getByRole("button", { name: "New tab", exact: true })).toBeDisabled();
    await first.getByRole("button", { name: "New tab options", exact: true }).click();
    await first.getByRole("menuitem", { name: "Terminal", exact: true }).click();
    disconnected = false;
    await expect(tab(second, 1)).toHaveAttribute("aria-pressed", "true");
    const tabs = first.getByLabel("Project tabs");
    await tab(first, 1).dragTo(tabs.getByRole("button", { name: "Build and review", exact: true }));
    await expect
      .poll(() =>
        second
          .getByLabel("Project tabs")
          .locator("[data-tab-id] > button:first-child span.truncate")
          .allTextContents(),
      )
      // The new tab nobody named shows its terminal's title.
      .toEqual(["Terminal", "Build and review"]);
    await second
      .getByLabel("Project tabs", { exact: true })
      .getByRole("button", { name: "Build and review", exact: true })
      .click();
    await expect(
      first
        .getByLabel("Project tabs", { exact: true })
        .getByRole("button", { name: "Build and review", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await second.getByRole("button", { name: "Close pane", exact: true }).last().click();
    await expect(first.getByRole("region", { name: "Agent pane", exact: true })).toHaveCount(0);
    await expect(first.getByRole("region", { name: "Terminal pane", exact: true })).toHaveCount(1);
    await expect(first.getByRole("separator", { name: "Resize split" })).toHaveCount(0);

    const closeTab = first.getByRole("menuitem", { name: "Close tab", exact: true });
    // The terminal left alone in the tab takes focus when the other device's close arrives,
    // which can be after the tab was focused. The key then goes to the terminal: ask again.
    await expect(async () => {
      await tab(first, 0).focus();
      // Chromium opens no context menu from the keyboard on a Mac.
      if (process.platform === "darwin") await tab(first, 0).click({ button: "right" });
      else await first.keyboard.press("Shift+F10");
      await expect(closeTab).toBeVisible({ timeout: 1000 });
    }).toPass();
    await closeTab.click();
    await expect(second.getByLabel("Project tabs").locator("[data-tab-id]")).toHaveCount(1);

    await projectMenu(first);
    await expect(
      first.getByRole("menuitem", { name: "Second machine", exact: true }),
    ).toBeEnabled();
    await first.keyboard.press("Escape");
    await expect(
      second.getByRole("heading", { name: "Concors acceptance", exact: true }),
    ).toBeVisible();
    expect(managed.tokenCount()).toBe(1);
    await seedProject(first, "Managed acceptance", "/tmp", {
      url: "ws://127.0.0.1:7430/ws",
    });
    await first.getByRole("button", { name: "New tab options", exact: true }).click();
    await first.getByRole("menuitem", { name: "Terminal", exact: true }).click();
    // The seeded project already has a visible terminal. Type into the newly selected shell.
    await expect(tab(first, 1)).toHaveAttribute("aria-pressed", "true");
    const remoteTerminal = first.getByLabel("Terminal output").filter({ visible: true });
    await expect(remoteTerminal).toHaveAttribute("aria-busy", "false");
    await expect(remoteTerminal.locator(".xterm-rows")).toContainText("$");
    await remoteTerminal.click();
    await expect(remoteTerminal.locator(".xterm-helper-textarea")).toBeFocused();
    await first.keyboard.type("printf 'managed-%s\\n' terminal");
    await first.keyboard.press("Enter");
    await expect(remoteTerminal).toContainText("managed-terminal");
    await first.keyboard.type("exit");
    await first.keyboard.press("Enter");
    await expect(
      first.getByRole("button", { name: "Start new session", exact: true }),
    ).toBeVisible();
    await first.getByRole("button", { name: "Concors acceptance", exact: true }).click();
    await expect(
      first.getByRole("heading", { name: "Concors acceptance", exact: true }),
    ).toBeVisible();
    await expect(
      first
        .getByLabel("Project tabs", { exact: true })
        .getByRole("button", { name: "Build and review", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await first.getByRole("button", { name: "Actions for Concors acceptance" }).click();
    await first.getByRole("menuitem", { name: "Close project" }).click();
    await expect(first.getByRole("dialog")).toContainText(
      "Its chats are kept. Reopen it from the + menu.",
    );
    await expect(first.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await first.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(
      first.getByRole("heading", { name: "Concors acceptance", exact: true }),
    ).toBeVisible();
    await first.getByRole("button", { name: "Actions for Concors acceptance" }).click();
    await first.getByRole("menuitem", { name: "Close project" }).click();
    await first
      .getByRole("dialog")
      .getByRole("button", { name: "Close project", exact: true })
      .click();
    await expect(
      second.getByRole("heading", { name: "What would you like to work on?" }),
    ).toBeVisible();
    // A closed workspace comes back from the "+" menu with its tabs.
    await projectMenu(first, "This computer");
    await first.getByRole("menuitem", { name: "Concors acceptance" }).click();
    await expect(
      second
        .getByLabel("Project tabs", { exact: true })
        .getByRole("button", { name: "Build and review", exact: true }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await otherDevice.close();
  }
});
