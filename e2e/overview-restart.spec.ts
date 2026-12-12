import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";
import { needsYouCount, overviewNav } from "./support/overview.ts";

/**
 * A daemon of the spec's own, on its own data: stopping it stops its agents, as quitting the
 * session host does, and starting it again restores them from that data.
 */
const PORT = 7431;
const url = `ws://127.0.0.1:${PORT}/ws`;

async function startDaemon(directory: string): Promise<ChildProcess> {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("./support/daemon.ts", import.meta.url))],
    {
      env: { ...process.env, CONCORS_DATA_DIR: directory, CONCORS_E2E_DAEMON_PORT: String(PORT) },
      stdio: "ignore",
    },
  );
  await expect
    .poll(
      async () => {
        try {
          return (await fetch(`http://127.0.0.1:${PORT}/health`)).ok;
        } catch {
          return false;
        }
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  return child;
}

async function stopDaemon(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGKILL");
  await exited;
}

/** The chats Overview's List names, without their workspace, sorted; and how many the sidebar lists. */
async function listed(page: Page) {
  const overview = await page
    .locator("[data-overview-list] [data-overview-name]")
    .evaluateAll((names) => names.map((name) => name.textContent?.split("/").pop()?.trim() ?? ""));
  const sidebar = await page
    .locator("li[data-sidebar-row]")
    .evaluateAll((rows) => rows.map((row) => row.textContent ?? ""));
  return { overview: overview.sort(), sidebar: sidebar.length };
}

/** A chat's List row. */
const rowOf = (page: Page, chat: string) =>
  page
    .locator("[data-overview-list] li[data-overview-card]")
    .filter({ has: page.locator("[data-overview-name]", { hasText: chat }) });

test("after the agents restart, Overview shows every chat again in its column, as the sidebar and the Supervisor count them", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-overview-restart-"));
  let daemon = await startDaemon(directory);
  try {
    // One chat waiting on an approval, one working, one finished.
    const seeded = await seedSupervisorWorkspaces(url, { delegate: false, work: true });
    await page.addInitScript((target) => {
      const NativeWebSocket = window.WebSocket;
      window.WebSocket = class extends NativeWebSocket {
        constructor(address: string | URL, protocols?: string | string[]) {
          super(String(address).includes(":7429/ws") ? target : address, protocols);
        }
      };
    }, url);
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await overviewNav(page).click();
    const list = page.locator("[data-overview-list]");
    const group = (name: string) => list.getByRole("region", { name });
    const chats = ["Game QA", "HUD polish", "Release editor"];
    await expect.poll(async () => (await listed(page)).overview).toEqual(chats.sort());
    await expect(group("Needs you")).toContainText("Game QA");

    // The agents stop with the host, then come back on the same data: the waiting and working
    // chats are interrupted, which leaves no turn of theirs running.
    await stopDaemon(daemon);
    daemon = await startDaemon(directory);
    const control = new DaemonConnection({
      endpoint: describeDaemonEndpoint(url),
      client: { kind: "test", name: "restart check", version: "0.0.0" },
    });
    const off = control.subscribeWorkspace(() => undefined);
    try {
      await control.connect();
      await expect
        .poll(() => control.agents.find((agent) => agent.id === seeded.tests)?.status)
        .toBe("interrupted");
      // Every chat the sidebar lists is still in Overview, in its column; nothing waits now.
      await expect(page.getByText("No chats yet")).toHaveCount(0);
      await expect
        .poll(async () => (await listed(page)).overview, { timeout: 20_000 })
        .toEqual(chats.sort());
      expect((await listed(page)).sidebar).toBe(chats.length);
      await expect(group("Done")).toContainText("Game QA");
      await expect(group("Done")).toContainText("HUD polish");
      await expect(group("Ready for review")).toContainText("Release editor");
      await expect.poll(needsYouCount(page)).toBe(0);
      // Stopped before they finished: under Done, muted, saying so, and without the finished
      // check; a finished chat, once opened, has its check there.
      for (const chat of ["Game QA", "HUD polish"]) {
        const row = rowOf(page, chat);
        await expect(row.locator("[data-overview-sentence]")).toHaveText(
          "Stopped before it finished",
        );
        await expect(row.locator("[data-overview-sentence]")).toHaveClass(/text-muted-foreground/);
        await expect(row.locator("svg.lucide-check")).toHaveCount(0);
      }
      await list.getByRole("button", { name: "Open Release editor" }).click();
      await overviewNav(page).click();
      await expect(group("Done")).toContainText("Release editor", { timeout: 20_000 });
      await expect(rowOf(page, "Release editor").locator("svg.lucide-check")).toHaveCount(1);
      // A chat that asks again is under Needs you, and the Supervisor counts it.
      const sent = await control.requestAgent(
        { kind: "send", sessionId: seeded.tests, text: "Please approve the test command" },
        crypto.randomUUID(),
      );
      expect(sent.outcome.status).toBe("ok");
      await expect(group("Needs you")).toContainText("Game QA", { timeout: 20_000 });
      await expect.poll(needsYouCount(page)).toBe(1);
      // A reload reads the same.
      await page.reload();
      await overviewNav(page).click();
      await expect.poll(async () => (await listed(page)).overview).toEqual(chats.sort());
      await expect(group("Needs you")).toContainText("Game QA");
      await expect(group("Done")).toContainText("HUD polish");
    } finally {
      off();
      control.disconnect();
    }
  } finally {
    await stopDaemon(daemon);
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
