import { test, expect } from "./signed-in.ts";
import { mockMessage, openMockTeam, openRoom } from "./support/mock-team.ts";

const me = { userId: "e2e-user" };
const sam = { userId: "sam" };
const scout = { botId: "scout" };

test("a channel says it is loading, not empty, until its history is there", async ({ page }) => {
  await openMockTeam(page, { design: [mockMessage("m1", sam, "Any updates?", 20)], scout: [] });
  let answer: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/rooms/design", async (route) => {
    await held;
    await route.fallback();
  });
  await openRoom(page, "design");
  const log = page.getByRole("log", { name: "Conversation" });
  await expect(log.getByText("Loading conversation")).toBeAttached();
  await expect(log.getByText("This is the start of #design")).toHaveCount(0);
  answer?.();
  await expect(log.getByText("Any updates?")).toBeVisible();
  await expect(log.getByText("Loading conversation")).toHaveCount(0);
});

test("New stands over what was unread on opening, not over what arrives in view", async ({
  page,
}) => {
  const design = [mockMessage("m1", sam, "Any updates?", 20)];
  const readAt = (minutes: number) =>
    page.addInitScript((ago) => {
      const at = new Date(Date.now() - ago * 60_000).toISOString();
      localStorage.setItem("concors:team-seen:e2e-user", JSON.stringify({ design: at }));
    }, minutes);
  await readAt(1);
  await openMockTeam(page, { design, scout: [] });
  await openRoom(page, "design");
  const log = page.getByRole("log", { name: "Conversation" });
  const line = log.getByText("New", { exact: true });
  await expect(log.getByText("Any updates?")).toBeVisible();
  design.push(mockMessage("m2", me, "What is left?", 0));
  await expect(log.getByText("What is left?")).toBeVisible();
  design.push(mockMessage("m3", scout, "Two reviews.", 0));
  await expect(log.getByText("Two reviews.")).toBeVisible();
  await expect(line).toHaveCount(0);

  await readAt(10);
  design.splice(1, 2, mockMessage("m4", sam, "Still open?", 5));
  await page.reload();
  await openRoom(page, "design");
  await expect(line).toBeVisible();
  design.push(mockMessage("m5", scout, "One left.", 0));
  await expect(log.getByText("One left.")).toBeVisible();
  await expect(line).toHaveCount(1);
});
