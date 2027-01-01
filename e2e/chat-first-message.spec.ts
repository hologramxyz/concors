import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in";
import { managedHost } from "./support/managed-host";
import { seedProject } from "./support/projects";
import { chooseProvider } from "./support/agents";

test("a first message sent while the empty history is still being read stays on screen", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-first-message-"));
  // The machine answers a new chat's first read with no messages. On a slow link that answer
  // can reach the page after the prompt and its reply have already streamed in.
  const held: (() => void)[] = [];
  let replied = false;
  try {
    await signedIn(page);
    await managedHost(page);
    await page.routeWebSocket("ws://127.0.0.1:7429/ws", (client) => {
      const daemon = client.connectToServer();
      const reads = new Set<string>();
      client.onMessage((raw) => {
        const message = JSON.parse(String(raw));
        const operation = message.type === "agent.request" ? message.operation : undefined;
        if (operation?.kind === "read" && operation.before === undefined && !("after" in operation))
          reads.add(message.requestId);
        daemon.send(raw);
      });
      daemon.onMessage((raw) => {
        const message = JSON.parse(String(raw));
        if (
          !replied &&
          message.type === "agent.result" &&
          reads.delete(message.requestId) &&
          message.outcome.status === "ok" &&
          message.outcome.conversation.items.length === 0
        ) {
          held.push(() => client.send(raw));
          return;
        }
        client.send(raw);
        if (
          !replied &&
          message.type === "agent.item" &&
          message.item.kind === "assistant" &&
          message.item.status === "completed"
        ) {
          replied = true;
          for (const release of held.splice(0)) release();
        }
      });
    });
    await page.goto("/");
    await seedProject(page, "First message", directory, { initialPane: "default" });
    await chooseProvider(page, "Codex");
    await expect(page.locator("[data-new-chat-starting]")).toHaveCount(0);
    await page
      .getByRole("textbox", { name: "Message Codex", exact: true })
      .fill("Review my changes");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect.poll(() => replied).toBe(true);
    const log = page.getByRole("log");
    await expect(log).toContainText("Review my changes");
    await expect(log).toContainText("Hello from");
    await expect(page.getByRole("button", { name: "Latest", exact: true })).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
