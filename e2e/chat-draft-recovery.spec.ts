import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentRequest } from "../packages/protocol/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { mockDictation } from "./support/dictation.ts";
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
    for (const workspace of ["Draft project", "Other project"]) {
      const folder = await mkdtemp(join(directory, "workspace-"));
      await seedProject(page, workspace, folder);
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await expect(composer).toBeEditable();
    }

    await composer.fill("Unsent in the second chat");
    await openChat("Draft project");
    await composer.fill("Keep the draft");
    await footer.getByLabel("Upload files").setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Release notes"),
    });
    await expect(attachment).toHaveAttribute("data-upload", "uploaded");

    await openChat("Other project");
    await expect(composer).toHaveValue("Unsent in the second chat");
    await expect(attachment).toHaveCount(0);
    await openChat("Draft project");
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
    await openChat("Other project");
    delivery = "accept";
    await openChat("Draft project");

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

test("typing and dictation release the field before delivery and keep a newer draft intact", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-slow-send-"));
  const sends: { deliver: () => void; reject: () => void }[] = [];
  let releaseReceipt: (() => void) | undefined;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    let heldId: string | undefined;
    socket.onMessage((raw) => {
      const request = JSON.parse(String(raw));
      if (request.type !== "agent.request" || request.operation.kind !== "send") {
        server.send(raw);
        return;
      }
      heldId = request.requestId;
      sends.push({
        deliver: () => server.send(raw),
        reject: () =>
          socket.send(
            JSON.stringify({
              type: "agent.result",
              requestId: request.requestId,
              outcome: { status: "error", message: "Rejected prompt" },
            }),
          ),
      });
    });
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (event.type === "agent.result" && event.requestId === heldId) {
        releaseReceipt = () => socket.send(raw);
      } else socket.send(raw);
    });
  });
  try {
    await signedIn(page);
    await mockDictation(page);
    await page.goto("/");
    await seedProject(page, "Slow send", directory);
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    const log = page.getByRole("log", { name: "Chat timeline" });
    const pending = log.locator("[data-pending-prompt]");
    // A new chat takes a prompt while its agent starts, but queues it, and only a send is held.
    await expect(page.locator("[data-new-chat-starting]")).toHaveCount(0);
    await composer.fill("First prompt");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(pending).toHaveText("First prompt");
    await expect(composer).toHaveValue("");
    await expect(composer).toBeFocused();
    await page.keyboard.type("Next draft");
    await composer.press("Enter");
    await expect(composer).toHaveValue("Next draft");
    await expect.poll(() => sends.length).toBe(1);

    // Hold the receipt even after the authoritative timeline message has arrived.
    assert(sends[0]);
    sends[0].deliver();
    await expect.poll(() => !!releaseReceipt).toBe(true);
    await expect(pending).toHaveCount(0);
    await expect(log.getByText("First prompt", { exact: true })).toHaveCount(1);
    await expect(log).toContainText("Hello from");
    assert(releaseReceipt);
    releaseReceipt();
    await expect(page.getByRole("button", { name: "Start dictation", exact: true })).toBeEnabled();
    await expect(composer).toHaveValue("Next draft");

    await page.getByRole("button", { name: "Start dictation", exact: true }).click();
    await page.evaluate(() => window.testDictation.result("dictated ending", true));
    await page.getByRole("button", { name: "Send dictated message", exact: true }).click();
    await page.evaluate(() => window.testDictation.end());
    await expect(pending).toContainText("dictated ending");
    const spoken = await pending.innerText();
    await expect(composer).toHaveValue("");
    await expect(composer).toBeFocused();
    await page.keyboard.type("Keep typing");
    await expect.poll(() => sends.length).toBe(2);
    assert(sends[1]);
    sends[1].reject();
    await expect(page.getByRole("alert")).toContainText("Rejected prompt");
    await expect(pending).toHaveCount(0);
    await expect(composer).toHaveValue("Keep typing");
    const swap = page.getByRole("button", { name: "Swap drafts" });
    await swap.click();
    await expect(composer).toHaveValue(spoken);
    await swap.click();
    await expect(composer).toHaveValue("Keep typing");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
