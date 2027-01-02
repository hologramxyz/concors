import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { test, expect } from "./signed-in";
import { chooseProvider } from "./support/agents";
import { mockMessage, openMockTeam, openRoom } from "./support/mock-team";
import { seedProject } from "./support/projects";

// A chat a bot started asks for an approval. The person answers it in the bot's own chat, and the
// one answer settles it there, in Tasks and in the coding chat: the daemon takes it once. The
// control plane is mocked (it only lists the bot's task); the machine and its chat are real.

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function machine() {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "bot chat answers", version: "0.0.0" },
  });
  const stop = connection.subscribeWorkspace(() => undefined);
  await connection.connect();
  await expect.poll(() => connection.workspace).not.toBeNull();
  return {
    connection,
    close() {
      stop();
      connection.disconnect();
    },
  };
}

test("a request from a chat the bot started is answered once, in the bot's chat", async ({
  page,
}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "concors-bot-chat-answer-"));
  const { connection, close } = await machine();
  const jobs: Record<string, unknown>[] = [];
  try {
    const scout = [
      mockMessage(
        "ask",
        { userId: "e2e-user" },
        "Tidy the checkout copy and make sure the checkout tests still pass",
        6,
      ),
      mockMessage(
        "started",
        { botId: "scout" },
        "On it. I started a coding chat in Storefront.",
        5,
      ),
    ];
    await openMockTeam(
      page,
      {
        design: [],
        scout,
      },
      "public",
      { botJobs: true, sessionJobs: true },
    );
    // After the team's own routes, so this one answers first. The index is read every 5 seconds.
    await page.route("**/api/v1/team/host-jobs", (route) => route.fulfill({ json: { jobs } }));
    // The team's fixture has no answer for a sent message; the person's own message is kept.
    await page.route("**/api/v1/team/northwind/rooms/scout", (route) => {
      const request = route.request();
      if (request.method() !== "POST") return route.fallback();
      const sent = request.postDataJSON() as { id: string; text: string };
      scout.push(mockMessage(sent.id, { userId: "e2e-user" }, sent.text, 0));
      return route.fulfill({ json: { id: sent.id } });
    });
    await seedProject(page, "Storefront", dir);
    const ask = async () => {
      // A chat opened blank is the one the message goes to, so it is told apart by asking.
      const known = new Set(connection.agents.filter((a) => a.pending.length).map((a) => a.id));
      await button(page, "New tab options").click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await page
        .getByRole("textbox", { name: "Message Codex" })
        .fill("Please approve the test command");
      await button(page, "Send message").click();
      await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
      await expect
        .poll(() => connection.agents.find((a) => !known.has(a.id) && a.pending.length))
        .toBeTruthy();
      const chat = connection.agents.find((a) => !known.has(a.id) && a.pending.length);
      if (!chat) throw new Error("The chat did not ask");
      return chat;
    };
    const assign = (chat: { id: string; projectId: string }) => {
      const now = new Date().toISOString();
      jobs.splice(0, jobs.length, {
        id: "tidy",
        teamId: "northwind",
        roomId: "scout",
        threadId: "ask",
        botId: "scout",
        hostId: "e2e-user",
        goal: "Tidy the checkout copy",
        doneWhen: "The checkout tests pass.",
        status: "working",
        progress: "Running the checkout tests.",
        autoContinue: true,
        steps: 2,
        maxSteps: 3,
        createdAt: now,
        updatedAt: now,
        actions: ["act"],
        machineId: "local",
        projectId: chat.projectId,
        sessions: [chat.id],
      });
    };
    const agent = (id: string) => connection.agents.find((a) => a.id === id);
    const job = page.locator("[data-bot-job]");
    const request = job.getByRole("region", { name: "Allow Codex to run this command?" });

    const first = await ask();
    assign(first);
    await test.step("the bot's chat shows the request, and a message does not answer it", async () => {
      await openRoom(page, "scout");
      // The index of hosted tasks is read every five seconds.
      await expect(job).toContainText("Needs you", { timeout: 15_000 });
      await expect(request).toContainText("pnpm test");
      await expect(request).toContainText("Codex in Storefront");
      await expect(request.getByRole("button", { name: "Allow for this session" })).toHaveCount(0);
      const composer = page.getByPlaceholder("Message @scout");
      await composer.fill("ok go ahead");
      await composer.press("Enter");
      await expect(page.getByText("ok go ahead")).toBeVisible();
      await expect(composer).toHaveValue("");
      await expect(request.getByRole("button", { name: "Allow once" })).toBeEnabled();
      expect(agent(first.id)?.pending).toHaveLength(1);
      for (const theme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await page.screenshot({ path: info.outputPath(`request-${theme}.png`) });
      }
      await page.emulateMedia({ colorScheme: "light" });
    });

    await test.step("one answer settles it here, in the chat and in Tasks", async () => {
      await request.getByRole("button", { name: "Allow once" }).click();
      await expect(job).toContainText("You allowed once");
      await expect(job).toContainText("Working");
      await expect(request).toHaveCount(0);
      await expect.poll(() => agent(first.id)?.pending.length).toBe(0);
      expect(agent(first.id)?.answered).toMatchObject([
        { decision: "accept", label: "Allow once", surface: "bot" },
      ]);
      await page.screenshot({ path: info.outputPath("answered.png") });
      await button(page, "Tasks").click();
      await expect(
        page.getByRole("region", { name: "Needs you", exact: true }).locator("[data-session-card]"),
      ).toHaveCount(0);
      // Drawn again after a visit elsewhere, the card still knows the answer was given on it.
      await openRoom(page, "scout");
      await expect(job).toContainText("You allowed once");
      await expect(job).not.toContainText("in the bot’s chat");
    });

    await test.step("answered in Tasks, the bot's chat says so and offers no answer", async () => {
      await button(page, "Storefront").first().click();
      const second = await ask();
      assign(second);
      await button(page, "Tasks").click();
      const card = page
        .getByRole("region", { name: "Needs you", exact: true })
        .locator("[data-session-card]");
      // The bot's floating chat can lie over the middle of the row, so the press goes to its left end.
      await card
        .getByRole("button")
        .filter({ hasText: "Storefront" })
        .click({ position: { x: 8, y: 8 } });
      const review = page.getByRole("dialog", { name: "Review Needs you item" });
      await review.getByRole("button", { name: "Decline" }).click();
      await expect.poll(() => agent(second.id)?.answered?.[0]?.surface).toBe("tasks");
      await openRoom(page, "scout");
      await expect(job).toContainText("Declined");
      await expect(job).toContainText("in Tasks");
      await expect(job.getByRole("button", { name: /Allow once|Decline/ })).toHaveCount(0);
    });
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    close();
    await rm(dir, { recursive: true, force: true });
  }
});
