import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

// These three transitions wait for Git subprocesses and a fresh worktree snapshot.
const gitWait = { timeout: 20_000 };

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

test("changes beside a chat are read, commented on, committed and pushed", async ({ page }) => {
  const root = await mkdtemp(join(tmpdir(), "concors-changes-"));
  const directory = join(root, "work");
  const remote = join(root, "remote.git");
  git(root, "init", "--bare", "-b", "main", remote);
  git(root, "init", "-b", "main", directory);
  git(directory, "config", "user.email", "test@example.test");
  git(directory, "config", "user.name", "Test");
  await writeFile(join(directory, "money.ts"), "export const cents = 100;\n");
  git(directory, "add", ".");
  git(directory, "commit", "-m", "Start");
  git(directory, "remote", "add", "origin", remote);
  git(directory, "push", "-u", "origin", "main");
  git(directory, "checkout", "-b", "checkout-copy");
  await writeFile(join(directory, "money.ts"), "export const cents = 2500;\n");
  await writeFile(join(directory, "tax.ts"), "export const rate = 0.2;\n");
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Storefront", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await composer.fill("Say hello");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("Hello from");

    // Before the pane is opened, the header names the branch and the button says how much changed.
    await expect(page.locator("[data-chat-branch]")).toHaveText("checkout-copy", gitWait);
    const toggle = page.getByRole("button", { name: "Changes", exact: true });
    await expect(toggle.locator("[data-change-size]")).toHaveText("+2−1");
    await expect(toggle).toHaveAttribute("aria-description", "2 files changed, 2 added, 1 removed");
    if (process.env.CONCORS_SCREENS) {
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.screenshot({ path: `screens/chat-header-${scheme}.png` });
      }
      await page.emulateMedia({ colorScheme: "light" });
    }

    await toggle.click();
    const panel = page.getByRole("complementary", { name: "Changes" });
    await expect(panel.getByRole("radio", { name: /Uncommitted 2/ })).toBeChecked();
    await expect(panel.getByRole("group", { name: "Changes to money.ts" })).toContainText(
      "export const cents = 2500;",
    );
    await expect(panel.getByRole("group", { name: "Changes to tax.ts" })).toBeVisible();

    // A comment is a draft until it is sent, and goes to the chat as one message.
    await panel
      .getByRole("group", { name: "Changes to money.ts" })
      .getByRole("button", { name: "Comment on line 1" })
      .last()
      .click();
    await panel.getByRole("textbox", { name: "Comment" }).fill("Keep this at 100");
    await panel.getByRole("button", { name: "Add comment" }).click();
    await page.screenshot({ path: test.info().outputPath("changes-comment.png") });
    // The Bots launcher floats over the page's bottom right corner: the footer ends before it.
    const send = await panel.getByRole("button", { name: "Send to chat" }).boundingBox();
    const launcher = await page.getByRole("button", { name: /^Bots(: |$)/ }).boundingBox();
    if (!send || !launcher) throw new Error("Missing Send to chat or the Bots launcher");
    expect(send.x + send.width).toBeLessThanOrEqual(launcher.x);
    // Quieter while comments wait, Commit still works and says what pressing it leaves.
    const commit = page.getByRole("button", { name: "Commit", exact: true });
    await expect(commit).toBeEnabled();
    await commit.hover();
    await expect(page.getByRole("tooltip")).toContainText("Comments stay as drafts");
    // A phone-wide window with the sidebar open shows part of the pane, at its 320px floor. Which
    // part depends on what was last focused, so the footer ends above the launcher, not beside it.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(async () => {
        const narrow = await panel.getByRole("button", { name: "Send to chat" }).boundingBox();
        const bots = await page.getByRole("button", { name: /^Bots(: |$)/ }).boundingBox();
        return narrow && bots ? narrow.y + narrow.height <= bots.y : false;
      })
      .toBe(true);
    // The pane covers the chat there, and the launcher over it still takes its own presses.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const bots = [...document.querySelectorAll("button")].find((button) =>
            /^Bots(: |$)/.test(button.getAttribute("aria-label") ?? ""),
          );
          if (!bots) return false;
          const box = bots.getBoundingClientRect();
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return bots.contains(hit);
        }),
      )
      .toBe(true);
    await page.setViewportSize({ width: 1360, height: 850 });
    await panel.getByRole("button", { name: "Send to chat" }).click();
    await expect(page.getByRole("log")).toContainText("Keep this at 100");
    await expect(panel.getByRole("button", { name: "Send to chat" })).toHaveCount(0);

    // The next step is in the pane's header row, outside the panel itself.
    await page.getByRole("button", { name: "Commit", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Commit 2 files")).toBeVisible();
    await dialog.getByLabel("Message").fill("Raise the price");
    await dialog.getByRole("button", { name: "Commit", exact: true }).click();
    await expect(page.getByRole("button", { name: "Push", exact: true })).toBeVisible(gitWait);
    expect(git(directory, "log", "-1", "--format=%s")).toBe("Raise the price");
    expect(git(directory, "status", "--porcelain")).toBe("");
    // The size is the branch's whole change, so committing it leaves it in view.
    await expect(toggle.locator("[data-change-size]")).toHaveText("+2−1");
    await toggle.hover();
    await expect(page.getByRole("tooltip")).toContainText("2 files changed, 2 added, 1 removed");
    await expect(panel.getByRole("radio", { name: "Branch" })).toBeChecked();
    await expect(panel.getByRole("group", { name: "Changes to tax.ts" })).toBeVisible();

    await page.getByRole("button", { name: "Push", exact: true }).click();
    await expect(page.getByRole("button", { name: "Push", exact: true })).toHaveCount(0);
    expect(git(remote, "log", "-1", "--format=%s", "checkout-copy")).toBe("Raise the price");
    await page.screenshot({ path: test.info().outputPath("changes-pushed.png") });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a chosen rename is committed with its old name's removal", async ({ page }) => {
  const root = await mkdtemp(join(tmpdir(), "concors-changes-"));
  const directory = join(root, "work");
  git(root, "init", "-b", "main", directory);
  git(directory, "config", "user.email", "test@example.test");
  git(directory, "config", "user.name", "Test");
  await writeFile(join(directory, "money.ts"), "export const cents = 100;\n");
  git(directory, "add", ".");
  git(directory, "commit", "-m", "Start");
  // Renamed with Git itself, so the old name is in neither the folder nor the index.
  git(directory, "mv", "money.ts", "cash.ts");
  await writeFile(join(directory, "tax.ts"), "export const rate = 0.2;\n");
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Storefront", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("Say hello");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("Hello from");

    await page.getByRole("button", { name: "Changes", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Changes" });
    await expect(panel.getByRole("radio", { name: /Uncommitted/ })).toBeChecked();
    await expect(panel.getByRole("button", { name: /^cash\.ts .* Renamed$/ })).toBeVisible(gitWait);
    await page.getByRole("button", { name: "Commit", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("tax.ts").uncheck();
    await expect(dialog.getByText("Commit 1 file")).toBeVisible();
    await dialog.getByLabel("Message").fill("Rename money");
    await dialog.getByRole("button", { name: "Commit", exact: true }).click();
    await expect(panel.getByRole("radio", { name: /Uncommitted 1/ })).toBeChecked();

    expect(git(directory, "log", "-1", "--format=%s")).toBe("Rename money");
    expect(git(directory, "ls-tree", "--name-only", "HEAD")).toBe("cash.ts");
    expect(git(directory, "status", "--porcelain")).toBe("?? tax.ts");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the last row of a long list scrolls up clear of the Bots launcher", async ({ page }) => {
  const root = await mkdtemp(join(tmpdir(), "concors-changes-"));
  const directory = join(root, "work");
  git(root, "init", "-b", "main", directory);
  git(directory, "config", "user.email", "test@example.test");
  git(directory, "config", "user.name", "Test");
  await writeFile(join(directory, "start.ts"), "export const start = 1;\n");
  git(directory, "add", ".");
  git(directory, "commit", "-m", "Start");
  for (let index = 10; index < 42; index++)
    await writeFile(join(directory, `file-${index}.ts`), `export const value = ${index};\n`);
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Storefront", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("Say hello");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("Hello from");

    await page.getByRole("button", { name: "Changes", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Changes" });
    const last = panel.getByRole("button", { name: /^file-41\.ts / });
    // Beside the chat, then covering it in a window too narrow for both.
    for (const size of [
      { width: 1360, height: 850 },
      { width: 860, height: 700 },
    ]) {
      await page.setViewportSize(size);
      await last.scrollIntoViewIfNeeded();
      await panel.locator("[data-changes-scroll]").evaluate((list) => {
        list.scrollTop = list.scrollHeight;
      });
      await expect
        .poll(async () => {
          const row = await last.boundingBox();
          const bots = await page.getByRole("button", { name: /^Bots(: |$)/ }).boundingBox();
          return row && bots ? row.y + row.height <= bots.y : false;
        })
        .toBe(true);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
