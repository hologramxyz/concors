import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WebSocketRoute } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import { seedProject } from "./support/projects.ts";

test("the composer keeps taking typing while the machine reconnects, and sends once it is back", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-composer-reconnect-"));
  // While offline, connection attempts are held open but never reach the machine.
  let offline = false;
  const sockets: WebSocketRoute[] = [];
  const sends: string[] = [];
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    sockets.push(socket);
    if (offline) return;
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const request = JSON.parse(String(raw));
      if (request.type === "agent.request" && request.operation.kind === "send")
        sends.push(request.operation.text);
      server.send(raw);
    });
  });
  const composer = page.getByRole("textbox", { name: "Message Codex", exact: true });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Reconnect workspace", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(composer).toBeEditable();
    await composer.fill("Started before");

    offline = true;
    for (const socket of sockets.splice(0)) await socket.close();
    await expect(page.getByRole("status").filter({ hasText: "Reconnecting" })).toBeVisible();

    await expect(composer).toBeEditable();
    await composer.pressSequentially(" the drop");
    await expect(composer).toHaveValue("Started before the drop");
    // Enter does not lose the message while nothing can be sent.
    await composer.press("Enter");
    await expect(composer).toHaveValue("Started before the drop");
    expect(sends).toEqual([]);

    offline = false;
    for (const socket of sockets.splice(0)) await socket.close();
    await expect(page.getByRole("status").filter({ hasText: "Reconnecting" })).toHaveCount(0);
    await composer.press("Enter");
    await expect(composer).toHaveValue("");
    await expect.poll(() => sends).toEqual(["Started before the drop"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
