import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { managedHost } from "./support/managed-host.ts";
import { chooseProvider } from "./support/agents.ts";
import { seedProject } from "./support/projects.ts";

async function showPhoneLayout(page: Page) {
  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  // During the slide the rail still takes up part of the phone's width.
  await expect(page.locator(".sidebar-shell")).toHaveCSS("width", "0px");
  await page.setViewportSize({ width: 390, height: 844 });
}

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0047ab"/></svg>';
/** A clone of `remote`, holding the branches of these pull requests. */
const repository = (directory: string, remote: string, pullRequests: number[] = []) => {
  const git = (...args: string[]) => execFileSync("git", ["-C", directory, ...args]);
  execFileSync("git", ["init", "--quiet", directory]);
  git("remote", "add", "origin", remote);
  if (!pullRequests.length) return;
  const author = ["-c", "user.name=e2e", "-c", "user.email=e2e@example.test"];
  git(...author, "commit", "--quiet", "--allow-empty", "--no-gpg-sign", "-m", "First");
  for (const number of pullRequests) git("branch", `change-${number}`);
};

test("a folder of repositories shows a child favicon, its pull request count and breakdown", async ({
  page,
}) => {
  test.setTimeout(90000);
  const root = await mkdtemp(join(tmpdir(), "concors-pull-requests-"));
  const hologram = join(root, "hologram");
  const opened: string[] = [];
  try {
    // app sorts first and has the favicon; the grandchild is not one of hologram's repositories.
    repository(join(hologram, "app"), "git@github.com:hologram/app.git", [41, 42]);
    repository(join(hologram, "site"), "https://github.com/hologram/site.git", [7]);
    repository(join(hologram, "archive", "old"), "https://github.com/hologram/old.git");
    await mkdir(join(hologram, "app", "public"), { recursive: true });
    await writeFile(join(hologram, "app", "public", "favicon.svg"), svg);
    await signedIn(page);
    await page.addInitScript(() => {
      window.open = (url) => {
        (window as unknown as { opened: string[] }).opened ??= [];
        (window as unknown as { opened: string[] }).opened.push(String(url));
        return null;
      };
    });
    await page.goto("/");
    await seedProject(page, "hologram", hologram);
    await seedProject(page, "repos", root);

    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const row = sidebar.getByRole("button", { name: "hologram", exact: true });
    await expect(row.locator('[data-project-icon="favicon"] img')).toHaveAttribute(
      "src",
      /^data:image\/svg\+xml;base64,/,
    );
    // One level only: the folder holding hologram keeps the folder icon and shows no count.
    await expect(
      sidebar
        .getByRole("button", { name: "repos", exact: true })
        .locator('[data-project-icon="folder"]'),
    ).toBeVisible();
    await expect(sidebar.getByRole("button", { name: /open pull requests? in repos/ })).toHaveCount(
      0,
    );

    const count = sidebar.getByRole("button", { name: "3 open pull requests in hologram" });
    await expect(count).toHaveText("3");
    const actions = sidebar.getByRole("button", { name: "Actions for hologram", exact: true });
    await page.mouse.move(0, 0);
    const box = await count.boundingBox();
    const menu = await actions.boundingBox();
    const rowBox = await row.locator("xpath=..").boundingBox();
    if (!box || !menu || !rowBox) throw new Error("Missing row bounds");
    // The count stays between the actions and the persistent trailing chevron.
    const toggle = await sidebar
      .getByRole("button", { name: "Collapse hologram", exact: true })
      .boundingBox();
    if (!toggle) throw new Error("Missing project disclosure");
    expect(box.x).toBeCloseTo(menu.x + menu.width);
    expect(toggle.x).toBeCloseTo(box.x + box.width);
    expect(rowBox.x + rowBox.width - (toggle.x + toggle.width)).toBe(8);
    // The actions keep their place while hidden, so the count never moves when they appear.
    await row.hover();
    await expect(actions).toHaveCSS("opacity", "1");
    expect(await count.boundingBox()).toEqual(box);
    await expect(sidebar.getByRole("button", { name: "Pull requests", exact: true })).toContainText(
      "3",
    );

    await count.hover();
    const breakdown = page.getByRole("list", {
      name: "Pull requests by repository in hologram",
    });
    await expect(breakdown.getByRole("listitem")).toHaveText(["app2", "site1"]);
    await page.screenshot({ path: test.info().outputPath("workspace-pull-requests-hover.png") });
    // A repository opens its pull requests in Concors, not on GitHub.
    await breakdown.getByRole("button", { name: /^site/ }).click();
    await expect(page.getByRole("heading", { name: "Pull requests", level: 2 })).toBeVisible();
    await expect(page.getByRole("article", { name: "hologram/site" })).toBeVisible();
    await expect(page.getByRole("article", { name: "hologram/app" })).toHaveCount(0);
    await page.getByRole("button", { name: "Show every repository in hologram" }).click();
    await expect(page.getByRole("article", { name: "hologram/app" })).toBeVisible();

    await count.hover();
    await page.getByRole("button", { name: "View all", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Pull requests", level: 2 })).toBeVisible();
    await expect(breakdown).toHaveCount(0);
    const workspace = page.getByRole("button", { name: "Project: hologram" });
    await expect(workspace.locator('[data-project-icon="favicon"]')).toBeVisible();
    // One project needs no tags.
    await expect(page.getByRole("heading", { name: /^hologram\/app/, level: 3 })).toBeVisible();
    await expect(page.locator("[data-pull-request-project]")).toHaveCount(0);
    const app = page.getByRole("article", { name: "hologram/app" });
    await expect(app).toContainText("Show pull requests in workspaces");
    await expect(app).toContainText(/#42\s*e2e-user\s*change-42\s*2h/);
    await expect(app).toContainText("Approved");
    await expect(app.getByRole("img", { name: "Checks passing" })).toBeVisible();
    await expect(app.getByRole("button", { name: /^Draft: redesign onboarding/ })).toContainText(
      "Draft",
    );
    // A disabled Merge still says why, on hover and from the keyboard.
    const draft = app.getByRole("listitem").filter({ hasText: "redesign onboarding" });
    const merge = draft.getByRole("button", { name: /^Merge #/ });
    await expect(merge).toBeDisabled();
    await expect(merge).not.toHaveAttribute("title");
    const reason = draft.getByRole("note", { name: "Drafts can't be merged" });
    await reason.hover();
    await expect(page.getByRole("tooltip")).toContainText("Drafts can't be merged");
    await page.mouse.move(0, 0);
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await draft.getByRole("button", { name: /^Draft: redesign onboarding/ }).focus();
    await page.keyboard.press("Tab");
    await expect(reason).toBeFocused();
    await expect(page.getByRole("tooltip")).toContainText("Drafts can't be merged");
    await page.mouse.move(0, 0);
    await expect(page.getByRole("article", { name: "hologram/site" })).toContainText(
      "Changes requested",
    );
    await page.screenshot({ path: test.info().outputPath("workspace-pull-requests-page.png") });

    await page.getByRole("button", { name: "Opened by you" }).click();
    await expect(app.locator("[data-pull-request]")).toHaveCount(1);
    await expect(page.getByRole("article", { name: "hologram/site" })).toContainText(
      "None opened by you",
    );
    await workspace.click();
    const selected = page.getByRole("menuitemradio", { name: /^hologram/ });
    await expect(selected).toHaveAttribute("aria-checked", "true");
    await expect(selected).toContainText("3");
    await page.getByRole("menuitemradio", { name: /^All projects/ }).click();
    await expect(page.getByRole("button", { name: "Project: All projects" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Opened by you" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    opened.push(
      ...((await page.evaluate(() => (window as unknown as { opened?: string[] }).opened)) ?? []),
    );
    expect(opened).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("on a phone the pull request filters stay in reach", async ({ page }) => {
  test.setTimeout(90000);
  const root = await mkdtemp(join(tmpdir(), "concors-pull-request-filters-"));
  try {
    await signedIn(page);
    await page.goto("/");
    // The workspace selector must fit regardless of how many projects are open.
    for (const name of ["Hackathon", "Avastudio", "Marketing site", "Infrastructure"]) {
      repository(join(root, name), `https://github.com/hologram/${name.replace(" ", "-")}.git`);
      await seedProject(page, name, join(root, name));
    }
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: "Pull requests", exact: true })
      .click();
    // The page alone, full width, as the phone app shows it.
    await showPhoneLayout(page);
    const workspace = page.getByRole("button", { name: "Project: All projects" });
    await expect(workspace).toBeInViewport({ ratio: 1 });
    await workspace.click();
    await expect(page.getByRole("menuitemradio", { name: /^Infrastructure/ })).toBeInViewport({
      ratio: 1,
    });
    await page.keyboard.press("Escape");
    await expect(workspace).toBeFocused();

    const mine = page.getByRole("button", { name: "Yours", exact: true });
    const tabs = page.getByRole("tablist", { name: "Pull request state" });
    // Same line, same height as the switch; polled, as the page widens while the sidebar slides.
    const beside = async () => {
      const [switchBox, chipBox] = [await tabs.boundingBox(), await mine.boundingBox()];
      return (
        !!switchBox &&
        !!chipBox &&
        Math.abs(chipBox.y - switchBox.y) < 1 &&
        Math.abs(chipBox.height - switchBox.height) < 1
      );
    };
    await expect(page.getByRole("button", { name: "Opened by you" })).toHaveCount(0);
    await expect.poll(beside).toBe(true);
    await expect(mine).toBeInViewport({ ratio: 1 });
    // Merged shows its own count too, and the chip still fits beside the switch.
    await page.getByRole("tab", { name: /^Merged/ }).click();
    await expect(page.getByRole("tab", { name: /^Merged/ })).toContainText(/\d/);
    await expect.poll(beside).toBe(true);
    await mine.click();
    await expect(mine).toHaveAttribute("aria-pressed", "true");

    await workspace.click();
    await expect(page.getByRole("menuitemradio", { name: /^All projects/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await page.screenshot({ path: test.info().outputPath("phone-pull-request-filters.png") });
    await page.getByRole("menuitemradio", { name: /^Infrastructure/ }).click();
    const selected = page.getByRole("button", { name: "Project: Infrastructure" });
    await expect(selected).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("tab", { name: /^Merged/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(mine).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("article", { name: "hologram/Infrastructure" })).toBeVisible();
    await expect(page.getByRole("article", { name: "hologram/Avastudio" })).toHaveCount(0);

    await page.setViewportSize({ width: 1360, height: 850 });
    await expect(page.getByRole("button", { name: "Opened by you" })).toBeVisible();
    await expect(mine).toBeHidden();
    await selected.click();
    await page.keyboard.press("h");
    await expect(page.getByRole("menuitemradio", { name: /^Hackathon/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Project: Hackathon" })).toBeVisible();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("pull requests are read, commented on, merged and closed without leaving Concors", async ({
  page,
}) => {
  test.setTimeout(90000);
  const root = await mkdtemp(join(tmpdir(), "concors-pull-request-actions-"));
  try {
    repository(join(root, "actions"), "https://github.com/hologram/actions.git", [11, 12]);
    await signedIn(page);
    await page.addInitScript(() => {
      window.open = (url) => {
        (window as unknown as { opened: string[] }).opened ??= [];
        (window as unknown as { opened: string[] }).opened.push(String(url));
        return null;
      };
    });
    await page.goto("/");
    await seedProject(page, "Actions", root);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const count = sidebar.getByRole("button", { name: "2 open pull requests in Actions" });
    await count.click();
    await page.getByRole("button", { name: /^Merge me/ }).click();

    const view = page.getByRole("article", { name: "Pull request #12" });
    await expect(view.getByRole("heading", { name: "Merge me", level: 2 })).toBeVisible();
    await expect(view.locator('[data-pull-request-state="open"]')).toHaveText("Open");
    await expect(view.getByRole("region", { name: "Merge status" })).toContainText(
      "Ready to merge",
    );
    await expect(view.getByRole("region", { name: "Description" })).toContainText(
      "Merge me, described for review.",
    );
    await expect(view.getByRole("button", { name: "Open on GitHub" })).toBeVisible();

    await view.getByRole("textbox", { name: "Comment" }).fill("Looks good to me");
    await view.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(view.getByRole("region", { name: "Conversation" })).toContainText(
      "Looks good to me",
    );
    await expect(view.getByRole("region", { name: "Conversation" })).toContainText(
      "e2e-user commented just now",
    );
    await expect(view.getByRole("textbox", { name: "Comment" })).toHaveValue("");

    await view.getByRole("button", { name: "Merge", exact: true }).click();
    const merge = page.getByRole("dialog", { name: "Merge pull request #12?" });
    await expect(merge.getByRole("radio", { name: /Squash and merge/ })).toBeChecked();
    await page.screenshot({ path: test.info().outputPath("pull-request-merge-dialog.png") });
    await merge.getByRole("radio", { name: /Rebase and merge/ }).check();
    await merge.getByRole("button", { name: "Rebase and merge" }).click();
    await expect(merge).toHaveCount(0);
    await expect(view.locator('[data-pull-request-state="merged"]')).toHaveText("Merged");
    await expect(view.getByRole("status")).toHaveText("Merged into main.");
    await expect(view.getByRole("button", { name: "Merge", exact: true })).toHaveCount(0);
    await expect(count).toHaveCount(0);
    await expect(
      sidebar.getByRole("button", { name: "1 open pull request in Actions" }),
    ).toHaveText("1");
    await page.screenshot({ path: test.info().outputPath("pull-request-merged.png") });

    await page.getByRole("button", { name: "Pull requests", exact: true }).first().click();
    await expect(page.getByRole("button", { name: /^Merge me/ })).toHaveCount(0);
    await page.getByRole("button", { name: /^Close me/ }).click();
    const closing = page.getByRole("article", { name: "Pull request #11" });
    await closing.getByRole("button", { name: "Close", exact: true }).click();
    const close = page.getByRole("dialog", { name: "Close pull request #11?" });
    await close.getByRole("textbox", { name: "Closing comment" }).fill("Superseded by #12");
    await close.getByRole("button", { name: "Comment and close" }).click();
    await expect(close).toHaveCount(0);
    await expect(closing.locator('[data-pull-request-state="closed"]')).toHaveText("Closed");
    await expect(closing.getByRole("region", { name: "Conversation" })).toContainText(
      "Superseded by #12",
    );
    await expect(
      sidebar.getByRole("button", { name: /open pull requests? in Actions/ }),
    ).toHaveCount(0);
    expect(
      (await page.evaluate(() => (window as unknown as { opened?: string[] }).opened)) ?? [],
    ).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rows merge and close in place, and tabs show merged and closed pull requests", async ({
  page,
}) => {
  test.setTimeout(90000);
  const root = await mkdtemp(join(tmpdir(), "concors-pull-request-rows-"));
  try {
    repository(join(root, "rows"), "https://github.com/hologram/rows.git", [31, 32, 33]);
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Rows", root);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    // Drafts count as open; merged and closed pull requests never count.
    const count = sidebar.getByRole("button", { name: "3 open pull requests in Rows" });
    await expect(count).toHaveClass(/text-muted-foreground/);
    await expect(count.locator("svg")).toHaveClass(/lucide-git-pull-request/);
    await count.click();

    await expect(page.getByRole("tab", { name: /^Open/, selected: true })).toContainText("3");
    await expect(page.getByRole("button", { name: "Merge #33" })).toBeDisabled();
    await page.screenshot({ path: test.info().outputPath("pull-request-rows.png") });

    await page.getByRole("button", { name: "Merge #31" }).click();
    const merge = page.getByRole("dialog", { name: "Merge pull request #31?" });
    await expect(merge.getByRole("radio", { name: /Squash and merge/ })).toBeChecked();
    await merge.getByRole("button", { name: "Squash and merge" }).click();
    await expect(merge).toHaveCount(0);
    await expect(
      page.getByRole("status").filter({ hasText: "Merged #31 into main." }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Merge from a row/ })).toHaveCount(0);
    await expect(
      sidebar.getByRole("button", { name: "2 open pull requests in Rows" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "More actions for #32" }).click();
    await page.getByRole("menuitem", { name: "Close pull request" }).click();
    const close = page.getByRole("dialog", { name: "Close pull request #32?" });
    await close.getByRole("button", { name: "Close pull request" }).click();
    await expect(close).toHaveCount(0);
    await expect(
      page.getByRole("status").filter({ hasText: "Closed #32 without merging." }),
    ).toBeVisible();
    await expect(
      sidebar.getByRole("button", { name: "1 open pull request in Rows" }),
    ).toBeVisible();

    await page.getByRole("tab", { name: /^Merged/ }).click();
    const merged = page.getByRole("article", { name: "hologram/rows" });
    await expect(merged).toContainText("2 merged");
    await expect(merged.locator("[data-pull-request-state]")).toHaveCount(2);
    await expect(merged.locator('[data-pull-request-state="merged"]')).toHaveCount(2);
    await expect(merged.locator('[data-pull-request="31"] svg').first()).toHaveClass(
      /text-status-success/,
    );
    await expect(merged.getByRole("button", { name: /^Merge #/ })).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("pull-request-merged-tab.png") });

    await page.getByRole("tab", { name: /^Closed/ }).click();
    const closed = page.getByRole("article", { name: "hologram/rows" });
    await expect(closed.locator('[data-pull-request-state="closed"]')).toHaveCount(2);
    await expect(closed).toContainText("Close from a row");
    await expect(closed).toContainText("Abandoned idea");

    await page.getByRole("tab", { name: /^Open/ }).click();
    await expect(page.getByRole("article", { name: "hologram/rows" })).toContainText("1 open");
    // Details still open from the row.
    await page.getByRole("button", { name: /^Draft from a row/ }).click();
    await expect(page.getByRole("article", { name: "Pull request #33" })).toBeVisible();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("merged and closed history loads in pages on demand", async ({ page }) => {
  const root = await mkdtemp(join(tmpdir(), "concors-pull-request-history-"));
  try {
    repository(join(root, "history"), "https://github.com/hologram/history.git");
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "History", root);
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: "Pull requests", exact: true })
      .click();

    const merged = page.getByRole("tab", { name: /^Merged/ });
    const closed = page.getByRole("tab", { name: /^Closed/ });
    const repositoryCard = page.getByRole("article", { name: "hologram/history" });
    const rows = repositoryCard.locator("[data-pull-request]");
    const more = repositoryCard.getByRole("button", { name: "Load more" });

    await merged.click();
    await expect(rows).toHaveCount(10);
    await expect(repositoryCard).toContainText("Showing 10 of 23 merged.");
    await expect(rows.first()).toHaveAttribute("data-pull-request", "35");
    await expect(rows.last()).toHaveAttribute("data-pull-request", "26");
    await more.click();
    await expect(rows).toHaveCount(20);
    await expect(rows.last()).toHaveAttribute("data-pull-request", "16");
    await more.click();
    await expect(rows).toHaveCount(23);
    await expect(rows.first()).toHaveAttribute("data-pull-request", "35");
    await expect(rows.last()).toHaveAttribute("data-pull-request", "13");
    await expect(more).toHaveCount(0);

    await closed.click();
    await expect(rows).toHaveCount(10);
    await expect(rows.first()).toHaveAttribute("data-pull-request", "12");
    await more.click();
    await expect(rows).toHaveCount(12);
    await expect(more).toHaveCount(0);

    await merged.click();
    await expect(rows).toHaveCount(23);
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(rows).toHaveCount(10);
    await expect(more).toBeEnabled();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("back returns to the filtered pull request list at the same scroll position", async ({
  page,
}) => {
  const root = await mkdtemp(join(tmpdir(), "concors-pull-request-back-"));
  try {
    const history = join(root, "history");
    const other = join(root, "other");
    repository(history, "https://github.com/hologram/history.git");
    repository(other, "https://github.com/hologram/app.git");
    await page.setViewportSize({ width: 1200, height: 650 });
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "History", history);
    await seedProject(page, "Other", other);

    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: "Pull requests", exact: true })
      .click();
    const main = page.getByRole("main");
    const merged = main.getByRole("tab", { name: /^Merged/ });
    await merged.click();
    await page.getByRole("button", { name: "Project: All projects" }).click();
    await page.getByRole("menuitemradio", { name: /^History/ }).click();

    const card = main.getByRole("article", { name: "hologram/history" });
    const rows = card.locator("[data-pull-request]");
    const more = card.getByRole("button", { name: "Load more" });
    await expect(rows).toHaveCount(10);
    await more.click();
    await expect(rows).toHaveCount(20);

    const older = card.locator('[data-pull-request="19"]');
    const scrollTop = () =>
      main.locator("[data-pull-request-list]").evaluate((element) => element.scrollTop);
    await older.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await expect(older).toBeInViewport();
    const before = await scrollTop();
    expect(before).toBeGreaterThan(0);
    await older.click();

    await expect(main.getByRole("article", { name: "Pull request #19" })).toBeVisible();
    const back = main.getByRole("button", { name: "Pull requests", exact: true });
    await expect(back).toBeInViewport();
    await back.click();
    await expect(merged).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: "Project: History" })).toBeVisible();
    await expect(main.getByRole("article", { name: "hologram/app" })).toHaveCount(0);
    await expect(rows).toHaveCount(20);
    await expect.poll(scrollTop).toBe(before);

    await more.click();
    await expect(rows).toHaveCount(23);
    await expect(more).toHaveCount(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("projects on two machines that share a repository list it once, by what each holds", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const root = await mkdtemp(join(tmpdir(), "concors-pull-request-shared-"));
  try {
    const remote = "https://github.com/hologram/shared.git";
    repository(join(root, "local"), remote, [62, 65]);
    repository(join(root, "studio"), remote, [65]);
    repository(join(root, "empty"), remote);
    await signedIn(page);
    await managedHost(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    const second = { url: "ws://127.0.0.1:7430/ws" };
    await seedProject(page, "Shared local", join(root, "local"), {
      url: "ws://127.0.0.1:7429/ws",
    });
    await seedProject(page, "Shared studio", join(root, "studio"), second);
    await seedProject(page, "Shared empty", join(root, "empty"), second);

    // Each project counts its own, not the repository's nine.
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    await expect(
      sidebar.getByRole("button", { name: "2 open pull requests in Shared local" }),
    ).toHaveText("2");
    await expect(
      sidebar.getByRole("button", { name: "1 open pull request in Shared studio" }),
    ).toHaveText("1");
    await expect(
      sidebar.getByRole("button", { name: /open pull requests? in Shared empty/ }),
    ).toHaveCount(0);

    await sidebar.getByRole("button", { name: "Pull requests", exact: true }).click();
    const card = page.getByRole("article", { name: "hologram/shared" });
    const row = (number: number) => card.locator(`[data-pull-request="${number}"]`);
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("9 open");
    await expect(row(65)).toBeVisible();
    await expect(row(62)).toBeVisible();
    await expect(row(69)).toBeHidden();
    await expect(row(62)).toContainText("Shared local");
    // Both projects have this one's branch.
    const both = row(65).locator("[data-pull-request-project]");
    await expect(both).toContainText("+1");
    await expect(both).toHaveAttribute("title", /Shared local/);
    await expect(both).toHaveAttribute("title", /Shared studio/);
    await page.screenshot({ path: info.outputPath("shared-dark.png"), animations: "disabled" });

    // The rest say nothing about projects at all.
    await card.getByRole("button", { name: "Show 7 more" }).click();
    await expect(row(69)).toBeVisible();
    await expect(card.locator("[data-pull-request]")).toHaveCount(9);
    await expect(card.locator("[data-pull-request-project]")).toHaveCount(2);
    await expect(card).not.toContainText(/not in a project/i);
    await page.emulateMedia({ colorScheme: "light" });
    await page.screenshot({ path: info.outputPath("shared-light.png"), animations: "disabled" });

    // Opening one and going back keeps the rest shown.
    await row(69).click();
    await expect(page.getByRole("article", { name: "Pull request #69" })).toBeVisible();
    await page
      .getByRole("main")
      .getByRole("button", { name: "Pull requests", exact: true })
      .click();
    await expect(row(69)).toBeVisible();
    await card.getByRole("button", { name: "Show fewer" }).click();
    await expect(row(69)).toBeHidden();

    // A folded repository stays folded after a reload.
    const header = card.getByRole("button", { name: /^hologram\/shared/ });
    await header.click();
    await expect(header).toHaveAttribute("aria-expanded", "false");
    await expect(row(65)).toBeHidden();
    await page.reload();
    await sidebar.getByRole("button", { name: "Pull requests", exact: true }).click();
    await expect(header).toHaveAttribute("aria-expanded", "false");
    await header.click();
    await expect(row(65)).toBeVisible();

    await showPhoneLayout(page);
    await expect(row(65)).toContainText("Shared studio");
    expect(await card.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("shared-phone.png"), animations: "disabled" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a failing check is named on the pull request and opens its log", async ({ page }, info) => {
  test.setTimeout(90_000);
  const root = await mkdtemp(join(tmpdir(), "concors-pull-request-checks-"));
  try {
    repository(join(root, "site"), "https://github.com/hologram/site.git", [7]);
    await signedIn(page);
    await page.addInitScript(() => {
      window.open = (url) => {
        (window as unknown as { opened: string[] }).opened ??= [];
        (window as unknown as { opened: string[] }).opened.push(String(url));
        return null;
      };
    });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    await seedProject(page, "Checks", root);
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: "Pull requests", exact: true })
      .click();
    const row = page.locator('[data-pull-request="7"]');
    await expect(row).toContainText("Failing");
    await row.click();
    const status = page.getByRole("region", { name: "Merge status" });
    const failing = status.getByRole("list", { name: "Failing checks" });
    const view = page.getByRole("article", { name: "Pull request #7" });
    await expect(view.locator("header")).toContainText(/Open\s*change-7\s*into\s*main/);
    await expect(view.locator("header")).toContainText(
      /octocat\s*2 commits\s*3 files\s*\+48 −6\s*Updated 2h ago/,
    );
    await expect(view.getByRole("region", { name: "Description" })).toContainText(
      /^octocat opened this \S/,
    );
    // Seen without opening anything, while the rest wait behind their count.
    await expect(failing.getByRole("listitem")).toHaveText(/Browser acceptance \(3\/4\)\s*Failing/);
    await expect(status.getByText("Unit tests")).toBeHidden();
    // The review is said once.
    await expect(status.getByText(/changes (were )?requested/i)).toHaveCount(1);
    await page.screenshot({ path: info.outputPath("checks-dark.png"), animations: "disabled" });
    await failing.getByRole("button").click();
    expect(await page.evaluate(() => (window as unknown as { opened?: string[] }).opened)).toEqual([
      "https://github.com/hologram/site/actions/runs/1/job/3",
    ]);
    await status.getByRole("button", { name: "2 other checks" }).click();
    await expect(status.getByText("Unit tests")).toBeVisible();
    await page.emulateMedia({ colorScheme: "light" });
    await page.screenshot({ path: info.outputPath("checks-light.png"), animations: "disabled" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a pull request names its chat, sends it the failing check on request and opens it when it stops", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const root = await mkdtemp(join(tmpdir(), "concors-pull-request-automation-"));
  try {
    // The project is the clone, with the pull request's branch checked out: its chat's branch.
    repository(root, "https://github.com/hologram/site.git", [7]);
    execFileSync("git", ["-C", root, "checkout", "--quiet", "change-7"]);
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Automation", root);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await composer.fill("Tidy the pricing table");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByText("Tidy the pricing table").first()).toBeVisible();

    const pullRequests = page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: "Pull requests", exact: true });
    const view = page.getByRole("article", { name: "Pull request #7" });
    const status = page.getByRole("region", { name: "Merge status" });
    const more = view.getByRole("button", { name: "More ways to merge" });
    const whenReady = page.getByRole("menuitemcheckbox", { name: "Merge when checks pass" });
    await pullRequests.click();
    await page.locator('[data-pull-request="7"]').click();
    const chat = view.locator("header").getByRole("button", { name: /open chat$/ });
    await expect(chat).toBeVisible();
    await expect(status.getByRole("switch")).toHaveCount(0);
    await more.click();
    const fix = page.getByRole("menuitemcheckbox", { name: "Auto-fix and push from chat" });
    await expect(fix).toHaveAttribute("aria-checked", "false");
    await fix.click();
    // The fixture chat answers without pushing, so it is shown as stopped.
    await expect(status.getByText("Browser acceptance (3/4) still fails")).toBeVisible({
      timeout: 60_000,
    });
    // Merging by itself is asked for from the Merge button's menu, and starts off.
    await more.click();
    await expect(whenReady).toHaveAttribute("aria-checked", "false");
    await page.screenshot({
      path: info.outputPath("merge-menu-light.png"),
      animations: "disabled",
    });
    await whenReady.click();
    await more.click();
    await expect(whenReady).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({
      path: info.outputPath("chat-stopped-dark.png"),
      animations: "disabled",
    });
    await page.emulateMedia({ colorScheme: "light" });
    await status.getByRole("button", { name: "Open chat", exact: true }).click();
    await expect(page.getByText(/A check failed on pull request #7/).first()).toBeVisible();
    await expect(
      page.getByText("https://github.com/hologram/site/actions/runs/1/job/3").first(),
    ).toBeVisible();

    // On a phone the same button and menu, and the same card.
    await pullRequests.click();
    await page.locator('[data-pull-request="7"]').click();
    await showPhoneLayout(page);
    await expect(status).toBeVisible();
    await page.screenshot({ path: info.outputPath("phone-light.png"), animations: "disabled" });
    await more.click();
    await expect(whenReady).toHaveAttribute("aria-checked", "true");
    await page.screenshot({
      path: info.outputPath("phone-menu-light.png"),
      animations: "disabled",
    });
    await whenReady.click();
    await more.click();
    await expect(whenReady).toHaveAttribute("aria-checked", "false");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("without write access a pull request offers only its link, and still names what failed", async ({
  page,
}, info) => {
  const root = await mkdtemp(join(tmpdir(), "concors-pull-request-readonly-"));
  try {
    repository(join(root, "readonly"), "https://github.com/hologram/readonly.git", [5]);
    await signedIn(page);
    await page.addInitScript(() => {
      window.open = (url) => {
        (window as unknown as { opened: string[] }).opened ??= [];
        (window as unknown as { opened: string[] }).opened.push(String(url));
        return null;
      };
    });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    await seedProject(page, "Read only", root);
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: "Pull requests", exact: true })
      .click();
    await page.locator('[data-pull-request="5"]').click();
    const view = page.getByRole("article", { name: "Pull request #5" });
    const header = view.locator("header");
    await expect(view.getByRole("region", { name: "Merge status" })).toContainText(
      "You can't merge this pull request",
    );
    await expect(view.getByRole("list", { name: "Failing checks" })).toBeVisible();
    await expect(header.getByRole("button")).toHaveCount(1);
    // The title itself is the link: it lights up under the pointer and opens GitHub.
    const title = header.getByRole("heading").getByRole("button", { name: /open on GitHub/ });
    await expect(title).toContainText("Look but do not merge");
    const resting = await title.evaluate((node) => getComputedStyle(node).backgroundColor);
    await title.hover();
    await expect(title).not.toHaveCSS("background-color", resting);
    await expect(page.getByRole("tooltip")).toContainText("Open on GitHub");
    await title.click();
    expect(await page.evaluate(() => (window as unknown as { opened?: string[] }).opened)).toEqual([
      "https://github.com/hologram/readonly/pull/5",
    ]);
    await page.screenshot({ path: info.outputPath("readonly-dark.png"), animations: "disabled" });
    await showPhoneLayout(page);
    expect(await view.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
