import { test, expect, signedIn } from "./signed-in.ts";
import { openFolder } from "./support/projects.ts";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

test("browse and clone folders on the machine, derive names, and focus an existing workspace", async ({
  page,
  browser,
}) => {
  // The daemon reports real paths, and a Mac's temp folder is behind a symlink.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "concors-browser-projects-")));
  const folder = join(root, "my-project");
  mkdirSync(folder);
  const context = await browser.newContext();
  const second = await context.newPage();
  try {
    await Promise.all([signedIn(page), signedIn(second)]);
    await page.goto("/");
    await second.goto(test.info().project.use.baseURL ?? "http://localhost:1420");
    await openFolder(page, folder);
    await expect(second.getByRole("heading", { name: "my-project", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Open workspace menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Clone repository", exact: true }).click();
    await page.getByRole("button", { name: "Paste a URL", exact: true }).click();
    await page.getByLabel("Repository URL or local path").fill(process.cwd());
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByLabel("Destination folder")).toHaveValue(
      `~/repos/${basename(process.cwd())}`,
    );
    await page.getByLabel("Destination folder").fill(join(root, "cloned"));
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Clone repository", exact: true })
      .click();
    await expect(second.getByRole("heading", { name: "cloned", exact: true })).toBeVisible();
    expect(readFileSync(join(root, "cloned", "README.md"), "utf8")).toContain("Concors");
    await openFolder(page, folder);
    await expect(second.getByRole("heading", { name: "my-project", exact: true })).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Primary" })
        .getByRole("button", { name: "my-project", exact: true }),
    ).toHaveCount(1);
    await second.reload();
    await expect(second.getByRole("heading", { name: "my-project", exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Open workspace menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Open folder", exact: true }).click();
    await page.getByRole("button", { name: "Type a path", exact: true }).click();
    await page.getByLabel("Folder path", { exact: true }).fill(root);
    await page.getByLabel("Folder path", { exact: true }).press("Enter");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "my-project", exact: true })
      .last()
      .click();
    // The breadcrumb ends at the folder now shown.
    await expect(
      page
        .getByRole("navigation", { name: "Folder path parts" })
        .getByRole("button", { name: "my-project", exact: true }),
    ).toHaveAttribute("aria-current", "location");
    await expect(page.getByRole("dialog")).not.toContainText("Project name");
    const size = await page.getByRole("dialog").evaluate((element) => ({
      width: element.clientWidth,
      scroll: element.scrollWidth,
      right: element.getBoundingClientRect().right,
    }));
    expect(size.scroll).toBeLessThanOrEqual(size.width);
    expect(size.right).toBeLessThanOrEqual(390);
    await page.screenshot({ path: "test-results/folders-mobile.png" });
  } finally {
    await context.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("Open folder names the folder it opens, never the one it left, and says when a read stalls", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const root = realpathSync(mkdtempSync(join(tmpdir(), "concors-open-folder-")));
  mkdirSync(join(root, "agent-sandbox"));
  mkdirSync(join(root, "slow"));
  // Hold back the machine's answer for one folder, then drop it for another, as a machine waiting
  // on a permission prompt does.
  let hold: "slow" | "never" | null = null;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      const parsed = JSON.parse(String(message));
      if (hold === "never" && parsed.operation?.kind === "browse") return;
      server.send(message);
    });
    server.onMessage((message) =>
      hold === "slow" && String(message).includes('"project.result"')
        ? setTimeout(() => socket.send(message), 4000)
        : socket.send(message),
    );
  });
  try {
    await signedIn(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Open workspace menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Open folder", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Open folder" });
    const field = dialog.getByRole("textbox", { name: "Folder path", exact: true });
    // Each path is typed into the field the breadcrumb's empty end turns into.
    const typePath = async (directory: string) => {
      await dialog.getByRole("button", { name: "Type a path", exact: true }).click();
      await field.fill(directory);
      await field.press("Enter");
    };
    await expect(dialog.getByRole("button", { name: "Type a path", exact: true })).toBeEnabled();
    await typePath(join(root, "agent-sandbox"));
    await expect(
      dialog.getByRole("button", { name: "Open agent-sandbox", exact: true }),
    ).toBeEnabled();
    await expect(dialog.locator("p", { hasText: /^Open .*agent-sandbox$/ })).toBeVisible();

    hold = "slow";
    await typePath(join(root, "slow"));
    await expect(dialog.getByRole("status")).toHaveText("Loading folders…");
    // While the next folder loads, nothing names the last one as what Open would open.
    await expect(dialog.getByText(/agent-sandbox$/)).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Open folder", exact: true })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Open slow", exact: true })).toBeEnabled({
      timeout: 10_000,
    });

    hold = "never";
    await typePath(join(root, "agent-sandbox"));
    await expect(dialog.getByRole("alert")).toHaveText(/^Couldn't read this folder\./, {
      timeout: 15_000,
    });
    await expect(dialog.getByRole("button", { name: "Retry", exact: true })).toBeVisible();
    await expect(dialog.getByText(/check project setup history/)).toHaveCount(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Open folder's breadcrumb types a path on a click or ⌘L, and Escape leaves the field before the dialog", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Open workspace menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open folder", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /^Open folder/ });
  // Home is a place, and the folders shown are under it.
  const places = dialog.getByRole("navigation", { name: "Places" });
  await expect(places.getByRole("button", { name: "Home", exact: true })).toHaveAttribute(
    "aria-current",
    "location",
  );
  const field = dialog.getByRole("textbox", { name: "Folder path", exact: true });
  await dialog.getByRole("button", { name: "Type a path", exact: true }).click();
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Type a path", exact: true })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+l");
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
