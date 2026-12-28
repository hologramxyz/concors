import { mockMessage, openMockTeam, openRoom } from "./support/mock-team.ts";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, signedIn, test } from "./signed-in";
import { seedProject } from "./support/projects";

test("a room keeps loaded history and retries a merge claim and its final report separately", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "team-merge-"));
  try {
    // The daemon uses its in-process GitHub fixture for this repository.
    execFileSync("git", ["init", "--quiet", directory]);
    execFileSync("git", [
      "-C",
      directory,
      "remote",
      "add",
      "origin",
      "https://github.com/hologram/team-merge.git",
    ]);
    await signedIn(page, "Pilot", undefined, { teamPilot: true });
    const team = crypto.randomUUID(),
      room = crypto.randomUUID(),
      actionId = crypto.randomUUID();
    const operation = { kind: "merge_pr", repository: "hologram/team-merge", number: 42 };
    const messages = ["Older", "At the boundary", "Merge request", "New arrival"].map(
      (text, i) => ({
        id: crypto.randomUUID(),
        text,
        userId: "e2e-user",
        botId: null,
        createdAt: new Date(1700000000000 + i * 60000).toISOString(),
        cards: i === 2 ? [{ kind: "action", id: actionId }] : [],
      }),
    );
    let project: string | null = null;
    let arrived = false;
    let status = "pending";
    let canReport = false;
    const attempts: string[] = [];
    await page.route("**/api/v1/team/**", (route) => {
      if (route.request().method() === "OPTIONS") return route.fallback();
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/actions/" + actionId)) {
        const { state } = route.request().postDataJSON();
        attempts.push(state);
        if (attempts.length === 1 || (state === "done" && !canReport))
          return route.fulfill({ status: 503, json: { message: "Try again" } });
        status = state === "manual" ? "claimed" : state;
        return route.fulfill({
          json: { id: actionId, operation, userId: "e2e-user", teamId: team },
        });
      }
      if (url.pathname.endsWith("/rooms/" + room)) {
        const history = url.searchParams.has("before");
        const start = arrived ? 2 : 1;
        return route.fulfill({
          json: {
            messages: history ? messages.slice(0, 1) : messages.slice(start, start + 2),
            before: history ? null : messages[start]?.id,
            turns: [],
            actions: [
              {
                id: actionId,
                turnId: "turn",
                machine: "local",
                project,
                operation,
                status,
              },
            ],
          },
        });
      }
      if (url.pathname.endsWith("/" + team))
        return route.fulfill({
          json: {
            members: [{ id: "e2e-user", name: "Pilot" }],
            rooms: [
              { id: room, name: "shipping", kind: "channel", people: ["e2e-user"], bots: [] },
            ],
            bots: [],
            tasks: [],
            artifacts: [],
            pulls: [],
          },
        });
      return route.fulfill({
        json: {
          teams: [{ id: team, name: "Studio", owner: "e2e-user" }],
          models: [],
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
    const channel = page.getByRole("button", { name: "shipping", exact: true });
    await expect(channel).toBeVisible();
    await seedProject(page, "App", directory);
    project = await page
      .locator("button[data-workspace-id]")
      .first()
      .getAttribute("data-workspace-id");
    await channel.click();
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(log.getByRole("button", { name: /Load (earlier|newer) messages/ })).toHaveCount(0);
    await expect(log.getByText("Older", { exact: true })).toBeVisible();
    arrived = true;
    await expect(log.getByText("New arrival")).toBeVisible({ timeout: 10000 });
    await expect(log.getByText("At the boundary")).toBeVisible();
    await expect(log.locator("[data-team-message]")).toHaveCount(4);

    const confirm = log.getByRole("button", { name: "Confirm merge" });
    const dialog = page.getByRole("dialog", { name: "Merge pull request #42?" });
    await confirm.click();
    await expect(dialog).toContainText("42".padStart(40, "0"));
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(attempts).toEqual([]);
    await confirm.click();
    await dialog.getByRole("button", { name: "Squash and merge" }).click();
    await expect(log).toContainText("Couldn’t finish");
    expect(attempts).toEqual(["manual"]);
    await confirm.click();
    await dialog.getByRole("radio", { name: /Rebase and merge/ }).check();
    await dialog.getByRole("button", { name: "Rebase and merge" }).click();
    const card = log.locator("[data-team-action]");
    await expect(card).toContainText(/Done.*Waiting to sync/);
    await expect(confirm).toHaveCount(0);
    await expect.poll(() => attempts.slice(0, 3)).toEqual(["manual", "manual", "done"]);
    expect(status).toBe("claimed");

    // Reopening the app while the API is unavailable must not replay a successful merge.
    await page.reload();
    await channel.click();
    await expect(card).toContainText(/Done.*Waiting to sync/);
    await expect(confirm).toHaveCount(0);
    canReport = true;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => status, { timeout: 15000 }).toBe("done");
    await expect(card).toContainText("Done");
    await expect(card).not.toContainText("Waiting to sync");
    expect(attempts.slice(3).every((state) => state === "done")).toBe(true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a channel pages on scroll, keeps the visible row and stops at a failed request", async ({
  page,
}) => {
  const older = crypto.randomUUID(),
    oldest = crypto.randomUUID();
  const rows = Array.from({ length: 60 }, (_, i) =>
    mockMessage(
      "row-" + i,
      { userId: "sam" },
      "Channel message " + i + "\nA second line\nAnd a third",
      60 - i,
    ),
  );
  await openMockTeam(page, { design: rows.slice(40), scout: [] });
  const requests: string[] = [];
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route("**/rooms/design*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const before = new URL(route.request().url()).searchParams.get("before");
    if (before) {
      requests.push(before);
      if (before === older) await pending;
      else if (requests.length === 2)
        return route.fulfill({ status: 400, json: { message: "Try again" } });
    }
    const start = before === older ? 20 : before === oldest ? 0 : 40;
    return route.fulfill({
      json: {
        messages: rows.slice(start, start + 20),
        before: start === 40 ? older : start === 20 ? oldest : null,
        reactions: [],
        turns: [],
        actions: [],
      },
    });
  });
  await openRoom(page, "design");
  const log = page.getByRole("log", { name: "Conversation" });
  await expect(log.locator('[data-team-message="row-59"]')).toBeInViewport();
  await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(requests).toEqual([]);
  await log.hover();
  await page.mouse.wheel(0, -5000);
  await expect(log.getByText("Loading earlier messages…")).toBeVisible();
  await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBe(0);
  const row = log.locator('[data-team-message="row-40"]');
  const top = () => row.evaluate((el) => el.getBoundingClientRect().top);
  const start = await top();
  await page.mouse.wheel(0, -100);
  resume();
  await expect(log.locator("[data-team-message]")).toHaveCount(40);
  await expect.poll(async () => Math.abs((await top()) - start)).toBeLessThan(2);
  expect(requests).toEqual([older]);
  await log.press("Home");
  const retry = page.getByRole("button", { name: "Retry loading messages" });
  await expect(retry).toBeVisible();
  await page.mouse.wheel(0, -100);
  expect(requests).toEqual([older, oldest]);
  await retry.click();
  await expect(log.locator("[data-team-message]")).toHaveCount(60);
  await expect(retry).toHaveCount(0);
  expect(requests).toEqual([older, oldest, oldest]);
});
