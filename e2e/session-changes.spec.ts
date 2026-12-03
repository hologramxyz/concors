import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

/**
 * Each chat's own changes in a shared Git folder: the header counts them, Review changes lists
 * only them with their diffs, Commit and Open PR take exactly those files, and two chats changing
 * one file both see the same-file warning.
 */
const shots = process.env["CONCORS_CHANGES_SHOTS"];
async function shot(page: Page, name: string, target?: Locator) {
  const options = { animations: "disabled" as const };
  await (target ?? page).screenshot({ ...options, path: test.info().outputPath(`${name}.png`) });
  if (!shots) return;
  await (target ?? page).screenshot({ ...options, path: join(shots, `${name}.png`) });
  // The mockups are dark; the same moment in the dark theme, for comparing.
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await (target ?? page).screenshot({ ...options, path: join(shots, `${name}-dark.png`) });
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveClass(/dark/);
}

async function repository() {
  const directory = await mkdtemp(join(tmpdir(), "concors-changes-"));
  const remote = await mkdtemp(join(tmpdir(), "concors-changes-remote-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", directory, ...args], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.email", "e2e@example.com");
  git("config", "user.name", "E2E");
  await writeFile(join(directory, "README.md"), "# Site\n");
  git("add", ".");
  git("commit", "-q", "-m", "First");
  execFileSync("git", ["init", "-q", "--bare", remote]);
  // A GitHub remote whose pushes land in the local copy; the fixture GitHub opens the PR.
  git("remote", "add", "origin", "https://github.com/hologram/site-changes.git");
  git("config", `url.${remote}.insteadOf`, "https://github.com/hologram/site-changes.git");
  git("push", "-q", "origin", "main");
  git("remote", "set-head", "origin", "main");
  return { directory, remote, git };
}

async function newChat(page: Page, first: string) {
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
  await chooseProvider(page);
  const composer = page.getByRole("textbox", { name: "Message Codex" });
  await expect(composer).toBeEnabled();
  // The first message names the chat.
  await composer.fill(first);
  await composer.press("Enter");
  await expect(page.getByRole("log", { name: "Chat timeline" })).toContainText("Hello from Codex");
  await expect(page.getByRole("button", { name: "Interrupt agent" })).toBeHidden();
  return composer;
}

test("Review changes lists only this chat's files, commits them and opens a pull request", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const { directory, remote, git } = await repository();
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Concors site", directory);
    const composer = await newChat(page, "Pricing page fix");
    const header = page.locator("[data-pane-id] > header").filter({ hasText: "Pricing page fix" });

    await composer.fill("edit-files src/data/plans.ts src/components/PlanCard.astro");
    await composer.press("Enter");
    await expect(header).toContainText("2 files changed");
    // A file another tool changed in the folder is not this chat's.
    await writeFile(join(directory, "notes.md"), "mine\n");

    await header.getByRole("button", { name: "Review changes" }).click();
    const pane = page.getByRole("complementary", { name: "Review changes" });
    const list = pane.getByRole("list", { name: "Changed files" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(list).toContainText("src/data/plans.ts");
    await expect(list).not.toContainText("notes.md");
    await pane.getByRole("button", { name: "Show changes in src/data/plans.ts" }).click();
    await expect(pane).toContainText("+export const edited");
    await expect(pane.getByRole("textbox", { name: "Commit message" })).toHaveValue(
      "Pricing page fix",
    );
    await shot(page, "review-pane");

    await pane.getByRole("button", { name: "Commit", exact: true }).click();
    await expect(pane.getByRole("status", { name: "Review result" })).toContainText(
      "Committed 2 files to main.",
    );
    await expect(header).not.toContainText("files changed");
    expect(git("log", "-1", "--format=%s")).toBe("Pricing page fix");
    expect(git("show", "--name-only", "--format=", "HEAD").split("\n").sort()).toEqual([
      "src/components/PlanCard.astro",
      "src/data/plans.ts",
    ]);
    // Everything else in the folder is left as it was.
    expect(git("status", "--porcelain")).toBe("?? notes.md");
    await shot(page, "review-committed", pane);

    // Open PR from main: the commit is built behind the scenes on a new branch, and the folder
    // stays on main with the edit still in it.
    await composer.fill("edit-file src/components/YearlyBadge.astro");
    await composer.press("Enter");
    await expect(header).toContainText("1 file changed");
    await expect(list).toContainText("YearlyBadge.astro");
    // The last commit's result gives way to the new changes.
    await expect(pane.getByRole("status", { name: "Review result" })).toHaveCount(0);
    await pane.getByRole("button", { name: "Open PR", exact: true }).click();
    await expect(pane.getByRole("textbox", { name: "Branch" })).toHaveValue("pricing-page-fix");
    await expect(pane).toContainText("This folder stays on main");
    await shot(page, "review-open-pr", pane);
    const head = git("rev-parse", "HEAD");
    await pane.getByRole("button", { name: "Open pull request", exact: true }).click();
    const result = pane.getByRole("status", { name: "Review result" });
    await expect(result).toContainText("Opened pull request #");
    await expect(result).toContainText("The edits stay here until it is merged.");
    expect(git("rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(git("rev-parse", "HEAD")).toBe(head);
    expect(git("status", "--porcelain").split("\n").sort()).toEqual([
      "?? notes.md",
      "?? src/components/YearlyBadge.astro",
    ]);
    const sent = execFileSync("git", ["-C", remote, "rev-parse", "pricing-page-fix"], {
      encoding: "utf8",
    }).trim();
    expect(git("diff", "--name-only", "main", sent)).toBe("src/components/YearlyBadge.astro");
    // Still listed, as in the pull request, and still counted in the header.
    await expect(list.getByRole("listitem")).toContainText(/In PR #\d+/);
    await expect(header).toContainText("1 file changed");
    await shot(page, "review-pr-opened", pane);

    // Merged on GitHub. Pulling now would be refused over the edit; clearing it first is safe.
    execFileSync("git", ["-C", remote, "update-ref", "refs/heads/main", sent]);
    await pane.getByRole("button", { name: "Clear edits that are already in main" }).click();
    await expect(result).toContainText("Cleared 1 edit that main already has.");
    await expect(header).not.toContainText("file changed");
    await shot(page, "review-cleared-merged", pane);
    git("pull", "-q", "--ff-only", "origin", "main");
    expect(git("rev-parse", "HEAD")).toBe(sent);
    expect(git("status", "--porcelain")).toBe("?? notes.md");
  } finally {
    await rm(directory, { recursive: true, force: true });
    await rm(remote, { recursive: true, force: true });
  }
});

test("Two chats changing one file both get the same-file warning, and one can wait", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const { directory, remote } = await repository();
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Concors site", directory);
    const qa = await newChat(page, "QA Engineer");
    // QA Engineer edits PlanCard.astro and keeps working.
    await qa.fill("edit-file src/PlanCard.astro hold");
    await qa.press("Enter");
    const qaHeader = page.locator("[data-pane-id] > header").filter({ hasText: "QA Engineer" });
    await expect(qaHeader).toContainText("1 file changed");
    await expect(page.getByRole("button", { name: "Interrupt agent" })).toBeEnabled();
    const pricing = await newChat(page, "Pricing page fix");
    await pricing.fill("edit-file src/PlanCard.astro");
    await pricing.press("Enter");

    const card = page.getByRole("region", { name: "QA Engineer is also editing PlanCard.astro" });
    await expect(card).toBeVisible();
    await expect(card).toContainText("src/PlanCard.astro");
    await shot(page, "same-file-warning");
    await shot(page, "same-file-warning-card", card);
    await card.getByRole("button", { name: "Wait for it" }).click();
    await expect(card).toContainText("Waiting for QA Engineer to finish");
    await shot(page, "same-file-waiting-card", card);

    // The other chat has its own card, naming this one.
    await page.getByRole("button", { name: "QA Engineer", exact: true }).click();
    const other = page.getByRole("region", {
      name: "Pricing page fix is also editing PlanCard.astro",
    });
    await expect(other).toBeVisible();
    // Its turn ending lets the waiting chat go on: the card goes.
    await page.getByRole("button", { name: "Interrupt agent" }).click();
    await page.getByRole("button", { name: "Pricing page fix", exact: true }).click();
    await expect(card).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
    await rm(remote, { recursive: true, force: true });
  }
});
