import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { DaemonConnection } from "../packages/daemon-client/src/index.ts";
import { test, expect } from "./signed-in.ts";
import {
  TeamMachine,
  TONG,
  act,
  addProject,
  chatIn,
  guest,
  openChat,
  shoot,
  say,
} from "./support/team-machine.ts";

/*
 * Pages, tables and the chats that make them, on a machine three people share (docs/pages.md,
 * docs/artifacts.md, docs/sharing.md "Member panel"): Tong owns it, Simone may steer the
 * workspace, Dashk may watch it. An agent writes a page and a table; people read and edit them
 * one at a time, and each teammate's panel lists only the chats the machine lets you see.
 */

const SHOTS = process.env["CONCORS_E2E_SHOTS"] ?? "/dev/shm/pw-team-shots";
const machine = new TeamMachine();

test.beforeAll(async () => {
  await machine.start();
  await mkdir(SHOTS, { recursive: true });
});
test.afterAll(() => machine.stop());

/** Opens one of a chat's artifacts beside it, from the chat's card. */
async function openBeside(page: Page, path: string) {
  const card = page.getByRole("region", { name: "Made in this chat" });
  await card.locator(`[data-chat-artifact="${path}"]`).click();
  const beside = page.locator(`[data-artifact-beside="${path}"]`);
  await expect(beside).toBeVisible();
  return beside;
}

async function fileOp(connection: DaemonConnection, projectId: string, operation: object) {
  return connection.requestFile(
    { projectId, epoch: connection.workspace?.epoch ?? "", ...operation } as never,
    randomUUID(),
  );
}

test("pages and tables: written by a chat, edited one person at a time, and Watch only reads", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(180_000);
  const tong = await machine.connect();
  const folder = join(machine.directory, "pages");
  await mkdir(folder, { recursive: true });
  const projectId = await addProject(tong, folder, "Concors site");
  const planner = await chatIn(tong, projectId, "Write the plan");
  await say(tong, planner, "write-page plan.md :: # Launch plan\\n\\nShip pages first.");
  await say(tong, planner, "write-page budget.csv :: item,cost\\nDomain,12\\nHosting,40\\nAds,5");

  const simone = await machine.person(
    browser,
    guest("u-simone", "Simone", [{ p: projectId, r: "steer" }]),
    { projectId },
  );
  const dashk = await machine.person(
    browser,
    guest("u-dashk", "Dashk", [{ p: projectId, r: "watch" }]),
    { projectId },
  );
  const owner = await machine.person(browser, TONG, { projectId });

  // The chat keeps what it made in view: the page and the table, newest first.
  await openChat(owner.page, "Write the plan");
  const card = owner.page.getByRole("region", { name: "Made in this chat" });
  await expect(card.locator("[data-chat-artifact]")).toHaveText([/budget\.csv/, /plan\.md/]);
  await shoot(owner.page, SHOTS, "pages-1-chat-card");

  // Tong opens the page beside the chat and starts editing it.
  const tongPage = await openBeside(owner.page, "plan.md");
  await expect(tongPage.locator('[data-page="markdown"]')).toContainText("Ship pages first.");
  await tongPage.locator('[data-page="markdown"]').click();
  const source = tongPage.locator(".cm-content");
  await expect(source).toBeVisible();

  // Simone sees who is editing, reads along, and cannot edit meanwhile.
  await openChat(simone.page, "Write the plan");
  const simonePage = await openBeside(simone.page, "plan.md");
  await expect(simonePage.locator('[data-page-editor="u-tong"]')).toContainText(
    "Tong is editing this page",
  );
  await expect(simone.page.getByRole("region", { name: "Made in this chat" })).toContainText(
    "Tong is editing",
  );
  await simonePage.locator('[data-page="markdown"]').click();
  await expect(simonePage.locator(".cm-content")).toHaveCount(0);
  await shoot(simone.page, SHOTS, "pages-2-someone-editing");

  // Tong types; the agent writes the page meanwhile. Tong's draft is kept and the chat is named;
  // Simone, who is only reading, follows the disk.
  await source.click();
  await owner.page.keyboard.press("ControlOrMeta+End");
  await owner.page.keyboard.type("\nTong's note.");
  await say(
    tong,
    planner,
    "write-page plan.md :: # Launch plan\\n\\nShip pages first.\\n\\nThen tables.",
  );
  await expect(
    tongPage.getByText("Write the plan changed this page while you were editing."),
  ).toBeVisible();
  await expect(tongPage.locator(".cm-content")).toContainText("Tong's note.");
  await expect(simonePage.locator('[data-page="markdown"]')).toContainText("Then tables.");
  await shoot(owner.page, SHOTS, "pages-3-changed-on-disk");

  // Tong is done: the page is free again. Simone edits the table, sorted by cost.
  await tongPage.getByRole("button", { name: "Compare with disk" }).click();
  owner.page.once("dialog", (dialog) => void dialog.accept());
  await tongPage.getByRole("button", { name: "Use disk version" }).click();
  await tongPage.getByRole("button", { name: "Done" }).click();
  await expect(simonePage.locator("[data-page-editor]")).toHaveCount(0);

  const simoneTable = await openBeside(simone.page, "budget.csv");
  const table = simoneTable.getByRole("table", { name: "budget.csv" });
  await table.getByRole("button", { name: "Sort by cost" }).click();
  await expect(table.locator("tbody tr").first()).toContainText("Ads");
  await table.getByRole("button", { name: /^Edit cost, row \d+: 12$/ }).click();
  const cell = table.getByRole("textbox");
  await cell.fill("15");
  await cell.press("Enter");
  await expect
    .poll(() => readFile(join(folder, "budget.csv"), "utf8"))
    .toBe("item,cost\nDomain,15\nHosting,40\nAds,5\n");
  await shoot(simone.page, SHOTS, "pages-4-table-edited");

  // Dashk may only watch: the table and page read only, with who to ask.
  await openChat(dashk.page, "Write the plan");
  const dashkTable = await openBeside(dashk.page, "budget.csv");
  await expect(dashkTable.getByText("Domain")).toBeVisible();
  await expect(dashkTable.getByRole("button", { name: /^Edit cost/ })).toHaveCount(0);
  await expect(dashkTable.getByRole("status")).toContainText(
    "You can read this page. Ask Tong for Steer to edit it.",
  );
  await shoot(dashk.page, SHOTS, "pages-5-watch-reads");
  await dashkTable.getByRole("button", { name: "View source" }).click();
  await expect(dashkTable.locator(".cm-content")).toHaveAttribute("contenteditable", "false");
  await expect(dashkTable.getByText(/to save/)).toHaveCount(0);

  // And the machine refuses Dashk whatever the app shows: no claim, no save.
  const dashkSocket = await machine.connect(
    guest("u-dashk", "Dashk", [{ p: projectId, r: "watch" }]),
  );
  const read = await fileOp(dashkSocket, projectId, { kind: "read", path: "budget.csv" });
  if (read.outcome.status !== "read") throw new Error("Dashk could not read the table");
  expect(
    (await fileOp(dashkSocket, projectId, { kind: "editing", path: "budget.csv", editing: true }))
      .outcome.status,
  ).toBe("error");
  expect(
    (
      await fileOp(dashkSocket, projectId, {
        kind: "write",
        path: "budget.csv",
        content: "item,cost\nFree,0\n",
        expectedRevision: read.outcome.file.revision,
      })
    ).outcome.status,
  ).toBe("error");
  expect(await readFile(join(folder, "budget.csv"), "utf8")).toContain("Domain,15");

  dashkSocket.disconnect();
  tong.disconnect();
  for (const each of [simone, dashk, owner]) await each.context.close();
});

test("View source stays read-only when a teammate stops editing", async ({
  browser,
  page: _cleanup,
}) => {
  const tong = await machine.connect();
  const folder = join(machine.directory, "read-source");
  await mkdir(folder, { recursive: true });
  const projectId = await addProject(tong, folder, "Read source");
  const chat = await chatIn(tong, projectId, "Write a page");
  await say(tong, chat, "write-page plan.md :: # Launch plan");
  const simone = await machine.person(
    browser,
    guest("u-simone", "Simone", [{ p: projectId, r: "steer" }]),
    { projectId },
  );
  const owner = await machine.person(browser, TONG, { projectId });
  try {
    await openChat(simone.page, "Write a page");
    const simonePage = await openBeside(simone.page, "plan.md");
    await simonePage.getByRole("button", { name: "Edit source" }).click();

    await openChat(owner.page, "Write a page");
    const ownerPage = await openBeside(owner.page, "plan.md");
    await expect(ownerPage.getByText("Simone is editing this page.")).toBeVisible();
    await ownerPage.getByRole("button", { name: "View source" }).click();
    const source = ownerPage.locator(".cm-content");
    await expect(source).toHaveAttribute("contenteditable", "false");

    await simonePage.getByRole("button", { name: "Done" }).click();
    await expect(ownerPage.getByText("Simone is editing this page.")).toHaveCount(0);
    await expect(source).toHaveAttribute("contenteditable", "false");
    await expect(simonePage.getByRole("button", { name: "Edit source" })).toBeVisible();

    await ownerPage.getByRole("button", { name: "Done" }).click();
    await ownerPage.getByRole("button", { name: "Edit source" }).click();
    await expect(source).toHaveAttribute("contenteditable", "true");
    await expect(simonePage.getByText("Tong is editing this page.")).toBeVisible();
  } finally {
    tong.disconnect();
    await Promise.all([simone.context.close(), owner.context.close()]);
  }
});

test("Artifacts says which chat made a file and opens it beside that chat; a teammate's panel lists only chats you may see", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(150_000);
  const tong = await machine.connect();
  const folder = join(machine.directory, "artifacts");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "notes.md"), "# Notes\n");
  // A repository, so the machine counts the files each chat changed.
  execFileSync("git", ["init", "-q"], { cwd: folder });
  const projectId = await addProject(tong, folder, "Docs site");
  const other = join(machine.directory, "other");
  await mkdir(other, { recursive: true });
  const otherId = await addProject(tong, other, "Roadmap");
  const writer = await chatIn(tong, projectId, "Write the notes");
  await say(tong, writer, "write-page notes.md :: # Notes\\n\\nHello team.");
  await chatIn(tong, projectId, "Pricing page fix");
  const secret = await chatIn(tong, projectId, "Salary notes");
  expect(
    (await act(tong, { kind: "privacy", sessionId: secret, onlyMe: true })).outcome.status,
  ).toBe("ok");
  await chatIn(tong, otherId, "Private roadmap");
  const version = tong.workspace?.projects.find((p) => p.id === projectId)?.version ?? 0;
  await tong.executeWorkspace({
    type: "workspace.command",
    commandId: randomUUID(),
    epoch: tong.workspace?.epoch ?? "",
    operation: {
      kind: "artifact.pin",
      projectId,
      expectedVersion: version,
      pin: { id: randomUUID(), kind: "file", path: "notes.md" },
    },
  });

  const dashk = await machine.person(
    browser,
    guest("u-dashk", "Dashk", [{ p: projectId, r: "watch" }]),
    { projectId },
  );
  const owner = await machine.person(browser, TONG, { projectId });

  // Artifacts names the chat that wrote the file, and opens it beside that chat.
  const artifacts = owner.page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("region", { name: "Artifacts" });
  const pinned = artifacts.getByRole("button", { name: "Open file: notes.md" });
  await expect(pinned).toHaveAttribute("aria-description", "From Write the notes");
  await pinned.hover();
  await expect(owner.page.getByRole("tooltip")).toContainText("From Write the notes");
  await shoot(owner.page, SHOTS, "artifacts-1-from-chat");
  await pinned.click();
  const beside = owner.page.locator('[data-artifact-beside="notes.md"]');
  await expect(beside).toBeVisible();
  await expect(beside.locator('[data-page="markdown"]')).toContainText("Hello team.");
  await expect(owner.page.getByRole("log", { name: "Chat timeline" }).first()).toBeVisible();
  await shoot(owner.page, SHOTS, "artifacts-2-beside-chat");
  await beside.getByRole("button", { name: "Close notes.md" }).click();
  await expect(beside).toHaveCount(0);

  // Dashk opens Tong's panel from his avatar: Tong's role, and his chats Dashk may see. Never the
  // Only me chat, nor a chat in a workspace not shared with Dashk.
  await openChat(dashk.page, "Pricing page fix");
  await dashk.page.locator('[data-member="u-tong"]').click();
  const panel = dashk.page.getByRole("menu");
  await expect(panel).toContainText("Owns this machine");
  await expect(panel.locator("[data-member-chat]")).toHaveCount(2);
  await expect(panel).toContainText("Pricing page fix");
  await expect(panel).toContainText("Write the notes");
  await expect(panel).toContainText("1 file");
  await expect(panel).not.toContainText("Salary notes");
  await expect(panel).not.toContainText("Private roadmap");
  await shoot(dashk.page, SHOTS, "member-1-panel");
  await panel.getByRole("menuitem", { name: /Write the notes/ }).click();
  await expect(
    dashk.page.getByRole("log", { name: "Chat timeline" }).filter({ hasText: "Wrote notes.md." }),
  ).toBeVisible();
  await expect(
    dashk.page.getByText("You can watch this chat.", { exact: false }).filter({ visible: true }),
  ).toHaveCount(1);

  // Tong sees Dashk in his header, with Dashk's role.
  await openChat(owner.page, "Pricing page fix");
  await owner.page.locator('[data-member="u-dashk"]').click();
  const dashkPanel = owner.page.getByRole("menu");
  await expect(dashkPanel).toContainText("Watch on Docs site");
  await expect(dashkPanel).toContainText("No chats of theirs that you can see here.");
  await shoot(owner.page, SHOTS, "member-2-watcher-panel");

  tong.disconnect();
  for (const each of [dashk, owner]) await each.context.close();
});
