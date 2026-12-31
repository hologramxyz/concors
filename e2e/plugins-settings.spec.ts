import { test, expect, signedIn } from "./signed-in.ts";
import { MACHINE_PLUGINS_LIST_CAPABILITY } from "../packages/protocol/src/index.ts";

test("Settings lists the plugins Claude Code and Codex installed, and turns them on and off", async ({
  page,
}) => {
  await signedIn(page);
  const requests: string[] = [];
  let openingPlugins = false;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (openingPlugins && message.type === "provider.request")
        requests.push(message.operation.kind);
      server.send(raw);
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  const nav = page.getByRole("navigation", { name: "Settings" });
  const open = () => nav.getByRole("button", { name: "Plugins", exact: true }).click();
  openingPlugins = true;
  await open();
  const claude = page.getByRole("region", { name: "Claude Code plugins" });
  const codex = page.getByRole("region", { name: "Codex plugins" });
  await expect(claude).toContainText("acme");
  await expect(claude).toContainText("v1.2.0");
  await expect(claude).not.toContainText("·");
  await expect(codex).toContainText("Ship previews from a chat");
  expect(requests).toEqual(["plugins-list"]);
  openingPlugins = false;
  // An organization's plugin is shown but changed where it is set.
  await expect(claude.getByRole("switch", { name: "house-style" })).toBeDisabled();
  await expect(claude.getByText(/managed by a project or your organization/)).toHaveCount(1);

  // The fixture CLIs keep their plugins across tests, so each switch is flipped and put back.
  for (const toggle of [
    claude.getByRole("switch", { name: "release-notes" }),
    codex.getByRole("switch", { name: "Deploy" }),
  ]) {
    const before = await toggle.isChecked();
    await toggle.click();
    await expect(toggle).toBeChecked({ checked: !before });
    // It is the CLI's own setting: it reads back the same after leaving the page.
    await nav.getByRole("button", { name: "Connected tools (MCP)", exact: true }).click();
    await open();
    await expect(toggle).toBeChecked({ checked: !before });
    await toggle.click();
    await expect(toggle).toBeChecked({ checked: before });
  }
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("Settings still loads plugins from a daemon without the combined list capability", async ({
  page,
}) => {
  await signedIn(page);
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (message.type === "daemon.ready")
        message.capabilities = message.capabilities.filter(
          (name: string) => name !== MACHINE_PLUGINS_LIST_CAPABILITY,
        );
      socket.send(JSON.stringify(message));
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Settings" })
    .getByRole("button", { name: "Plugins", exact: true })
    .click();
  await expect(page.getByRole("switch", { name: "release-notes" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Deploy" })).toBeVisible();
});
