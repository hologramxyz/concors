import { mkdtemp, readFile, rm } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";

/** Where review screenshots go, besides the test's own output. */
const SHOTS = process.env["CONCORS_BOT_SHOTS"] ?? join(tmpdir(), "pw-bots-shots");

async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

/** Bots and their schedules outlive the workspaces the shared cleanup removes. */
async function forgetBots() {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "bot cleanup", version: "0.0.0" },
  });
  const off = connection.subscribeWorkspace(() => undefined);
  try {
    await connection.connect();
    await expect.poll(() => connection.workspace).not.toBeNull();
    const listed = await connection.requestBot({ kind: "list" }, crypto.randomUUID());
    if (listed.outcome.status !== "ok") throw new Error(listed.outcome.message);
    const sessions = new Set<string>();
    for (const bot of listed.outcome.bots) {
      if (bot.supervisor) continue;
      if (bot.sessionId) sessions.add(bot.sessionId);
      await connection.requestBot(
        { kind: "delete", botId: bot.id, expectedRevision: bot.revision },
        crypto.randomUUID(),
      );
    }
    const schedules = await connection.requestSchedule({ kind: "list" }, crypto.randomUUID());
    if (schedules.outcome.status === "ok")
      for (const schedule of schedules.outcome.schedules)
        if (schedule.sessionId && sessions.has(schedule.sessionId))
          await connection.requestSchedule(
            { kind: "delete", id: schedule.id, expectedRevision: schedule.revision },
            crypto.randomUUID(),
          );
  } finally {
    off();
    connection.disconnect();
  }
}

test("a bot is made in one step, sets itself up in its chat, and lives under its workspace", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-bots-ui-"));
  try {
    await signedIn(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    const marketing = join(directory, "marketing");
    mkdirSync(marketing);
    mkdirSync(join(directory, "site"));
    await seedProject(page, "Concors site", join(directory, "site"));
    await seedProject(page, "Marketing", marketing);
    // The workspace seeded last is the one on screen.
    await expect(page.getByRole("button", { name: "Marketing", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );

    // New tab options offer Bot next to today's choices.
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "Bot", exact: true }).click();
    const dialog = page.getByRole("dialog").filter({ hasText: "What should it own?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("radio", { name: "SEO writer", exact: true }).click();
    await dialog
      .getByRole("textbox", { name: "What should it own?" })
      .fill("Grow search traffic for concors.dev. Find our weakest page every week and fix it.");
    await expect(dialog.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(
      "Search Guy",
    );
    await expect(dialog.getByRole("combobox", { name: "Lives in", exact: true })).toHaveText(
      "Marketing",
    );
    await expect(dialog.getByRole("combobox", { name: "Runs with", exact: true })).toContainText(
      "Codex",
    );
    await expect(dialog).not.toContainText("·");
    await page.mouse.move(0, 0);
    // Let the chosen chip finish easing into its colour.
    await page.waitForTimeout(400);
    await shot(page, "5d-new-bot");

    await dialog.getByRole("button", { name: "Create bot", exact: true }).click();
    await expect(dialog).not.toBeVisible();

    // Its chat opens with its job as the first message, and it asks for what it needs.
    const log = page.getByRole("log");
    await expect(log).toContainText("Grow search traffic for concors.dev.");
    const access = page.getByRole("article", { name: "Access request" });
    await expect(access).toContainText("Access: see and steer Concors site and Marketing");
    await expect(access).toContainText("So I can read the site code and open fixes.");
    await expect(page.getByText("Publish fixes without asking you?").first()).toBeVisible();
    const tabs = page.getByRole("tablist", { name: "Search Guy views" });
    await expect(tabs.getByRole("tab")).toHaveText(["Chat", "Job", "Memory", "Runs"]);
    // The sidebar lists it under its home workspace, with its picture.
    const row = page.locator("[data-sidebar-row]", { hasText: "Search Guy" });
    await expect(row.locator("[data-bot-character]")).toBeVisible();
    await expect(page.getByRole("list", { name: "Marketing tabs" })).toContainText("Search Guy");
    await shot(page, "5e-bot-setup");

    // Allowing sets what it can reach.
    await access.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(
      page.getByText("Search Guy can now see and steer Concors site and Marketing."),
    ).toBeVisible();
    // Its decision is the ordinary question card, recommended option first.
    await page.getByRole("radio", { name: /^Ask me first \(recommended\)/ }).click();
    await page.getByRole("button", { name: "Submit answer", exact: true }).click();
    await expect(log).toContainText("Saved my job to bots/search-guy.md");
    await shot(page, "5e-bot-setup-answered");

    // Job and Memory are files in its home workspace.
    await tabs.getByRole("tab", { name: "Job" }).click();
    await expect(page.locator("[data-file-path]")).toHaveText("bots/search-guy.md");
    await expect(page.getByText("Grow search traffic for concors.dev.").last()).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Speaks up", exact: true })).toHaveText("Low");
    await shot(page, "5f-bot-job");
    expect(await readFile(join(marketing, "bots/search-guy.md"), "utf8")).toContain("## Job");
    await tabs.getByRole("tab", { name: "Memory" }).click();
    await expect(page.locator("[data-file-path]")).toHaveText("bots/search-guy.memory.md");
    await shot(page, "5g-bot-memory");

    // Runs: the schedule it made, and who started each run.
    await tabs.getByRole("tab", { name: "Runs" }).click();
    await expect(page.getByText("Weekly search check", { exact: true })).toBeVisible();
    await expect(page.getByText("Created by agent", { exact: true })).toBeVisible();
    await expect(page.locator('[data-bot-run="you"]')).toHaveCount(1);
    await shot(page, "5h-bot-runs");
    await tabs.getByRole("tab", { name: "Chat" }).click();
    await expect(log).toBeVisible();
  } finally {
    await forgetBots();
    await rm(directory, { recursive: true, force: true });
  }
});
