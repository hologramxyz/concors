import { test, expect } from "./fixtures";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import type { WorkspaceOperation } from "@concors/protocol";
import { mockChatHistory } from "../../../e2e/support/chat-history.ts";
import { chooseProvider } from "../../../e2e/support/agents.ts";
import { mobileDesktopSocket } from "../../../e2e/support/mobile-direct-ports.cjs";

for (const native of [false, true]) {
  test(`mobile ${native ? "native bridge" : "web"} automatically loads earlier and newer history`, async ({
    page,
  }) => {
    const directory = await mkdtemp(join(tmpdir(), "concors-mobile-history-"));
    const desktop = new DaemonConnection({
      endpoint: describeDaemonEndpoint(mobileDesktopSocket),
      client: { kind: "desktop", name: "mobile-history-test", version: "0.1.0" },
    });
    const unsubscribe = desktop.subscribeWorkspace(() => undefined);
    const history = await mockChatHistory(page, "**/ws");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await desktop.connect();
      await expect.poll(() => desktop.workspace).toBeTruthy();
      const projectId = crypto.randomUUID(),
        tabId = crypto.randomUUID(),
        paneId = crypto.randomUUID();
      const execute = async (operation: WorkspaceOperation) => {
        const workspace = desktop.workspace;
        if (!workspace) throw new Error("Missing project");
        expect(
          (
            await desktop.executeWorkspace({
              type: "workspace.command",
              commandId: crypto.randomUUID(),
              epoch: workspace.epoch,
              operation,
            })
          ).outcome.status,
        ).toBe("accepted");
      };
      await execute({ kind: "project.add", projectId, name: "Mobile history", directory });
      await execute({
        kind: "tab.create",
        projectId,
        expectedVersion: 0,
        tabId,
        paneId,
        name: "History",
        profile: "chat",
      });
      if (native)
        await page.addInitScript(() => {
          window.addEventListener("message", (event) => {
            const message = event.data?.concorsMobile;
            if (window.parent !== window && message?.type === "state") {
              message.state.native = true;
              message.state.nativeChrome = true;
            }
          });
        });
      await page.goto("/?view=workspaces");
      await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
      const ui = page.frameLocator('iframe[title="Concors project"]');
      await expect(ui.getByRole("textbox", { name: "Preparing agent", exact: true })).toHaveCount(
        0,
        { timeout: 15_000 },
      );
      await chooseProvider(ui);
      const timeline = ui.getByRole("log", { name: "Chat timeline" });
      const scrollToEdge = (edge: "top" | "bottom") =>
        timeline.evaluate(async (viewport, edge) => {
          // Keep the touch down through the scroll event. A synthetic wheel can expire on
          // a busy renderer before it delivers the scroll, which then looks like a resize.
          viewport.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
          viewport.scrollTop = edge === "top" ? 1 : viewport.scrollHeight;
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          viewport.dispatchEvent(new TouchEvent("touchend", { bubbles: true }));
        }, edge);
      await expect(timeline.getByText("History 0 message 639", { exact: true })).toBeVisible();
      await expect(ui.getByRole("heading", { name: "Choose an agent" })).toHaveCount(0);
      for (const name of [
        "Import session",
        "Fork session",
        "Rewind",
        "MCP servers",
        "Agent commands",
      ])
        await expect(ui.getByRole("button", { name, exact: true })).toHaveCount(0);
      await expect(ui.getByRole("button", { name: /Load (earlier|newer) messages/ })).toHaveCount(
        0,
      );
      // Go back far enough to evict the latest page from the three-page cache.
      for (let step = 0; step < 6; step++) {
        await scrollToEdge("top");
        await expect(timeline.locator("[data-message-position]").first()).toHaveAttribute(
          "data-message-position",
          String(480 - step * 80),
        );
        expect(await timeline.locator("[data-message-id]").count()).toBeLessThanOrEqual(240);
      }
      const reads = history.requests.length;
      for (const last of [399, 479, 559]) {
        await scrollToEdge("bottom");
        await expect(timeline.locator("[data-message-position]").last()).toHaveAttribute(
          "data-message-position",
          String(last),
        );
        expect(history.requests).toHaveLength(reads);
      }
      await scrollToEdge("bottom");
      await expect(timeline.locator("[data-message-position]").last()).toHaveAttribute(
        "data-message-position",
        "639",
      );
      expect(history.requests.slice(reads).map((request) => request.after)).toEqual([559]);
      for (const position of [0, 639]) {
        await ui.getByRole("button", { name: "Browse your messages", exact: true }).click();
        const dialog = ui.getByRole("dialog", { name: "Your messages", exact: true });
        await dialog
          .getByRole("button", {
            name: `${position + 1} History 0 message ${position}`,
            exact: true,
          })
          .click();
        await expect(dialog).toHaveCount(0);
        await expect(
          timeline.getByText(`History 0 message ${position}`, { exact: true }),
        ).toBeInViewport();
        expect(await timeline.locator("[data-message-id]").count()).toBeLessThanOrEqual(240);
      }
      await scrollToEdge("bottom");
      await expect(ui.getByRole("button", { name: "Latest", exact: true })).toHaveCount(0);
      const release = history.pauseNext("earlier");
      await scrollToEdge("top");
      await expect(timeline.getByRole("status")).toContainText("Loading earlier messages");
      history.truncate();
      await expect(timeline.getByText("History 1 message 119", { exact: true })).toBeVisible();
      release();
      await expect(timeline.getByText(/History 0 message/)).toHaveCount(0);
      await page.screenshot({
        path: test.info().outputPath(`mobile-history-${native ? "native" : "web"}.png`),
      });
      expect(errors).toEqual([]);
    } finally {
      desktop.disconnect();
      unsubscribe();
      await rm(directory, { recursive: true, force: true });
    }
  });
}
