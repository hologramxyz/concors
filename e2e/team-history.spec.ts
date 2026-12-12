import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, signedIn, test } from "./signed-in";
import { seedProject } from "./support/projects";

test("a room keeps loaded history across polls and lets the requester retry a failed merge claim", async ({
  page,
}) => {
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
    const attempts: string[] = [];
    await page.route("**/api/v1/team/**", (route) => {
      if (route.request().method() === "OPTIONS") return route.fallback();
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/actions/" + actionId)) {
        attempts.push(route.request().postDataJSON().state);
        if (attempts.length === 1)
          return route.fulfill({ status: 503, json: { message: "Try again" } });
        return route.fulfill({ json: { id: actionId, operation } });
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
                status: "pending",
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
    const channel = page.getByRole("button", { name: "shipping", exact: true });
    await expect(channel).toBeVisible();
    await seedProject(page, "App", directory);
    project = await page
      .locator("button[data-workspace-id]")
      .first()
      .getAttribute("data-workspace-id");
    await channel.click();
    const log = page.getByRole("log", { name: "Conversation" });
    await log.getByRole("button", { name: "Load earlier messages" }).click();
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
    await expect(log.locator("[data-team-action]")).toContainText("Done");
    expect(attempts).toEqual(["manual", "manual", "done"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
