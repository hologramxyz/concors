import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { seedProject } from "./support/projects.ts";
import { signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";

const FILES = {
  "README.md": "# Store\n",
  ".env": "SECRET=1\n",
  "apps/web/src/checkout/order-summary.tsx": "export const summary = 1;\n",
  "apps/web/src/checkout/discount.ts": "export const discount = 2;\n",
  "apps/web/src/cart.ts": "export const cart = 3;\n",
  "apps/web/package.json": "{}\n",
  "lib/money.ts": "export const money = 4;\n",
  "lib/dates.ts": "export const dates = 5;\n",
  "public/logo.txt": "logo\n",
};
let root = "";
test.afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});
async function panel(page: Page, options: { git?: boolean; many?: number } = {}) {
  root = realpathSync(mkdtempSync(join(tmpdir(), "concors-files-panel-")));
  const all: Record<string, string> = { ...FILES };
  for (let index = 0; index < (options.many ?? 0); index++)
    all[`apps/web/src/checkout/step-${String(index).padStart(2, "0")}.ts`] = "\n";
  for (const [path, content] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  if (options.git) {
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "start");
  }
  await signedIn(page);
  await page.goto("/");
  await seedProject(page, "Storefront", root);
  await expect(page.getByRole("heading", { name: "Storefront", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Toggle project files" }).click();
  const tree = page.getByRole("complementary", { name: "Project files" });
  const row = (name: string) => tree.getByRole("treeitem", { name, exact: true });
  await expect(row("README.md")).toBeVisible();
  return { tree, row };
}
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
    cwd: root,
  });
const onDisk = (path: string) => existsSync(join(root, path));

test("a docked Files drawer leaves room for the workspace at 1024px", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 850 });
  const { tree } = await panel(page);
  const handle = tree.getByRole("separator", { name: "Resize files sidebar" });
  await expect(tree).toHaveAttribute("data-docked", "true");
  await handle.press("End");
  await expect(handle).toHaveAttribute("aria-valuemax", "424");
  await expect(tree).toHaveCSS("width", "424px");

  await page.setViewportSize({ width: 1023, height: 850 });
  await expect(tree).toHaveAttribute("data-docked", "false");
  await expect(handle).toHaveAttribute("aria-valuemax", "975");
});

test("finding a file searches folders nobody opened and says when only hidden files match", async ({
  page,
}) => {
  const { tree, row } = await panel(page);
  const field = tree.getByRole("combobox", { name: "Find a file" });
  await expect(field).toBeFocused();
  await field.fill("check/ord");
  await expect(tree.getByRole("option")).toHaveCount(1);
  await page.screenshot({ path: "test-results/files-find.png" });
  await field.press("Enter");
  await expect(
    page.getByRole("textbox", { name: /Code editor: apps\/web\/src\/checkout\/order-summary/ }),
  ).toBeVisible();

  await field.fill("env");
  await expect(tree.getByText("No visible files match “env”. 1 hidden file does.")).toBeVisible();
  await tree.getByRole("button", { name: "Show hidden files" }).last().click();
  await expect(tree.getByRole("option", { name: ".env" })).toBeVisible();

  // Clearing brings back the tree, now open at the file that was chosen.
  await field.press("Escape");
  await expect(row("order-summary.tsx")).toBeVisible();
  await expect(row("order-summary.tsx")).toHaveAttribute("aria-current", "true");

  // The shortcut works from anywhere and starts from what was opened before.
  await tree.getByRole("button", { name: "Close files" }).click();
  await page.keyboard.press("Control+Shift+F");
  await expect(field).toBeFocused();
  await expect(tree.getByText("Recently opened", { exact: true })).toBeVisible();
  await expect(tree.getByRole("option")).toHaveText([/order-summary\.tsx/]);
});

test("the keyboard alone moves through, opens and renames", async ({ page }) => {
  // Hold the second listing so Right arrives on the compacted row before its
  // children. A fast local daemon would otherwise mask the lost keypress.
  let releaseListing: (() => void) | undefined;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const message = JSON.parse(String(raw)) as {
        type: string;
        operation?: { kind: string; path?: string };
      };
      if (
        message.type === "file.request" &&
        message.operation?.kind === "list" &&
        message.operation.path === "apps/web" &&
        !releaseListing
      ) {
        releaseListing = () => server.send(raw);
      } else server.send(raw);
    });
  });
  const { tree, row } = await panel(page);
  await tree.getByRole("combobox").press("ArrowDown");
  await expect(row("apps")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  // A folder with nothing but one folder in it shares its row with it.
  await expect(row("apps/web")).toBeFocused();
  await expect.poll(() => !!releaseListing).toBe(true);
  await page.keyboard.press("ArrowRight");
  releaseListing?.();
  await expect(row("src")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(row("apps/web")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(row("apps")).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.type("rea");
  await expect(row("README.md")).toBeFocused();
  // Space shows the file and stays here; the tree is one stop for Tab, in both directions.
  await page.keyboard.press("Space");
  await expect(page.getByRole("heading", { name: "Store", exact: true })).toBeVisible();
  await expect(row("README.md")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(tree.getByRole("tree")).not.toBeFocused();
  await expect(row("README.md")).not.toBeFocused();
  await page.keyboard.press("Tab");
  await expect(row("README.md")).toBeFocused();

  await page.keyboard.press("F2");
  const name = tree.getByRole("textbox", { name: "New name for README.md" });
  await expect(name).toBeFocused();
  // The ending is left out of the selection, so typing replaces only the name.
  await page.keyboard.type("GUIDE");
  await expect(name).toHaveValue("GUIDE.md");
  await page.keyboard.press("Enter");
  await expect(row("GUIDE.md")).toBeFocused();
  expect(readFileSync(join(root, "GUIDE.md"), "utf8")).toBe("# Store\n");
  expect(onDisk("README.md")).toBe(false);
  await expect(page.getByRole("region", { name: "File GUIDE.md" })).toBeVisible();
  await tree.getByRole("button", { name: "Undo" }).click();
  await expect(row("README.md")).toBeVisible();
  await expect(page.getByRole("region", { name: "File README.md" })).toBeVisible();
});

test("an unsaved draft follows its file through a rename and is saved there", async ({ page }) => {
  const { row, tree } = await panel(page);
  await row("lib").click();
  await row("money.ts").click();
  await page.getByRole("textbox", { name: "Code editor: lib/money.ts" }).fill("draft\n");
  await row("money.ts").focus();
  await page.keyboard.press("F2");
  await tree.getByRole("textbox", { name: "New name for money.ts" }).fill("cash.ts");
  await page.keyboard.press("Enter");
  const code = page.getByRole("textbox", { name: "Code editor: lib/cash.ts" });
  await expect(code).toContainText("draft");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => readFileSync(join(root, "lib/cash.ts"), "utf8")).toBe("draft\n");
  expect(onDisk("lib/money.ts")).toBe(false);
});

test("a new file is named in the folder it goes in, with the folders it needs", async ({
  page,
}) => {
  const { tree, row } = await panel(page);
  await row("lib").click();
  await tree.getByRole("button", { name: "New file", exact: true }).click();
  const name = tree.getByRole("textbox", { name: "New file path" });
  await name.fill("money.ts");
  await expect(tree.getByRole("alert")).toHaveText("money.ts already exists here.");
  await name.fill("emails/receipt/send.ts");
  await expect(tree.getByText("Also creates emails / receipt")).toBeVisible();
  await page.screenshot({ path: "test-results/files-create.png" });
  await name.press("Enter");
  await expect(
    page.getByRole("textbox", { name: "Code editor: lib/emails/receipt/send.ts" }),
  ).toBeVisible();
  await expect(row("send.ts")).toBeVisible();
  expect(onDisk("lib/emails/receipt/send.ts")).toBe(true);
  // Escape leaves everything as it was.
  await tree.getByRole("button", { name: "New folder", exact: true }).click();
  await tree.getByRole("textbox", { name: "New folder path" }).press("Escape");
  await expect(tree.getByRole("textbox", { name: "New folder path" })).toHaveCount(0);
  await expect(tree).toBeVisible();
});

test("going into a folder leaves only its files, for searching and creating too", async ({
  page,
}) => {
  const { tree, row } = await panel(page);
  await row("lib").hover();
  await tree.getByRole("button", { name: "Go into lib" }).click();
  await expect(row("README.md")).toHaveCount(0);
  await expect(row("money.ts")).toBeVisible();
  const crumbs = tree.getByRole("navigation", { name: "Folder shown" });
  await expect(crumbs).toContainText("All folders/lib");
  await page.screenshot({ path: "test-results/files-enter.png" });
  await tree.getByRole("combobox").fill("ts");
  await expect(tree.getByRole("option")).toHaveCount(2);
  await tree.getByRole("combobox").press("Escape");
  await tree.getByRole("button", { name: "New file", exact: true }).click();
  await tree.getByRole("textbox", { name: "New file path" }).fill("tax.ts");
  await page.keyboard.press("Enter");
  await expect(row("tax.ts")).toBeVisible();
  expect(onDisk("lib/tax.ts")).toBe(true);
  // Closing the panel keeps the place.
  await tree.getByRole("button", { name: "Close files" }).click();
  await page.getByRole("button", { name: "Toggle project files" }).click();
  await expect(crumbs).toBeVisible();
  await crumbs.getByRole("button", { name: "All folders" }).click();
  await expect(row("lib")).toBeFocused();
  await expect(crumbs).toHaveCount(0);
});

test("folders stay pinned above their files, and a pinned one leads back to itself", async ({
  page,
}) => {
  const { tree, row } = await panel(page, { many: 50 });
  await row("apps").click();
  await row("src").click();
  await row("checkout").click();
  await row("step-49.ts").scrollIntoViewIfNeeded();
  const topOf = async (locator: Locator) => Math.round((await locator.boundingBox())?.y ?? -1);
  const top = (name: string) => topOf(row(name));
  const start = await topOf(tree.getByRole("tree"));
  expect([await top("apps/web"), await top("src"), await top("checkout")]).toEqual([
    start,
    start + 30,
    start + 60,
  ]);
  await page.screenshot({ path: "test-results/files-pinned.png" });
  await row("checkout").click();
  await expect(row("checkout")).toHaveAttribute("aria-expanded", "true");
  expect(await top("discount.ts")).toBe(start + 90);
  // Where it belongs, the same click closes it.
  await row("checkout").click();
  await expect(row("checkout")).toHaveAttribute("aria-expanded", "false");
});

test("the tree follows the open file, and the target button returns to it", async ({ page }) => {
  const { tree, row } = await panel(page);
  await expect(tree.getByRole("button", { name: "Show open file" })).toBeDisabled();
  await tree.getByRole("combobox").fill("discount");
  await tree.getByRole("option").click();
  await tree.getByRole("button", { name: "Clear search" }).click();
  await expect(row("discount.ts")).toBeVisible();
  await tree.getByRole("button", { name: "Collapse all" }).click();
  await expect(row("discount.ts")).toHaveCount(0);
  await tree.getByRole("button", { name: "Show open file" }).click();
  await expect(row("discount.ts")).toBeFocused();
});

test("the menu acts on what was clicked, and a deleted file can be brought back", async ({
  page,
}) => {
  const { tree, row } = await panel(page);
  await row("lib").click();
  await row("money.ts").click();
  await expect(page.getByRole("textbox", { name: "Code editor: lib/money.ts" })).toBeVisible();
  await row("money.ts").click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Open",
    "Add to chat",
    /^Copy path/,
    "Download",
    "New file here",
    "New folder here",
    /^Rename/,
    /^Delete/,
  ]);
  await page.screenshot({ path: "test-results/files-menu.png" });
  await menu.getByRole("menuitem", { name: /^Delete/ }).click();
  await expect(row("money.ts")).toHaveCount(0);
  // The menu acts once it has shut.
  await expect.poll(() => onDisk("lib/money.ts")).toBe(false);
  await expect(page.getByRole("textbox", { name: "Code editor: lib/money.ts" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/files-undo.png" });
  await tree.getByRole("button", { name: "Undo" }).click();
  await expect(row("money.ts")).toBeVisible();
  expect(readFileSync(join(root, "lib/money.ts"), "utf8")).toBe(FILES["lib/money.ts"]);

  // The "…" opens the same menu, and Rename keeps the cursor once the menu has closed.
  await row("money.ts").hover();
  await tree.getByRole("button", { name: "Actions for money.ts" }).click();
  await menu.getByRole("menuitem", { name: /^Rename/ }).click();
  await expect(tree.getByRole("textbox", { name: "New name for money.ts" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row("money.ts")).toBeFocused();

  // A folder asks first.
  page.once("dialog", (dialog) => dialog.dismiss());
  await row("public").click({ button: "right" });
  await menu.getByRole("menuitem", { name: /^Delete/ }).click();
  await expect(menu).toHaveCount(0);
  expect(onDisk("public/logo.txt")).toBe(true);
});

test("files are moved by dragging, several at once, and the move can be undone", async ({
  page,
}) => {
  const { tree, row } = await panel(page);
  await row("lib").click();
  await row("money.ts").click({ modifiers: ["ControlOrMeta"] });
  await row("dates.ts").click({ modifiers: ["ControlOrMeta"] });
  // Opening the folder did not choose it, or Delete would take all of it.
  await expect(tree.getByText("2 selected")).toBeVisible();
  await page.screenshot({ path: "test-results/files-selected.png" });
  await row("money.ts").dragTo(row("public"));
  await expect(tree.getByText("Moved 2 items to public")).toBeVisible();
  expect([onDisk("public/money.ts"), onDisk("public/dates.ts"), onDisk("lib/money.ts")]).toEqual([
    true,
    true,
    false,
  ]);
  await tree.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => onDisk("lib/money.ts") && onDisk("lib/dates.ts")).toBe(true);
  expect(onDisk("public/money.ts")).toBe(false);
});

test("a file dropped from the computer is copied in, and asks before replacing one", async ({
  page,
}) => {
  const { tree, row } = await panel(page);
  const drop = async (content: string) => {
    const data = await page.evaluateHandle((text) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([text], "logo.txt", { type: "text/plain" }));
      return transfer;
    }, content);
    // Taken on entering, or a file let go at once would open in the browser instead.
    const taken = await row("public").evaluate(
      (element, dataTransfer) =>
        !element.dispatchEvent(
          new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer }),
        ),
      data,
    );
    expect(taken).toBe(true);
    await row("public").dispatchEvent("dragover", { dataTransfer: data });
    await expect(tree.getByText("Copy 1 item to public")).toBeVisible();
    await row("public").dispatchEvent("drop", { dataTransfer: data });
  };
  page.once("dialog", (dialog) => dialog.dismiss());
  await drop("replaced");
  await expect(tree.getByText("Copying logo.txt…")).toHaveCount(0);
  expect(readFileSync(join(root, "public/logo.txt"), "utf8")).toBe("logo\n");
  page.once("dialog", (dialog) => dialog.accept());
  await drop("replaced");
  await expect(tree.getByText("Copied logo.txt to public")).toBeVisible();
  expect(readFileSync(join(root, "public/logo.txt"), "utf8")).toBe("replaced");
});

test("a file's path is added to the message being written, by menu or by dragging", async ({
  page,
}) => {
  const { row } = await panel(page);
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
  await chooseProvider(page);
  const message = page.getByLabel("Message Codex").filter({ visible: true });
  await expect(message).toBeEnabled();
  await message.fill("Look at");
  await row("lib").click();
  await row("money.ts").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to chat" }).click();
  await expect(message).toHaveValue("Look at lib/money.ts ");
  await expect(message).toBeFocused();
  await row("dates.ts").dragTo(message);
  await expect(message).toHaveValue("Look at lib/money.ts lib/dates.ts ");
});

test("changed files are marked in the tree and listed on their own", async ({ page }) => {
  const { tree, row } = await panel(page, { git: true });
  const changed = tree.getByRole("button", { name: /^Changed/ });
  await changed.click();
  await expect(tree.getByText("No changes since the last commit")).toBeVisible();
  writeFileSync(join(root, "lib/money.ts"), "changed\n");
  writeFileSync(join(root, "lib/tax.ts"), "new\n");
  rmSync(join(root, "public/logo.txt"));
  await tree.getByRole("button", { name: "Refresh file tree" }).click();
  await expect(tree.getByRole("treeitem")).toHaveCount(3);
  await expect(row("logo.txt")).toHaveAttribute("aria-disabled", "true");
  await page.screenshot({ path: "test-results/files-changed.png" });
  await row("money.ts").click();
  await expect(page.getByRole("textbox", { name: "Code editor: lib/money.ts" })).toBeVisible();
  await tree.getByRole("button", { name: "All files" }).click();
  await expect(row("money.ts")).toHaveAccessibleDescription("Modified");
  await expect(row("tax.ts")).toHaveAccessibleDescription("Added");
  await row("lib").click();
  await expect(row("lib")).toHaveAccessibleDescription("2 changed files");
  await page.screenshot({ path: "test-results/files-marked.png" });
});

test.describe("on a touch screen", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("every row shows that it has actions", async ({ page }) => {
    const { tree } = await panel(page);
    const actions = tree.getByRole("button", { name: "Actions for lib" });
    await expect(actions).toBeVisible();
    await page.screenshot({ path: "test-results/files-touch.png" });
    await actions.tap();
    await page.getByRole("menuitem", { name: /^Go into folder/ }).tap();
    await expect(tree.getByRole("navigation", { name: "Folder shown" })).toContainText("lib");
  });

  test("a long press opens the menu of the row pressed, not of the last one", async ({ page }) => {
    const { tree, row } = await panel(page);
    await tree.getByRole("button", { name: "Actions for README.md" }).tap();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem", { name: "Open", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);

    const box = await row("lib").boundingBox();
    if (!box) throw new Error("Expected the folder's row");
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + 60, y: box.y + box.height / 2 }],
    });
    await expect(menu).toBeVisible();
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(menu.getByRole("menuitem", { name: /^Go into folder/ })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Open", exact: true })).toHaveCount(0);
    page.once("dialog", (dialog) => {
      expect(dialog.message()).toContain("Delete the folder lib");
      void dialog.dismiss();
    });
    await menu.getByRole("menuitem", { name: /^Delete/ }).tap();
    await expect(menu).toHaveCount(0);
    expect([onDisk("README.md"), onDisk("lib/money.ts")]).toEqual([true, true]);
  });
});
