import { expect, type Page } from "@playwright/test";
import {
  DaemonConnection,
  describeDaemonEndpoint,
} from "../../packages/daemon-client/src/index.ts";

interface SeedProjectOptions {
  url?: string;
  /** Preserve the product default when the test specifically covers initial-pane behavior. */
  initialPane?: "default" | "terminal";
}

/** Seed named legacy projects for tests of unrelated features. Folder creation has dedicated UI coverage. */
export async function seedProject(
  page: Page,
  name: string,
  directory: string,
  options: SeedProjectOptions = {},
) {
  const { initialPane = "terminal", url = "ws://127.0.0.1:7429/ws" } = options;
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "project fixture", version: "0.0.0" },
  });
  const unsubscribe = connection.subscribeWorkspace(() => undefined);
  try {
    await connection.connect();
    await expect.poll(() => connection.workspace).not.toBeNull();
    const workspace = connection.workspace;
    if (!workspace) throw new Error("Workspace did not connect");
    const projectId = crypto.randomUUID();
    if (initialPane === "default") {
      const result = await connection.requestProject(
        {
          kind: "start",
          epoch: workspace.epoch,
          id: projectId,
          mode: "open",
          name,
          directory,
          repository: "",
        },
        crypto.randomUUID(),
      );
      expect(result.outcome.status).toBe("ok");
    } else {
      // Opening a folder starts it with an Agent pane, and the open app starts an agent there at
      // once. Build the project from workspace commands instead, so its first tab is a terminal
      // from the start and no agent is left behind in the folder (a machine keeps at most 128
      // saved sessions, and every spec shares these daemons).
      const execute = async (
        operation: Parameters<typeof connection.executeWorkspace>[0]["operation"],
      ) => {
        const current = connection.workspace;
        if (!current) throw new Error("Workspace disconnected while seeding project");
        const result = await connection.executeWorkspace({
          type: "workspace.command",
          commandId: crypto.randomUUID(),
          epoch: current.epoch,
          operation,
        });
        expect(result.outcome.status).toBe("accepted");
      };
      await execute({ kind: "project.add", projectId, name, directory });
      await expect
        .poll(() => connection.workspace?.projects.some((project) => project.id === projectId))
        .toBe(true);
      const paneId = crypto.randomUUID();
      await execute({
        kind: "tab.create",
        projectId,
        expectedVersion: 0,
        tabId: crypto.randomUUID(),
        paneId,
        name: "Tab 1",
        profile: "shell",
      });
      // Seeding through the daemon does not navigate away from the team's pages.
      if ((await page.locator("[data-team-page]").isVisible()) || options.url) {
        const row = page.locator(`button[data-workspace-id="${projectId}"]`);
        await row.waitFor();
        if ((await row.getAttribute("aria-current")) !== "page") await row.click();
      }
      // The heading appears with the empty project; the spec's own edits need the page to have
      // the tab as well, or they are rejected as based on an outdated project.
      await expect(page.locator(`[data-pane-id="${paneId}"]`)).toBeVisible();
    }
    await expect
      .poll(
        () => connection.workspace?.projects.find((project) => project.id === projectId)?.tabs[0],
      )
      .toBeTruthy();
    if (options.url && initialPane === "default") {
      const row = page.locator(`button[data-workspace-id="${projectId}"]`);
      if ((await row.getAttribute("aria-current")) !== "page") await row.click();
    }
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  } finally {
    unsubscribe();
    connection.disconnect();
  }
}
export async function projectMenu(page: Page, machine?: string) {
  await page.getByRole("button", { name: "Open project menu", exact: true }).click();
  if (machine) await page.getByRole("menuitem", { name: machine, exact: true }).click();
}

export async function openFolder(page: Page, directory: string, machine?: string) {
  await projectMenu(page, machine);
  await page.getByRole("menuitem", { name: "Open folder", exact: true }).click();
  // The menu hands focus back to its button as it finishes closing, and the dialog takes it
  // again. A path field opened before that loses focus, which closes it and drops the path.
  await expect(page.getByRole("menu")).toHaveCount(0);
  // The breadcrumb's empty end turns into the path field.
  await page.getByRole("button", { name: "Type a path", exact: true }).click();
  await page.getByRole("textbox", { name: "Folder path", exact: true }).fill(directory);
  await page.getByRole("textbox", { name: "Folder path", exact: true }).press("Enter");
  // The dialog's button names the folder it opens.
  const name = directory.split(/[\\/]/).filter(Boolean).at(-1) ?? directory;
  await page
    .getByRole("dialog")
    .getByRole("button", { name: `Open ${name}`, exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
