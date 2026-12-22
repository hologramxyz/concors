import { tmpdir } from "node:os";
import type { ChatShare, ChatSnapshot, StartChatShare } from "@concors/api-client";
import { expect, signedIn, test } from "./signed-in";
import { chooseProvider } from "./support/agents";
import { seedProject } from "./support/projects";

test("shares a chat, watches and saves it, then keeps a fork private after revocation", async ({
  page,
}, testInfo) => {
  test.setTimeout(60000);
  page.setDefaultTimeout(8000);
  await signedIn(page, "Maya", undefined, { teamPilot: true });
  const user = "e2e-user";
  const team = { id: "pilot", name: "Studio", owner: user };
  const room = { id: "release", name: "release", kind: "channel", people: [user], bots: [] };
  const createdAt = new Date().toISOString();
  const shares: ChatShare[] = [];
  const messages: {
    id: string;
    userId: string;
    botId: null;
    text: string;
    threadId?: string;
    createdAt: string;
  }[] = [];
  let denyRead = false;
  const snapshots = new Map<string, ChatSnapshot>();
  await page.route("**/api/v1/team/**", async (route) => {
    const request = route.request();
    const method = request.method();
    if (method === "OPTIONS") return route.fallback();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          chatShares: true,
          chatActivity: true,
          chatDiscovery: true,
          personalSpaceId: null,
          teams: [team],
          invitations: [],
          models: ["fixture"],
          held: 0,
          spent: 0,
          micros: 1000000,
          turnReserve: 250000,
          ledger: [],
        },
      });
    if (path.endsWith("/host-shares"))
      return route.fulfill({
        json: {
          shares: shares
            .filter((s) => !s.revoked)
            .map((s) => ({ ...s, channelName: room.name, teamName: team.name })),
        },
      });
    if (path.endsWith("/pilot"))
      return route.fulfill({
        json: {
          members: [{ id: user, name: "Maya" }],
          rooms: [room],
          bots: [],
          tasks: [],
          artifacts: [],
          pulls: [],
        },
      });
    if (path.endsWith("/rooms/release"))
      return route.fulfill({ json: { messages, turns: [], actions: [] } });
    if (path.endsWith("/chat-shares")) {
      if (method === "GET") return route.fulfill({ json: { shares, artifacts: [] } });
      const input = request.postDataJSON() as StartChatShare;
      expect(input.roomId).toBe(room.id);
      const messageId = crypto.randomUUID();
      shares.push({
        ...input,
        teamId: team.id,
        hostId: user,
        messageId,
        createdAt,
        threadId: input.threadId ?? null,
        provider: input.provider ?? null,
        repository: input.repository ?? null,
        actionId: null,
        saved: false,
        revoked: false,
        status: "done",
      });
      messages.push({
        id: messageId,
        userId: user,
        botId: null,
        text: input.note || "Shared a chat",
        ...(input.threadId ? { threadId: input.threadId } : {}),
        createdAt,
      });
      return route.fulfill({ json: { id: input.id } });
    }
    const share = shares.find((s) => path.includes("/chat-shares/" + s.id));
    if (!share) return route.fallback();
    const { id } = share;
    if (share.revoked) return route.fulfill({ status: 404, json: { message: "No access" } });
    if (path.endsWith("/snapshot")) {
      const body = request.postDataJSON() as ChatSnapshot;
      expect(body).toMatchObject({
        machineId: share.machineId,
        projectId: share.projectId,
        sessionId: share.sessionId,
      });
      expect(body.activity).toBeDefined();
      snapshots.set(id, {
        activity: body.activity,
        turns: body.turns,
        status: body.status,
        revision: body.revision,
      });
    } else if (path.endsWith("/watch")) {
      if (denyRead) return route.fulfill({ status: 403, json: { message: "No access" } });
      return route.fulfill({ json: { snapshot: snapshots.get(id) ?? null } });
    } else if (path.endsWith("/save")) {
      share.saved = (request.postDataJSON() as { saved: boolean }).saved;
    } else if (method === "DELETE") {
      share.revoked = true;
      snapshots.delete(id);
    } else return route.fallback();
    return route.fulfill({ json: { id } });
  });

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const screen = (name: string) =>
    page.screenshot({ path: testInfo.outputPath(name + ".png"), animations: "disabled" });
  await page.goto("/?view=teams");
  await button("Workspace: Personal").click();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
  await seedProject(page, "Website", tmpdir());
  await button("New tab options").click();
  await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
  await chooseProvider(page);
  const composer = page.getByRole("textbox", { name: "Message Codex" });
  await composer.fill("Review the release checklist");
  await button("Send message").click();
  await expect(page.getByRole("log")).toContainText("Hello from Codex");
  await button("Only you").click();
  await expect(page.getByText(/Members can read the entire history/)).toBeVisible();
  await page.getByPlaceholder("What should people look at?").fill("Review this together");
  await screen("share");
  await button("Share").click();
  await expect(button("Shared in #release")).toBeVisible();
  await expect.poll(() => snapshots.size).toBe(1);
  expect(shares).toHaveLength(1);
  expect([...snapshots.values()][0]?.turns).toEqual([
    { role: "user", text: "Review the release checklist" },
    { role: "assistant", text: "Hello from Codex" },
  ]);
  await composer.fill("Double-check the migration");
  await button("Send message").click();
  await expect(page.getByRole("log")).toContainText("Double-check the migration");
  await page
    .locator('[data-channel-sidebar-group="release"]')
    .getByText("release", { exact: true })
    .click();
  await button("Share a chat").click();
  // Other projects may have eligible chats. Only the already-shared chat must be absent.
  const picker = page.getByRole("dialog", { name: "Share a chat" });
  const option = picker.getByRole("button", { name: /^Review the release checklist/ });
  await expect(picker).toBeVisible();
  await expect(option).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.locator("button[data-chat-card]").click();
  const log = page.getByRole("log", { name: "Shared messages" });
  await expect(log).toContainText("Hello from Codex");
  await expect(page.locator("[data-shared-chat-panel] textarea")).toHaveCount(0);
  await page
    .getByRole("complementary", { name: "Shared chat" })
    .getByRole("button", { name: "Save for later" })
    .click();
  await expect(button("Remove from saved chats")).toBeVisible();
  await expect(log).toContainText("Double-check the migration", { timeout: 12000 });
  await screen("watch");
  // A viewer can lose access between two polls, even before the room index refreshes.
  denyRead = true;
  await expect(log).toContainText("This chat is no longer shared.");
  await expect(log).not.toContainText("Hello from Codex");
  await expect(button("Fork")).toHaveCount(0);
  await button("Close shared chat").click();
  await expect(log).toHaveCount(0);
  denyRead = false;
  await page.getByRole("tab", { name: "Shared chats" }).click();
  await page.locator("button[data-chat-card]:visible").click();
  await log.getByRole("button", { name: "Fork from here" }).first().click();
  const fork = page.getByRole("dialog", { name: "Fork chat" });
  await expect(fork.getByRole("button", { name: "Fork" })).toBeEnabled();
  await screen("fork");
  await fork.getByRole("button", { name: "Fork" }).click();
  await expect(composer).toHaveValue(/> Assistant\n> Hello from Codex/);
  await expect(composer).not.toHaveValue(/Double-check the migration/);
  await expect(button("Only you")).toBeVisible();
  await expect(page.getByText("Hello from Codex", { exact: true })).toBeHidden();
  await screen("draft");
  await page.getByRole("button", { name: /Forked from/ }).click();
  await expect(log).toContainText("Review the release checklist");
  await button("Stop sharing").click();
  await expect(log).toHaveCount(0);
  await expect(page.locator('[data-chat-card="stopped"]')).toBeVisible();
  await expect(page.getByText("Review this together", { exact: true })).toBeVisible();
  expect(snapshots.size).toBe(0);
  await screen("stopped");
  await button("Share a chat").click();
  await screen("channel-picker");
  await option.click();
  await expect(page.getByText("Whole chat, live")).toBeVisible();
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Back for review");
  await button("Send message").click();
  await expect.poll(() => shares.length).toBe(2);
  expect(shares[1]?.sessionId).toBe(shares[0]?.sessionId);
  expect(shares[1]?.id).not.toBe(shares[0]?.id);
  const post = page.getByRole("article").filter({ hasText: "Back for review" });
  await post.hover();
  await post.getByRole("button", { name: "Reply in thread" }).click();
  await button("Create shared chat").click();
  const dialog = page.getByRole("dialog", { name: "Create shared chat" });
  await expect(dialog.getByLabel("Thread context")).toHaveValue(/Back for review/);
  await dialog.getByLabel("First message").fill("Write a migration plan");
  await screen("thread");
  await dialog.getByRole("button", { name: "Create shared chat" }).click();
  await expect.poll(() => shares.length).toBe(3);
  expect(shares[2]?.threadId).toBe(shares[1]?.messageId);
  expect(shares[2]?.sessionId).not.toBe(shares[1]?.sessionId);
  await expect(button("Shared in #release")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Message / })).toHaveValue(
    /Back for review[\s\S]+Write a migration plan/,
  );
  await expect.poll(() => snapshots.get(shares[2]?.id ?? "")?.turns).toEqual([]);
});
