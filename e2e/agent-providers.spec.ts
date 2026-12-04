import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentRequestSchema } from "../packages/protocol/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { tab } from "./support/tabs.ts";

test.use({ reducedMotion: "reduce" });

for (const [provider, label] of [
  ["claude", "Claude Code"],
  ["opencode", "OpenCode"],
  ["pi", "Pi"],
] as const) {
  test(`select ${label}, stream a reply, and return to the original Codex chat`, async ({
    page,
  }) => {
    // Exercise provider discovery, streaming, reload and return to the original conversation.
    test.setTimeout(60_000);
    const directory = await mkdtemp(join(tmpdir(), "concors-provider-ui-"));
    try {
      // Start in Codex, rather than switching away from an earlier test's last-used provider
      // and leaving a conversation that this test expects to create for the first time.
      await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
        const server = socket.connectToServer();
        socket.onMessage((raw) => {
          const request = AgentRequestSchema.safeParse(JSON.parse(String(raw)));
          server.send(
            request.success && request.data.operation.kind === "start"
              ? JSON.stringify({
                  ...request.data,
                  operation: { ...request.data.operation, provider: "codex" },
                })
              : raw,
          );
        });
      });
      await signedIn(page);
      await page.goto("/");
      await seedProject(page, "Provider picker", directory);
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      const original = page.getByRole("textbox", { name: "Message Codex" });
      await expect(original).toBeEnabled();
      await expect(page.getByLabel("Agent and model", { exact: true })).toHaveText("Fixture model");
      const pane = page.getByRole("region", { name: "Agent pane", exact: true });
      const paneId = await pane.getAttribute("data-pane-id");
      if (!paneId) throw new Error("Agent pane did not mount");
      await original.fill("keep this Codex conversation");
      await page.getByRole("button", { name: "Send message", exact: true }).click();
      await expect(page.getByRole("log")).toContainText("Hello from");
      for (const name of ["Import session", "Fork session", "Rewind", "MCP servers"])
        await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
      await page.getByLabel("Agent and model", { exact: true }).click();
      await page.getByRole("button", { name: "Back to providers" }).click();
      await page
        .getByRole("option", {
          name: new RegExp(`^${label}$`),
        })
        .click();
      await expect(
        page.getByRole("option", { name: `Fixture ${provider} model`, exact: true }),
      ).toBeVisible();
      // Revisiting a discovered provider retains its model rows during revalidation.
      await page.getByRole("button", { name: "Back to providers" }).click();
      await page
        .getByRole("option", {
          name: new RegExp(`^${label}$`),
        })
        .click();
      await expect(
        page.getByRole("status").filter({ hasText: /Loading providers|Loading models/ }),
      ).toHaveCount(0);
      await page.getByRole("option", { name: `Fixture ${provider} model`, exact: true }).click();
      // The Codex conversation has content, so the switch says what becomes of it first.
      await page
        .getByRole("dialog", { name: `Start a new ${label} conversation?` })
        .getByRole("button", { name: "Start new conversation", exact: true })
        .click();
      const composer = page.getByRole("textbox", { name: `Message ${label}` });
      await expect(composer).toBeEnabled();
      await expect(tab(page, 1)).toHaveAttribute("aria-pressed", "true");
      await expect(tab(page, 2)).toHaveCount(0);
      await expect(pane).toHaveAttribute("data-pane-id", paneId);
      await expect(
        page.getByRole("button", { name: "Agent and model", exact: true }),
      ).toContainText(`Fixture ${provider} model`);
      for (const name of ["Import session", "Fork session", "Rewind", "MCP servers"])
        await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
      await expect(page.getByRole("log")).not.toContainText("keep this Codex conversation");
      await expect(
        page.getByRole("button", { name: "Thinking effort", exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Permission mode", exact: true })).toHaveCount(
        0,
      );
      await composer.fill("new provider conversation");
      await page.getByRole("button", { name: "Send message", exact: true }).click();
      await expect(page.getByRole("log")).toContainText("Hello from");
      await page.reload();
      await expect(composer).toBeEnabled();
      await expect(page.getByRole("log")).toContainText("new provider conversation");
      await page.getByLabel("Agent and model", { exact: true }).click();
      await page.getByRole("button", { name: "Back to providers" }).click();
      await page.getByRole("option", { name: "Codex", exact: true }).click();
      await page.getByRole("option", { name: "Fixture model", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Switch to Codex?" })
        .getByRole("button", { name: "Switch to Codex", exact: true })
        .click();
      await expect(pane).toHaveAttribute("data-pane-id", paneId);
      await expect(tab(page, 2)).toHaveCount(0);
      await expect(original).toBeEnabled();
      await expect(page.getByRole("log")).toContainText("keep this Codex conversation");
      await expect(page.getByRole("log")).not.toContainText("new provider conversation");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}
