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
    await page.getByRole("button", { name: "Open project menu", exact: true }).click();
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
    await page.getByRole("button", { name: "Open project menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Open folder", exact: true }).click();
    await page.getByRole("button", { name: "Type a path", exact: true }).click();
    await page.getByLabel("Folder path", { exact: true }).fill(root);
    await page.getByLabel("Folder path", { exact: true }).press("Enter");
    // A double click goes into a folder; a single one only picks it.
    await page
      .getByRole("dialog")
      .getByRole("option", { name: "my-project", exact: true })
      .dblclick();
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
    await page.getByRole("button", { name: "Open project menu", exact: true }).click();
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
    // The button names the folder; no second line repeats it.
    await expect(dialog.locator("p", { hasText: /^Open / })).toHaveCount(0);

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
  await page.getByRole("button", { name: "Open project menu", exact: true }).click();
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

test("Open folder picks a folder with a click, goes in with a double click or Enter, and moves with the arrows", async ({
  page,
}) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "concors-folder-keys-")));
  for (const name of ["alpha", "beta", "gamma"])
    mkdirSync(join(root, name, "inner"), { recursive: true });
  try {
    await signedIn(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Open project menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Open folder", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: /^Open folder/ });
    await dialog.getByRole("button", { name: "Type a path", exact: true }).click();
    await dialog.getByRole("textbox", { name: "Folder path", exact: true }).fill(root);
    await page.keyboard.press("Enter");
    const list = dialog.getByRole("listbox", { name: "Folders on this machine" });
    const option = (name: string) => list.getByRole("option", { name, exact: true });
    // A click picks a folder for Open; nothing else moves.
    await option("beta").click();
    await expect(option("beta")).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByRole("button", { name: "Open beta", exact: true })).toBeEnabled();
    // The arrows move the pick, and stop at the ends.
    await page.keyboard.press("ArrowDown");
    await expect(option("gamma")).toHaveAttribute("aria-selected", "true");
    await expect(option("gamma")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(option("gamma")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(option("alpha")).toHaveAttribute("aria-selected", "true");
    // Enter goes in, and the pick starts over there.
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("button", { name: "Open alpha", exact: true })).toBeEnabled();
    await expect(option("inner")).toHaveAttribute("aria-selected", "false");
    // The next shortcut belongs to the newly focused folder, after navigation.
    await expect(option("inner")).toBeFocused();
    // ⌘↑ goes back up; a double click goes in.
    await page.keyboard.press("ControlOrMeta+ArrowUp");
    await expect(option("gamma")).toBeVisible();
    await option("gamma").dblclick();
    await expect(dialog.getByRole("button", { name: "Open gamma", exact: true })).toBeEnabled();
    // A pick the filter hides is dropped, and typing in the filter keeps its own keys.
    await option("inner").click();
    await expect(dialog.getByRole("button", { name: "Open inner", exact: true })).toBeEnabled();
    const filter = dialog.getByRole("textbox", { name: "Filter folders", exact: true });
    await filter.fill("zzz");
    await expect(dialog.getByRole("button", { name: "Open gamma", exact: true })).toBeEnabled();
    await filter.fill("inn");
    await filter.press("ControlOrMeta+ArrowUp");
    await filter.press("ArrowDown");
    // Read once, after the keys had time to act: still in gamma, nothing picked.
    await page.waitForTimeout(500);
    expect(await option("inner").getAttribute("aria-selected")).toBe("false");
    expect(await dialog.getByRole("button", { name: "Open gamma", exact: true }).count()).toBe(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
