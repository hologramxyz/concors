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

test("the composer keeps taking typing while a workspace change saves, and sends once it lands", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-composer-saving-"));
  // A cloud machine that takes four seconds to answer.
  let delay = 0;
  const sends: string[] = [];
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      const parsed = JSON.parse(String(message));
      if (parsed.type === "agent.request" && parsed.operation?.kind === "send")
        sends.push(String(parsed.operation.text ?? ""));
      server.send(message);
    });
    server.onMessage((message) =>
      delay ? setTimeout(() => socket.send(message), delay) : socket.send(message),
    );
  });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Saving", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    await page.getByRole("button", { name: "Pane actions", exact: true }).first().click();
    await page.getByRole("menuitem", { name: "Split horizontally", exact: true }).click();
    const handle = page.getByRole("separator", { name: "Resize split" });
    await expect(handle).toHaveAttribute("aria-valuenow", "50");
    await expect(handle).not.toHaveAttribute("aria-disabled", "true");
    // Both chat panes must be ready before the test starts delaying the resize reply.
    await expect(composer).toHaveCount(2);
    await expect(composer.last()).toBeEnabled();
    await composer.first().click();
    await page.keyboard.type("Hello ");

    delay = 4000;
    const box = await handle.boundingBox();
    if (!box) throw new Error("No split handle");
    await page.mouse.move(box.x + box.width / 2, box.y + 300);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 200, box.y + 300, { steps: 8 });
    await page.mouse.up();
    // The resize is saving: the handle waits for it, the composer does not.
    await expect(handle).toHaveAttribute("aria-disabled", "true");
    // Checked at once, not waited for: a click waits for a disabled box to come back.
    expect(await composer.first().isEnabled()).toBe(true);
    expect(await composer.last().isEnabled()).toBe(true);
    await composer.first().click();
    await page.keyboard.type("from a slow machine");
    await expect(composer.first()).toHaveValue("Hello from a slow machine");
    // Sending waits for the change to land and keeps the draft.
    await page.keyboard.press("Enter");
    await expect(composer.first()).toHaveValue("Hello from a slow machine");
    const caret = await composer
      .first()
      .evaluate((element: HTMLTextAreaElement) => [
        element.selectionStart,
        document.activeElement === element,
      ]);

    await expect(handle).not.toHaveAttribute("aria-disabled", "true", { timeout: 10_000 });
    expect(
      await composer
        .first()
        .evaluate((element: HTMLTextAreaElement) => [
          element.selectionStart,
          document.activeElement === element,
        ]),
    ).toEqual(caret);
    expect(sends).toEqual([]);
    delay = 0;
    await page.keyboard.press("Enter");
    await expect(page.getByRole("log").first()).toContainText("Hello from a slow machine");
    await expect.poll(() => sends.length).toBe(1);
    // And only once: a second send would follow within moments.
    await page.waitForTimeout(1000);
    expect(sends).toEqual(["Hello from a slow machine"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
