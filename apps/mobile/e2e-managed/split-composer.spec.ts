import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, type Browser } from "@playwright/test";
import { signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";
import {
  DaemonConnection,
  describeDaemonEndpoint,
} from "../../../packages/daemon-client/src/index.ts";

// A chat beside a terminal, on the machine the preview opens. Its agent bills an API key, so the
// composer carries the badge that makes its controls wider than half an unfolded Duo.
async function seedSplitProject(name: string) {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7430/ws"),
    client: { kind: "test", name: "split-composer", version: "0.0.0" },
  });
  connection.subscribeWorkspace(() => undefined);
  await connection.connect();
  await expect.poll(() => connection.workspace).not.toBeNull();
  const projectId = crypto.randomUUID();
  const run = async (operation: Record<string, unknown>) => {
    if (!connection.workspace) throw new Error("no workspace");
    const result = await connection.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: connection.workspace.epoch,
      operation,
    } as Parameters<DaemonConnection["executeWorkspace"]>[0]);
    expect(result.outcome.status).toBe("accepted");
  };
  await run({
    kind: "project.add",
    projectId,
    name,
    directory: mkdtempSync(join(tmpdir(), "concors-split-")),
  });
  for (const [tab, profile] of [
    ["Split chat", "chat"],
    ["Split shell", "shell"],
  ]) {
    await expect
      .poll(() => connection.workspace?.projects.find((project) => project.id === projectId))
      .toBeTruthy();
    const project = connection.workspace?.projects.find((project) => project.id === projectId);
    if (!project) throw new Error("no project");
    await run({
      kind: "tab.create",
      projectId,
      expectedVersion: project.version,
      tabId: crypto.randomUUID(),
      paneId: crypto.randomUUID(),
      name: tab,
      profile,
    });
    await expect
      .poll(
        () => connection.workspace?.projects.find((project) => project.id === projectId)?.version,
      )
      .not.toBe(project.version);
  }
  connection.disconnect();
}

interface Safe {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
async function openProject(
  browser: Browser,
  name: string,
  viewport: { width: number; height: number },
  safe: Safe,
) {
  const context = await browser.newContext({ viewport, hasTouch: true });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await signedIn(page);
  await managedHost(page);
  await page.addInitScript((safeArea) => {
    window.addEventListener("message", (event) => {
      const message = (
        event.data as { concorsMobile?: { type: string; state: { safeArea: Safe } } }
      )?.concorsMobile;
      if (window.parent !== window && message?.type === "state") message.state.safeArea = safeArea;
    });
  }, safe);
  await page.goto("http://localhost:8088/?view=workspaces");
  const ui = page.frameLocator('iframe[title="Concors project"]');
  await expect(ui.locator(".mobile-shell")).toBeVisible({ timeout: 90_000 });
  const row = ui.locator("button[data-workspace-id]", { hasText: name });
  // A phone keeps its projects in a drawer; a docked sidebar already shows them.
  const drawer = ui.getByRole("button", { name: "Open sidebar", exact: true });
  await expect(row.or(drawer).first()).toBeVisible();
  if (await drawer.isVisible()) await drawer.tap();
  await row.tap();
  // Choosing the project that is already open leaves the drawer over it.
  const back = ui.getByRole("button", { name: "Return to project", exact: true });
  if (await back.isVisible()) await back.tap();
  const composer = ui.locator("textarea[data-agent-composer]").first();
  await expect(composer).toBeVisible();
  return { context, page, ui, composer };
}

// Where the chat column and its composer controls are, and how far anything was scrolled sideways.
const geometry = (composer: Awaited<ReturnType<typeof openProject>>["composer"]) =>
  composer.evaluate((field) => {
    const form = field.closest("form");
    const column = field.closest(".mobile-pane-column") ?? field.closest(".mobile-pane");
    if (!form || !column) throw new Error("the composer is outside a pane");
    const box = column.getBoundingClientRect();
    const buttons = [...form.querySelectorAll(".mobile-composer-toolbar button")]
      .map((button) => button.getBoundingClientRect())
      .filter((rect) => rect.width > 0);
    return {
      scrolled: [...document.querySelectorAll("*")].filter((element) => element.scrollLeft !== 0)
        .length,
      overflow: column.scrollWidth - column.clientWidth,
      left: Math.min(...buttons.map((rect) => rect.left)) - box.left,
      right: box.right - Math.max(...buttons.map((rect) => rect.right)),
      rows: new Set(buttons.map((rect) => Math.round(rect.top + rect.height / 2))).size,
      message: form.getBoundingClientRect().left - box.left,
    };
  });

test("a chat in half an unfolded Duo keeps its composer controls inside and never shifts sideways", async ({
  browser,
}) => {
  const name = `Split ${crypto.randomUUID().slice(0, 8)}`;
  await seedSplitProject(name);
  const { context, ui, composer } = await openProject(
    browser,
    name,
    { width: 951, height: 669 },
    { top: 0, bottom: 34, left: 0, right: 84 },
  );
  try {
    await expect(ui.locator(".mobile-pane-column")).toHaveCount(2);
    const resting = await geometry(composer);
    const inside = async () => {
      const now = await geometry(composer);
      expect(now.scrolled).toBe(0);
      expect(now.overflow).toBe(0);
      expect(now.left).toBeGreaterThanOrEqual(0);
      expect(now.right).toBeGreaterThanOrEqual(0);
      expect(now.message).toBe(resting.message);
    };
    await inside();
    await composer.tap();
    await expect(ui.getByRole("button", { name: /^Billing/ })).toBeVisible();
    await inside();
    await composer.fill("Check the split view long-reply");
    await expect(ui.getByRole("button", { name: "Start dictation" })).toBeVisible();
    await inside();
    await ui.getByRole("button", { name: "Send message" }).tap();
    await expect(ui.getByRole("log", { name: "Chat timeline" })).toContainText(
      "Check the split view",
    );
    await expect(ui.getByRole("button", { name: "Send message" })).toBeHidden();
    await inside();
  } finally {
    await context.close();
  }
});

for (const [device, viewport, safe] of [
  ["an iPad", { width: 1180, height: 820 }, { top: 24, bottom: 20, left: 0, right: 0 }],
  ["a phone", { width: 390, height: 844 }, { top: 47, bottom: 34, left: 0, right: 0 }],
] as const) {
  test(`the composer controls stay on one row on ${device}`, async ({ browser }) => {
    const name = `Split ${crypto.randomUUID().slice(0, 8)}`;
    await seedSplitProject(name);
    const { context, ui, composer } = await openProject(browser, name, viewport, safe);
    try {
      await composer.tap();
      await composer.fill("Every control is showing");
      await expect(ui.getByRole("button", { name: /^Billing/ })).toBeVisible();
      await expect(ui.getByRole("button", { name: "Send message" })).toBeVisible();
      const now = await geometry(composer);
      expect(now.rows).toBe(1);
      expect(now.scrolled).toBe(0);
      expect(now.right).toBeGreaterThanOrEqual(0);
    } finally {
      await context.close();
    }
  });
}
