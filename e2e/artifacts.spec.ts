import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, type Page } from "@playwright/test";
import type { MachineProcess } from "../packages/protocol/src/index.ts";
import { signedIn } from "./signed-in.ts";
import { seedChats, seedProject } from "./support/projects.ts";

/** Answers the sidebar's process list with these, leaving every other request to the daemon. */
async function previews(page: Page, processes: MachineProcess[]) {
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const request = JSON.parse(String(raw));
      if (request.type !== "resource.request" || request.operation.kind !== "processes") {
        server.send(raw);
        return;
      }
      socket.send(
        JSON.stringify({
          type: "resource.result",
          requestId: request.requestId,
          outcome: {
            status: "processes",
            snapshot: { sampledAt: Date.now(), processes, warnings: [] },
          },
        }),
      );
    });
    server.onMessage((raw) => socket.send(raw));
  });
}

/**
 * A listening server. `sessionId` is the chat that started it, and `name` what its agent called
 * the preview; without a chat it is anything else running on the computer.
 */
const server = (
  id: number,
  process: string,
  port: number,
  preview: { sessionId?: string; name?: string } = {},
): MachineProcess => ({
  id: `${id}:100`,
  pid: id,
  parentPid: 1,
  name: process,
  directory: "/repo",
  projectId: null,
  memoryBytes: 64 * 1024 ** 2,
  cpuPercent: 1,
  state: "sleeping",
  ports: [port],
  previews: [{ port, protocol: "http", ...preview }],
  startedAt: Date.now() - 60_000,
  stopBlocked: null,
});

const CONSISTENCY_SHOTS =
  process.env["CONCORS_CONSISTENCY_SHOTS"] ?? "/dev/shm/pw-ui-shots/consistency";

test("Artifacts lists pinned files and previews first, on every device, and opens a pinned file", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const root = mkdtempSync(join(tmpdir(), "concors-artifacts-"));
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs", "launch-plan.md"), "# Launch plan\n\n- Pricing page live\n");
  mkdirSync(join(root, "chats"));
  const chats = await seedChats("Launch chats", join(root, "chats"), ["Docs site", "Pricing page"]);
  const [docs, pricingChat] = chats.sessions;
  const second = await browser.newPage();
  try {
    // Seven previews two chats run: five show, the rest wait behind Show all. A preview takes the
    // name its agent gave it, else its chat's.
    const running = [
      server(21, "node", 4001, { sessionId: docs }),
      server(22, "node", 4002, { sessionId: docs, name: "Storybook" }),
      server(23, "node", 4003, { sessionId: docs, name: "API" }),
      server(24, "node", 4004, { sessionId: pricingChat, name: "Admin" }),
      server(25, "node", 4005, { sessionId: pricingChat, name: "Marketing" }),
      server(26, "node", 4321, { sessionId: pricingChat }),
      server(27, "node", 4007, { sessionId: pricingChat, name: "Emails" }),
      // Not from a chat here: another app's server, one run by hand, a chat on no workspace here.
      server(28, "python3", 8000),
      server(29, "postgres-admin", 3001),
      server(30, "node", 3999, { sessionId: crypto.randomUUID(), name: "Someone else's" }),
    ];
    await previews(page, running);
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Artifacts site", root);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const artifacts = sidebar.getByRole("region", { name: "Artifacts" });
    await expect(artifacts.getByRole("button", { name: "Open preview: Docs site" })).toBeVisible();
    for (const other of ["python3", "postgres-admin", "Someone else's"])
      await expect(artifacts).not.toContainText(other);
    await artifacts.getByRole("button", { name: "Show all" }).click();
    for (const other of ["python3", "postgres-admin", "Someone else's"])
      await expect(artifacts).not.toContainText(other);
    await artifacts.getByRole("button", { name: "Show fewer" }).click();
    await expect(artifacts.getByRole("button", { name: "Open preview: Emails" })).toHaveCount(0);
    await artifacts.getByRole("button", { name: "Show all" }).click();
    await expect(artifacts.getByRole("button", { name: "Open preview: Emails" })).toBeVisible();
    await artifacts.getByRole("button", { name: "Show fewer" }).click();

    // A preview pinned from its row leads the list.
    const pricing = artifacts.getByRole("button", { name: "Open preview: Pricing page" });
    await expect(pricing).toHaveCount(0);
    await artifacts.getByRole("button", { name: "Show all" }).click();
    await artifacts.getByRole("button", { name: "Pin Pricing page" }).click();
    await artifacts.getByRole("button", { name: "Show fewer" }).click();
    await expect(pricing).toBeVisible();
    await expect(artifacts.getByRole("listitem").first()).toContainText("Pricing page");

    // A file pinned from its toolbar joins them, and opens as a file tab from there.
    await page.getByRole("button", { name: "Toggle project files" }).click();
    const tree = page.getByRole("complementary", { name: "Project files" });
    await tree.getByRole("button", { name: "docs", exact: true }).click();
    await tree.getByRole("button", { name: "launch-plan.md", exact: true }).click();
    await page.getByRole("button", { name: "Pin docs/launch-plan.md" }).click();
    await expect(page.getByRole("button", { name: "Unpin docs/launch-plan.md" })).toBeVisible();
    await page.screenshot({ path: "/dev/shm/pw-ui-shots/artifacts-file-pinned.png" });
    const plan = artifacts.getByRole("button", { name: "Open file: launch-plan.md" });
    await expect(plan).toBeVisible();
    await expect(artifacts.getByRole("listitem").first()).toContainText("launch-plan.md");
    await page.getByRole("button", { name: "Close docs/launch-plan.md file" }).click();
    await page.getByRole("button", { name: "Toggle project files" }).click();
    await expect(page.getByRole("complementary", { name: "Project files" })).toBeHidden();
    await page.screenshot({ path: "/dev/shm/pw-ui-shots/artifacts-sidebar.png" });
    mkdirSync(CONSISTENCY_SHOTS, { recursive: true });
    for (const scheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(200);
      await page.screenshot({
        path: join(CONSISTENCY_SHOTS, `4-artifacts-sidebar-${scheme}.png`),
      });
    }
    await page.emulateMedia({ colorScheme: null });

    // From another page, the file opens in its workspace's tab row.
    await sidebar.getByRole("button", { name: /^Overview/ }).click();
    await plan.click();
    await expect(page.getByRole("region", { name: "File docs/launch-plan.md" })).toBeVisible();
    await expect(page.locator("[data-active-tab]").first()).toContainText("launch-plan.md");

    // Pins live with the daemon, so another device lists them too.
    await previews(second, running.slice(0, 2));
    await signedIn(second);
    await second.goto("/");
    const elsewhere = second
      .getByRole("navigation", { name: "Primary" })
      .getByRole("region", { name: "Artifacts" });
    await expect(
      elsewhere.getByRole("button", { name: "Open file: launch-plan.md" }),
    ).toBeVisible();
    // A pinned preview whose server is not running there stays listed, quieter.
    await expect(elsewhere.getByLabel("Pricing page, not running")).toBeVisible();

    // Unpinning takes them out everywhere.
    await artifacts.getByRole("button", { name: "Unpin launch-plan.md" }).click();
    await expect(artifacts.getByRole("button", { name: "Unpin launch-plan.md" })).toHaveCount(0);
    await artifacts.getByRole("button", { name: "Unpin Pricing page" }).click();
    await expect(elsewhere.getByRole("button", { name: "Open file: launch-plan.md" })).toHaveCount(
      0,
    );
    await expect(elsewhere.getByLabel("Pricing page, not running")).toHaveCount(0);
  } finally {
    await second.close();
    await chats.cleanup();
    rmSync(root, { recursive: true, force: true });
  }
});

test("the workspace's name heads its tab row and opens its own page of artifacts", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const root = mkdtempSync(join(tmpdir(), "concors-workspace-page-"));
  writeFileSync(join(root, "notes.md"), "# Notes\n");
  try {
    await previews(page, []);
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Page site", root);
    const row = page.locator("[data-workspace-tab-row]");
    const crumb = row.getByRole("button", { name: "Page site workspace page" });
    await expect(crumb).toBeVisible();
    // "Workspace / Session": the name, then the session's own tab, which is not named again.
    await expect(row).toContainText("Page site/Terminal");

    await page.getByRole("button", { name: "Toggle project files" }).click();
    const tree = page.getByRole("complementary", { name: "Project files" });
    await tree.getByRole("button", { name: "notes.md", exact: true }).click();
    await page.getByRole("button", { name: "Pin notes.md" }).click();
    await page.getByRole("button", { name: "Close notes.md file" }).click();
    await page.getByRole("button", { name: "Toggle project files" }).click();

    await crumb.click();
    await expect(crumb).toHaveAttribute("aria-pressed", "true");
    const own = page.getByRole("region", { name: "Page site workspace" });
    await expect(own.getByRole("button", { name: "Open file: notes.md" })).toBeVisible();
    // The terminal stays running underneath, only hidden.
    await expect(page.getByRole("region", { name: "Terminal pane", exact: true })).toBeHidden();
    await page.screenshot({ path: "/dev/shm/pw-ui-shots/workspace-page.png" });
    await own.getByRole("button", { name: "Open file: notes.md" }).click();
    await expect(page.getByRole("region", { name: "File notes.md" })).toBeVisible();

    // Choosing the session's tab leaves the page.
    await page.getByRole("button", { name: "Close notes.md file" }).click();
    await expect(own).toBeVisible();
    await row
      .getByRole("button", { name: /^Terminal/ })
      .first()
      .click();
    await expect(own).toHaveCount(0);
    await expect(crumb).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("region", { name: "Terminal pane", exact: true })).toBeVisible();
    await own.page().screenshot({ path: "/dev/shm/pw-ui-shots/session-header.png" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
