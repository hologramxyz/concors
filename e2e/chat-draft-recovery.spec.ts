import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentRequest } from "../packages/protocol/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import { seedProject } from "./support/projects.ts";

test("switching chats leaves an unconfirmed send available to edit and retry", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-draft-recovery-"));
  let delivery: "reject" | "timeout" | "accept" = "reject";
  const sends: AgentRequest[] = [];
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const request = JSON.parse(String(raw));
      if (request.type !== "agent.request" || request.operation.kind !== "send") {
        server.send(raw);
        return;
      }
      sends.push(request);
      if (delivery === "accept") server.send(raw);
      if (delivery === "reject")
        socket.send(
          JSON.stringify({
            type: "agent.result",
            requestId: request.requestId,
            outcome: { status: "error", message: "Send rejected by the machine" },
          }),
        );
      // A missing receipt times out while the connection itself stays ready.
    });
  });
  const composer = page.getByRole("textbox", { name: "Message Codex", exact: true });
  const footer = page.locator("[data-chat-footer]").filter({ has: composer });
  const attachment = footer.locator("[data-composer-attachment]");
  const openChat = (workspace: string) =>
    page
      .getByRole("list", { name: `${workspace} tabs`, exact: true })
      .locator("button[data-agent-id]")
      .click();

  try {
    await signedIn(page);
    await page.goto("/");
    for (const workspace of ["Draft workspace", "Other workspace"]) {
      const folder = await mkdtemp(join(directory, "workspace-"));
      await seedProject(page, workspace, folder);
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await expect(composer).toBeEditable();
    }

    await composer.fill("Unsent in the second chat");
    await openChat("Draft workspace");
    await composer.fill("Keep the draft");
    await footer.getByLabel("Upload files").setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Release notes"),
    });
    await expect(attachment).toHaveAttribute("data-upload", "uploaded");

    await openChat("Other workspace");
    await expect(composer).toHaveValue("Unsent in the second chat");
    await expect(attachment).toHaveCount(0);
    await openChat("Draft workspace");
    await expect(composer).toHaveValue("Keep the draft");
    await expect(attachment).toHaveAttribute("data-upload", "uploaded");

    await composer.press("Enter");
    await expect(footer.getByRole("alert")).toHaveText("Send rejected by the machine");
    await expect(composer).toBeEditable();
    await expect(composer).toHaveValue("Keep the draft");
    await expect(attachment).toHaveAttribute("data-upload", "uploaded");

    delivery = "timeout";
    // Shorten the client receipt timeout without advancing the machine heartbeat watchdog.
    await page.evaluate(() => {
      const schedule = window.setTimeout.bind(window);
      window.setTimeout = (callback, delay, ...args) => {
        if (delay !== 35_000) return schedule(callback, delay, ...args);
        window.setTimeout = schedule;
        return schedule(callback, 100, ...args);
      };
    });
    await composer.press("Enter");
    await expect.poll(() => sends.length).toBe(2);
    await expect(footer.getByText("Your message may not have arrived.")).toBeVisible();
    await openChat("Other workspace");
    delivery = "accept";
    await openChat("Draft workspace");

    await footer.getByRole("button", { name: "Edit message", exact: true }).click();
    expect(sends).toHaveLength(2);
    await expect(composer).toBeEditable();
    await expect(composer).toHaveValue("Keep the draft");
    await expect(attachment).toHaveAttribute("data-upload", "uploaded");
    await composer.fill("Edited after the failure");
    await composer.press("Enter");
    await expect(page.getByRole("log", { name: "Chat timeline" })).toContainText(
      "Edited after the failure",
    );
    expect(sends).toHaveLength(3);
    expect(sends[2]?.requestId).not.toBe(sends[1]?.requestId);
    expect(sends[2]?.operation).toMatchObject({
      kind: "send",
      text: "Edited after the failure",
      uploads: [{ name: "notes.txt" }],
    });
    await expect(composer).toHaveValue("");
    await expect(attachment).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
