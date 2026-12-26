import { test, expect } from "./fixtures";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import type { WorkspaceOperation } from "@concors/protocol";
import { chooseProvider } from "../../../e2e/support/agents.ts";
import { mobileDesktopSocket } from "../../../e2e/support/mobile-direct-ports.cjs";

// What sits above the phone's composer has to fit a short screen, as one with its keyboard up is:
// nothing reaches under the floating header, and whatever has to be pressed can be.

/** A new chat on the real daemon, in a project of its own. */
async function chat(
  page: Page,
  run: (ui: FrameLocator) => Promise<void>,
  safeArea?: { top: number; bottom: number; left: number; right: number },
) {
  const directory = await mkdtemp(join(tmpdir(), "concors-mobile-short-"));
  const desktop = new DaemonConnection({
    endpoint: describeDaemonEndpoint(mobileDesktopSocket),
    client: { kind: "desktop", name: "mobile-short-screen-test", version: "0.1.0" },
  });
  const unsubscribe = desktop.subscribeWorkspace(() => undefined);
  try {
    await desktop.connect();
    await expect.poll(() => desktop.workspace).toBeTruthy();
    const projectId = crypto.randomUUID();
    const execute = async (operation: WorkspaceOperation) => {
      const workspace = desktop.workspace;
      if (!workspace) throw new Error("Missing project");
      const result = await desktop.executeWorkspace({
        type: "workspace.command",
        commandId: crypto.randomUUID(),
        epoch: workspace.epoch,
        operation,
      });
      expect(result.outcome.status).toBe("accepted");
    };
    await execute({ kind: "project.add", projectId, name: "Short screen", directory });
    await execute({
      kind: "tab.create",
      projectId,
      expectedVersion: 0,
      tabId: crypto.randomUUID(),
      paneId: crypto.randomUUID(),
      name: "Short",
      profile: "chat",
    });
    if (safeArea)
      await page.addInitScript((safeArea) => {
        window.addEventListener("message", (event) => {
          const message = event.data?.concorsMobile;
          if (window.parent !== window && message?.type === "state")
            message.state.safeArea = safeArea;
        });
      }, safeArea);
    await page.goto("/?view=workspaces");
    await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    const ui = page.frameLocator('iframe[title="Concors project"]');
    await expect(ui.getByRole("textbox", { name: "Preparing agent", exact: true })).toHaveCount(0, {
      timeout: 15_000,
    });
    await chooseProvider(ui);
    await run(ui);
  } finally {
    desktop.disconnect();
    unsubscribe();
    await rm(directory, { recursive: true, force: true });
  }
}

const place = async (target: Locator) => {
  const found = await target.boundingBox();
  if (!found) throw new Error("not on screen");
  return found;
};

test("a long question can be answered on a short phone screen", async ({ page }) => {
  await chat(page, async (ui) => {
    const input = ui.getByRole("textbox", { name: "Message Codex" });
    await input.fill("primitive-long-question");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    const card = ui.locator("[data-paged-questions]");
    await expect(card).toBeVisible();
    // The phone's own height, then two with the keyboard up.
    for (const height of [480, 544, 300]) {
      await page.setViewportSize({ width: 390, height });
      await page.screenshot({ path: test.info().outputPath(`question-${height}.png`) });
      const submit = card.getByRole("button", { name: "Submit answer", exact: true });
      await expect(submit).toBeInViewport({ ratio: 1 });
      // The footer leaves the row under the header to the button that browses messages, so that
      // button is never over the question's own. A keyboard in landscape has no room to spare.
      if (height > 320) {
        const [browse, footer] = await Promise.all([
          place(ui.getByRole("button", { name: "Browse your messages", exact: true })),
          place(ui.locator("[data-chat-footer]")),
        ]);
        expect(footer.y).toBeGreaterThanOrEqual(browse.y + browse.height);
      }
      // The choices keep room of their own to scroll in, and the last one can be reached.
      const rows = await place(card.locator("[data-question-rows]"));
      expect(rows.height).toBeGreaterThanOrEqual(44);
      const last = card.getByRole("checkbox", { name: /^Validation 14/ });
      await last.scrollIntoViewIfNeeded();
      // With the keyboard up there is room for most of one choice: enough to tick it.
      await expect(last).toBeInViewport({ ratio: 0.5 });
      await last.click({ trial: true });
    }
    await card.getByRole("checkbox", { name: /^Validation 14/ }).click();
    await expect(card).not.toHaveAttribute("data-settling");
    await card.getByRole("button", { name: "Submit answer", exact: true }).click();
    await expect(card).toHaveCount(0);
  });
});

test("two dozen sub-agents and a queued message stay below the header on a short screen", async ({
  page,
}) => {
  await chat(page, async (ui) => {
    await page.setViewportSize({ width: 390, height: 480 });
    const input = ui.getByRole("textbox", { name: "Message Codex" });
    await input.fill("rich crowd hold");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    const agents = ui.getByRole("region", { name: "Sub-agents" });
    await expect(agents).toBeVisible();
    // A message that starts with "/" can't steer the turn, so it waits in the queue.
    await input.fill("/later");
    await ui.getByRole("button", { name: "Queue message", exact: true }).click();
    await expect(ui.locator("[data-composer-queue]")).toContainText("/later");
    const [header, footer, send] = await Promise.all([
      place(ui.getByRole("button", { name: "Open sidebar", exact: true })),
      place(ui.locator("[data-chat-footer]")),
      place(ui.getByRole("button", { name: "Interrupt agent", exact: true })),
    ]);
    expect(footer.y).toBeGreaterThanOrEqual(header.y + header.height);
    expect(send.y + send.height).toBeLessThanOrEqual(480);
    // A draft of several lines makes the composer taller than the room left: the footer scrolls
    // rather than cutting the button off below the screen.
    await input.fill(Array(8).fill("/later").join("\n"));
    const queue = ui.getByRole("button", { name: "Queue message", exact: true });
    await queue.scrollIntoViewIfNeeded();
    await expect(queue).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: test.info().outputPath("long-draft.png") });
  });
});

test("a long question stays below the header on an unfolded phone held sideways", async ({
  page,
}) => {
  // An iPhone Duo's window and safe areas, in points: the home indicator takes the bottom 34.
  await page.setViewportSize({ width: 951, height: 669 });
  await chat(
    page,
    async (ui) => {
      const input = ui.getByRole("textbox", { name: "Message Codex" });
      await input.fill("primitive-long-question");
      await ui.getByRole("button", { name: "Send message", exact: true }).click();
      const card = ui.locator("[data-paged-questions]");
      await expect(card).toBeVisible();
      await expect(card.getByRole("button", { name: "Submit answer", exact: true })).toBeInViewport(
        { ratio: 1 },
      );
      await page.screenshot({ path: test.info().outputPath("duo-sideways.png") });
      const [browse, footer] = await Promise.all([
        place(ui.getByRole("button", { name: "Browse your messages", exact: true })),
        place(ui.locator("[data-chat-footer]")),
      ]);
      expect(footer.y).toBeGreaterThanOrEqual(browse.y + browse.height);
    },
    { top: 0, bottom: 34, left: 0, right: 84 },
  );
});

test("a follow-up on its way into the queue never comes between a question and the composer", async ({
  page,
}) => {
  await chat(page, async (ui) => {
    const input = ui.getByRole("textbox", { name: "Message Codex" });
    await input.fill("approve command");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(ui.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
    await input.fill("/later");
    await input.evaluate((input) => {
      const edge = (of: Element | null, side: "top" | "bottom") =>
        of?.getBoundingClientRect()[side] ?? Number.NaN;
      const gap = () =>
        edge(input, "top") - edge(document.querySelector("[data-pending-input]"), "bottom");
      const held = ((window as unknown as { questionGap: number[] }).questionGap = [gap()]);
      const watch = () => {
        held.push(gap());
        if (held.length < 120) requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });
    await ui.getByRole("button", { name: "Queue message", exact: true }).click();
    await expect(ui.locator("[data-composer-queue]")).toContainText("/later");
    const gaps = await input.evaluate(
      () => (window as unknown as { questionGap: number[] }).questionGap,
    );
    expect(Math.max(...gaps)).toBe(gaps[0]);
  });
});
