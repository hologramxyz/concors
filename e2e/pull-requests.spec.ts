import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0047ab"/></svg>';
const repository = (directory: string, remote: string) => {
  execFileSync("git", ["init", "--quiet", directory]);
  execFileSync("git", ["-C", directory, "remote", "add", "origin", remote]);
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
    repository(join(hologram, "app"), "git@github.com:hologram/app.git");
    repository(join(hologram, "site"), "https://github.com/hologram/site.git");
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
    // One workspace still gets its heading and logo.
    await expect(
      page.getByRole("heading", { name: /^hologram/, level: 3 }).locator("[data-project-icon]"),
    ).toBeVisible();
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
    await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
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
    repository(join(root, "actions"), "https://github.com/hologram/actions.git");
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
    await expect(view.getByRole("textbox", { name: "Comment" })).toHaveValue("");

    await view.getByRole("button", { name: "Merge" }).click();
    const merge = page.getByRole("dialog", { name: "Merge pull request #12?" });
    await expect(merge.getByRole("radio", { name: /Squash and merge/ })).toBeChecked();
    await page.screenshot({ path: test.info().outputPath("pull-request-merge-dialog.png") });
    await merge.getByRole("radio", { name: /Rebase and merge/ }).check();
    await merge.getByRole("button", { name: "Rebase and merge" }).click();
    await expect(merge).toHaveCount(0);
    await expect(view.locator('[data-pull-request-state="merged"]')).toHaveText("Merged");
    await expect(view.getByRole("status")).toHaveText("Merged into main.");
    await expect(view.getByRole("button", { name: "Merge" })).toHaveCount(0);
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
    repository(join(root, "rows"), "https://github.com/hologram/rows.git");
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
