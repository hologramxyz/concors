import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { expect, signedIn, test } from "./signed-in";
import { openFullBot } from "./support/bot-dock";
import { seedProject } from "./support/projects";

const LOCAL = "ws://127.0.0.1:7429/ws";

/** The chat the project opened with, as this computer's daemon knows it. */
async function firstChat() {
  const daemon = new DaemonConnection({
    endpoint: describeDaemonEndpoint(LOCAL),
    client: { kind: "test", name: "session link", version: "0.0.0" },
  });
  const unsubscribe = daemon.subscribeWorkspace(() => undefined);
  const chat = () => {
    const pane = daemon.workspace?.projects[0]?.tabs[0]?.nodes.find((n) => n.kind === "pane");
    return (pane?.kind === "pane" && pane.sessionId) || "";
  };
  try {
    await daemon.connect();
    await expect.poll(chat).not.toBe("");
    return chat();
  } finally {
    unsubscribe();
    daemon.disconnect();
  }
}

// Reported Dec 21: a finished session's report showed `[Open session](concors://session/…)` as text.
test("a bot's report links to the chat it ran, and only where that chat is", async ({ page }) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "team-session-link-"));
  try {
    await signedIn(page, "Pilot", undefined, { teamPilot: true });
    const team = crypto.randomUUID(),
      channel = crypto.randomUUID(),
      direct = crypto.randomUUID(),
      bot = crypto.randomUUID();
    const reports: string[] = [];
    await page.route("**/api/v1/team/**", (route) => {
      if (route.request().method() === "OPTIONS") return route.fallback();
      const { pathname } = new URL(route.request().url());
      if (pathname.includes("/rooms/"))
        return route.fulfill({
          json: {
            messages: reports.map((text, i) => ({
              id: `00000000-0000-4000-8000-00000000000${i}`,
              text,
              userId: null,
              botId: bot,
              createdAt: new Date(1700000000000 + i * 60000).toISOString(),
              cards: [],
            })),
            before: null,
            turns: [],
            actions: [],
          },
        });
      const people = ["e2e-user"];
      if (pathname.endsWith("/" + team))
        return route.fulfill({
          json: {
            members: [{ id: "e2e-user", name: "Pilot" }],
            rooms: [
              { id: channel, name: "shipping", kind: "channel", people, bots: [bot] },
              { id: direct, name: "scout", kind: "dm", people, bots: [bot] },
            ],
            bots: [
              {
                id: bot,
                name: "scout",
                owner: "e2e-user",
                model: "fixture",
                instructions: "Triage bugs",
                sharedWith: [],
                canDm: true,
              },
            ],
            tasks: [],
            artifacts: [],
            pulls: [],
          },
        });
      return route.fulfill({
        json: {
          teams: [{ id: team, name: "Studio", owner: "e2e-user" }],
          models: ["fixture"],
          invitations: [],
          held: 0,
          spent: 0,
          turnReserve: 250000,
          micros: 0,
          ledger: [],
        },
      });
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Workspace: Personal", exact: true }).click();
    await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
    const room = (name: string) => page.getByRole("button", { name, exact: true }).first();
    await expect(room("shipping")).toBeVisible();
    await seedProject(page, "App", directory, { initialPane: "default", url: LOCAL });
    const report = (name: string, id: string) =>
      `“${name}” finished. [Open session](concors://session/${id})\n\n> All tests pass.`;
    reports.push(report("Fix retry", await firstChat()), report("Theirs", crypto.randomUUID()));

    for (const name of ["shipping", "scout"]) {
      if (name === "scout") await openFullBot(page, "scout");
      else await room(name).click();
      const log = page.getByRole("log", { name: "Conversation" });
      await expect(log).toContainText("“Theirs” finished.");
      await expect(log).not.toContainText("concors://");
      // The other chat is on a teammate's machine, so there is nothing here to open.
      const open = log.getByRole("button", { name: "Open session" });
      await expect(open).toHaveCount(1);
      await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
      await open.click();
      await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeVisible();
      // The full page gives way to the chat it opened. The bot's own chat was opened over that same
      // page, so it goes back to floating there.
      if (name === "scout") {
        await expect(page.getByRole("button", { name: "Collapse", exact: true })).toHaveCount(0);
        await expect(page.getByRole("region", { name: "scout", exact: true })).toBeVisible();
      } else await expect(log).toHaveCount(0);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
