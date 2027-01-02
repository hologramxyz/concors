import { seedProject } from "./support/projects.ts";
import { test, expect } from "@playwright/test";
import { signedIn } from "./signed-in.ts";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page, Locator } from "@playwright/test";
import { chooseProvider } from "./support/agents.ts";
import { tab } from "./support/tabs.ts";

async function bounds(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("Expected a visible element");
  return rect;
}
async function project(page: Page) {
  const root = mkdtempSync(join(tmpdir(), "concors-file-ui-"));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "main.ts"), "export const answer = 42;\nconsole.log(answer);\n");
  writeFileSync(
    join(root, "README.md"),
    "# Project files\n\nOpen [the source](src/main.ts#L2).\n\n<script>window.bad = true</script>\n",
  );
  writeFileSync(join(root, "example.ts"), "const example = true;\n");
  await signedIn(page);
  await page.goto("/");
  await seedProject(page, "File browser test", root);
  await expect(page.getByRole("heading", { name: "File browser test", exact: true })).toBeVisible();
  return root;
}
async function openSource(page: Page) {
  await page.getByRole("button", { name: "Toggle project files" }).click();
  const tree = page.getByRole("complementary", { name: "Project files" });
  await tree.getByRole("treeitem", { name: "src", exact: true }).click();
  await tree.getByRole("treeitem", { name: "main.ts", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Code editor: src/main.ts" })).toBeVisible();
  return tree;
}

test("first source open skips the plain-text fallback when the editor was preloaded", async ({
  page,
}) => {
  const root = await project(page);
  try {
    const editorChunk = page.waitForResponse(/\/assets\/code-editor-[^/]+\.js$/);
    await page.getByRole("button", { name: "Toggle project files" }).click();
    const response = await editorChunk;
    await page.evaluate(async (url) => {
      await import(url);
    }, response.url());
    const sourceFallback = await page.evaluateHandle(() => {
      const state = { shown: false };
      const observer = new MutationObserver((records) => {
        state.shown ||= records.some((record) =>
          [...record.addedNodes].some(
            (node) =>
              node instanceof HTMLElement &&
              (node.matches('pre[aria-label="Source of src/main.ts"]') ||
                node.querySelector('pre[aria-label="Source of src/main.ts"]') !== null),
          ),
        );
      });
      observer.observe(document.body, { childList: true, subtree: true });
      return state;
    });

    const tree = page.getByRole("complementary", { name: "Project files" });
    await tree.getByRole("treeitem", { name: "src", exact: true }).click();
    await tree.getByRole("treeitem", { name: "main.ts", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Code editor: src/main.ts" })).toBeVisible();
    expect(await sourceFallback.evaluate((state) => state.shown)).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("desktop reopens cached folders without another listing request", async ({ page }) => {
  let sourceRequests = 0;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => socket.send(raw));
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (
        message.type === "file.request" &&
        message.operation.kind === "list" &&
        message.operation.path === "src"
      )
        sourceRequests++;
      server.send(raw);
    });
  });
  const root = await project(page);
  try {
    await page.getByRole("button", { name: "Toggle project files" }).click();
    const tree = page.getByRole("complementary", { name: "Project files" });
    const folder = tree.getByRole("treeitem", { name: "src", exact: true });
    await folder.click();
    const main = tree.getByRole("treeitem", { name: "main.ts", exact: true });
    await expect(main).toBeVisible();
    await folder.click();
    await folder.click();
    await expect(main).toBeVisible();
    await expect(tree.getByRole("group", { name: "src", exact: true })).toHaveAttribute(
      "aria-busy",
      "false",
    );
    expect(sourceRequests).toBe(1);
    await expect(tree.getByText("Loading files", { exact: false })).toHaveCount(0);
    writeFileSync(join(root, "src", "added.ts"), "export const added = true;\n");
    await tree.getByRole("button", { name: "Refresh file tree" }).click();
    await expect(tree.getByRole("treeitem", { name: "added.ts", exact: true })).toBeVisible();
    expect(sourceRequests).toBe(2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("copy reports unavailable clipboard access and recovers without page errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  });
  const root = await project(page);
  try {
    await openSource(page);
    await page.getByRole("button", { name: "Copy file", exact: true }).click();
    const failed = page.getByRole("button", { name: "Copy failed; try again", exact: true });
    await expect(failed).toBeVisible();
    expect(errors).toEqual([]);

    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async () => {
            throw new DOMException("Denied", "NotAllowedError");
          },
        },
      });
    });
    await failed.click();
    await expect(failed).toBeVisible();
    expect(errors).toEqual([]);

    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            sessionStorage.setItem("audit-clipboard", text);
          },
        },
      });
    });
    await failed.click();
    await expect(page.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("audit-clipboard"))).toContain(
      "answer = 42",
    );

    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    });
    await page.getByRole("button", { name: "Copied", exact: true }).click();
    await expect(failed).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("file polling recovers read warnings without losing drafts or hiding failed saves", async ({
  page,
}) => {
  test.setTimeout(45_000);
  let failReads = false;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (
        message.type === "file.request" &&
        message.operation.path === "src/main.ts" &&
        ((failReads && message.operation.kind === "read") || message.operation.kind === "write")
      ) {
        socket.send(
          JSON.stringify({
            type: "file.result",
            requestId: message.requestId,
            outcome: {
              status: "error",
              message:
                message.operation.kind === "write"
                  ? "Permission denied while saving"
                  : "The file is temporarily unavailable",
            },
          }),
        );
        return;
      }
      server.send(raw);
    });
  });
  const root = await project(page);
  try {
    await openSource(page);
    const code = page.getByRole("textbox", { name: "Code editor: src/main.ts" });
    await code.fill("my unsaved draft");
    failReads = true;
    await expect(page.getByRole("alert")).toContainText("The file is temporarily unavailable", {
      timeout: 10_000,
    });
    failReads = false;
    await expect(page.getByRole("alert")).toHaveCount(0, { timeout: 10_000 });
    await expect(code).toContainText("my unsaved draft");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Permission denied while saving");
    expect(readFileSync(join(root, "src/main.ts"), "utf8")).toContain("answer = 42");
    writeFileSync(join(root, "src/main.ts"), "An external edit after the failed save\n");
    await expect(
      page.getByText("This file changed on the machine. Your version is kept."),
    ).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole("alert")).toContainText("Permission denied while saving");
    await expect(code).toContainText("my unsaved draft");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("browse, edit, preserve drafts across file tabs, preview Markdown and follow links", async ({
  page,
}) => {
  const root = await project(page);
  try {
    const tree = await openSource(page);
    const code = page.getByRole("textbox", { name: "Code editor: src/main.ts" });
    await code.fill("export const answer = 43;\nconsole.log(answer);\n");
    await tree.getByRole("treeitem", { name: "README.md", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Project files" })).toBeVisible();
    await page.getByRole("link", { name: "the source" }).click();
    await expect(code).toContainText("43");
    await expect(page.getByRole("button", { name: /^main.ts/, pressed: true })).toHaveCount(1);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => readFileSync(join(root, "src/main.ts"), "utf8")).toContain("43");
    await expect(page.getByText("Unsaved changes", { exact: true })).toHaveCount(0);
    await code.fill("manual draft");
    page.once("dialog", (dialog) => dialog.dismiss());
    await page.getByRole("button", { name: "Close src/main.ts file" }).click();
    await expect(code).toContainText("manual draft");
    await page.screenshot({ path: "test-results/files-desktop.png" });
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Close src/main.ts file" }).click();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an open file shows an agent's edit by itself while nothing is typed in it", async ({
  page,
}) => {
  const root = await project(page);
  try {
    await openSource(page);
    const code = page.getByRole("textbox", { name: "Code editor: src/main.ts" });
    await expect(code).toContainText("export const answer = 42;");
    writeFileSync(join(root, "src/main.ts"), "export const answer = 43;\n");
    // No "changed on the machine" notice to act on: the tab now shows the file as it is.
    // Allow a full five-second poll plus the read and render.
    await expect(code).toContainText("export const answer = 43;", { timeout: 10_000 });
    await expect(
      page.getByText("This file changed on the machine. Your version is kept."),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a clean file refresh does not expand the editor selection", async ({ page }) => {
  const root = await project(page);
  try {
    await openSource(page);
    const code = page.getByRole("textbox", { name: "Code editor: src/main.ts" });
    await code.press("Control+Home");
    await code.press("ArrowRight");
    await code.press("Shift+ArrowRight");
    writeFileSync(join(root, "src/main.ts"), "export const answer = 43;\nconsole.log(answer);\n");
    await expect(code).toContainText("export const answer = 43;", { timeout: 10_000 });
    await page.keyboard.insertText("X");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(() => readFileSync(join(root, "src/main.ts"), "utf8"))
      .toBe("eXport const answer = 43;\nconsole.log(answer);\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a clean file refresh adopts changed line endings", async ({ page }) => {
  const root = await project(page);
  const file = join(root, "src/main.ts");
  try {
    writeFileSync(file, "first\r\nsecond\r\n");
    await openSource(page);
    const code = page.getByRole("textbox", { name: "Code editor: src/main.ts" });
    const lines = code.locator(".cm-line");
    await expect(lines.nth(1)).toHaveText("second");
    writeFileSync(file, "first\nupdated\n");
    await expect(lines.nth(1)).toHaveText("updated", { timeout: 10_000 });
    await code.press("Control+End");
    await page.keyboard.insertText("third");
    await code.press("Enter");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => readFileSync(file, "utf8")).toBe("first\nupdated\nthird\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a clean file refresh keeps a selection on text shifted by an external insertion", async ({
  page,
}) => {
  const root = await project(page);
  const file = join(root, "src/main.ts");
  try {
    await openSource(page);
    const code = page.getByRole("textbox", { name: "Code editor: src/main.ts" });
    await code.press("Control+Home");
    await code.press("ArrowRight");
    await code.press("Shift+ArrowRight");
    const prefix = "// Added externally\n";
    writeFileSync(file, prefix + readFileSync(file, "utf8"));
    await expect(code).toContainText("// Added externally", { timeout: 10_000 });
    await page.keyboard.insertText("X");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(() => readFileSync(file, "utf8"))
      .toBe(prefix + "eXport const answer = 42;\nconsole.log(answer);\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a clean file refresh collapses selection rather than selecting similar text", async ({
  page,
}) => {
  const root = await project(page);
  const file = join(root, "src/main.ts");
  try {
    writeFileSync(file, "before\ncat\nafter\n");
    await openSource(page);
    const code = page.getByRole("textbox", { name: "Code editor: src/main.ts" });
    await code.press("Control+Home");
    await code.press("ArrowDown");
    await code.press("Shift+End");
    writeFileSync(file, "revised first line\nbobcat\nrevised last line\n");
    await expect(code).toContainText("revised last line", { timeout: 10_000 });
    await page.keyboard.insertText("!");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(() => readFileSync(file, "utf8"))
      .toBe("revised! first line\nbobcat\nrevised last line\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a clean file refresh still recognizes every line in mixed endings", async ({ page }) => {
  const root = await project(page);
  const file = join(root, "src/main.ts");
  try {
    await openSource(page);
    const code = page.getByRole("textbox", { name: "Code editor: src/main.ts" });
    writeFileSync(file, "first\r\nsecond\nthird\n");
    await expect(code.locator(".cm-line").nth(2)).toHaveText("third", { timeout: 10_000 });
    await code.press("Control+Home");
    await code.press("ArrowDown");
    await page.keyboard.insertText("new ");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => readFileSync(file, "utf8")).toBe("first\r\nnew second\nthird\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("agent edits produce a conflict and Vim saves use the file service", async ({ page }) => {
  const root = await project(page);
  try {
    await openSource(page);
    const code = page.getByRole("textbox", { name: "Code editor: src/main.ts" });
    await code.fill("my draft");
    writeFileSync(join(root, "src/main.ts"), "agent changed this");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByText("This file changed on the machine. Your version is kept."),
    ).toBeVisible();
    expect(readFileSync(join(root, "src/main.ts"), "utf8")).toBe("agent changed this");
    await expect(code).toContainText("my draft");
    await page.getByRole("button", { name: "Compare with disk" }).click();
    await expect(page.getByText("agent changed this", { exact: true })).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Keep my draft", exact: true }).click();
    await page.getByRole("button", { name: "Vim", exact: true }).click();
    await code.click();
    await page.keyboard.press("Escape");
    await page.keyboard.type(":w");
    await page.keyboard.press("Enter");
    await expect.poll(() => readFileSync(join(root, "src/main.ts"), "utf8")).toBe("my draft");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("file drawer and editor fit a narrow viewport", async ({ page }) => {
  const root = await project(page);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await openSource(page);
    await expect(page.getByRole("complementary", { name: "Project files" })).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Code editor: src/main.ts" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(overflow).toBe(false);
    await page.screenshot({ path: "test-results/files-mobile.png" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("agent file links open Markdown and code tabs without leaving the workspace", async ({
  page,
}) => {
  const root = await project(page);
  try {
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByLabel("Message Codex").filter({ visible: true })).toBeEnabled();
    await page.getByLabel("Message Codex").filter({ visible: true }).fill("file-links");
    await page.getByLabel("Message Codex").filter({ visible: true }).press("Enter");
    await expect(page.getByText("the screenshot", { exact: true })).toHaveAttribute(
      "title",
      "Outside this project: /tmp/concors-shot.png",
    );
    // A press says the same, for a phone, where nothing hovers.
    await page.getByRole("button", { name: "the screenshot", exact: true }).click();
    await expect(page.locator("[data-link-note]")).toContainText(
      "Outside this project, so it cannot open here./tmp/concors-shot.png",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByRole("link", { name: "the screenshot" })).toHaveCount(0);
    await page.getByRole("link", { name: "the README", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Project files", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Edit source", exact: true }).click();
    const markdown = page.getByRole("textbox", { name: "Code editor: README.md" });
    await markdown.fill("# Edited readme\n");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(() => readFileSync(join(root, "README.md"), "utf8"))
      .toBe("# Edited readme\n");
    await tab(page, 1).click();
    await page.getByRole("link", { name: "the code", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Code editor: src/main.ts" })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("files an agent names in plain text open like links", async ({ page }) => {
  const root = await project(page);
  mkdirSync(join(root, "notes"), { recursive: true });
  writeFileSync(join(root, "notes", "plan.md"), "# Plan\n");
  writeFileSync(join(root, "notes", "todo.md"), "# Todo\n");
  writeFileSync(
    join(root, "notes", "shot.png"),
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  );
  // One byte past what a reply's copies may weigh.
  writeFileSync(join(root, "notes", "big.log"), Buffer.alloc(20 * 1024 * 1024 + 1, "x"));
  try {
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByLabel("Message Codex").filter({ visible: true })).toBeEnabled();
    await page.getByLabel("Message Codex").filter({ visible: true }).fill("file-mentions");
    await page.getByLabel("Message Codex").filter({ visible: true }).press("Enter");
    await expect(page.getByText(/Built on Node\.js/)).toBeVisible();
    // Words that only look like files, and files outside the project, stay as written.
    await expect(page.getByRole("link", { name: "Node.js" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "/tmp/concors-shot.png" })).toHaveCount(0);
    await page.getByRole("link", { name: "notes/plan.md", exact: true }).click();
    await expect(page.getByRole("region", { name: "File notes/plan.md" })).toBeVisible();
    await tab(page, 1).click();
    await page.getByRole("link", { name: "src/main.ts", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Code editor: src/main.ts" })).toBeVisible();
    await tab(page, 1).click();
    // A bare name is looked for, as a link written from another folder is.
    await page.getByRole("link", { name: "todo.md", exact: true }).click();
    await expect(page.getByRole("region", { name: "File notes/todo.md" })).toBeVisible();
    await tab(page, 1).click();
    // Once the file is gone, its link opens the copy kept when the reply completed.
    rmSync(join(root, "notes", "todo.md"));
    await page.getByRole("link", { name: "todo.md", exact: true }).click();
    const kept = page.getByRole("dialog", { name: "todo.md" });
    // Read as Markdown, as the file's own tab showed it.
    await expect(kept.getByRole("heading", { name: "Todo", exact: true })).toBeVisible();
    await expect(kept).not.toContainText("# Todo");
    await page.keyboard.press("Escape");
    // While the file is still there, its menu offers the copy the reply kept, which the file may
    // no longer match; the link itself keeps opening the file.
    writeFileSync(join(root, "notes", "plan.md"), "# Changed\n");
    const plan = page.getByRole("link", { name: "notes/plan.md", exact: true });
    await plan.click({ button: "right" });
    await page
      .getByRole("menu")
      .getByRole("menuitem", { name: "Open copy from this reply", exact: true })
      .click();
    const copy = page.getByRole("dialog", { name: "plan.md" });
    await expect(copy.getByRole("heading", { name: "Plan", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(copy).toHaveCount(0);
    // The link is a new element after the copy closes: the keyboard is put back on it.
    await expect(plan).toBeFocused();
    // A file too large to keep says so once it is gone, rather than only "Not found".
    rmSync(join(root, "notes", "big.log"));
    await page.getByRole("link", { name: "notes/big.log", exact: true }).click();
    await expect(page.locator("[data-link-note]")).toHaveText(
      "This file is gone. No copy was kept: a reply keeps 20 MB of files.",
    );
    await page.keyboard.press("Escape");
    // A kept image is drawn, not only offered as a download.
    rmSync(join(root, "notes", "shot.png"));
    await page.getByRole("link", { name: "notes/shot.png", exact: true }).click();
    const image = page
      .getByRole("dialog", { name: "shot.png" })
      .getByRole("img", { name: "shot.png" });
    await expect(image).toBeVisible();
    expect(await image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a link written from a folder the agent moved into still finds the file", async ({ page }) => {
  const root = await project(page);
  // The agent worked in render/ and wrote its link from there; the chat started at the root.
  mkdirSync(join(root, "render", "clips"), { recursive: true });
  writeFileSync(join(root, "render", "clips", "render.txt"), "rendered\n");
  try {
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByLabel("Message Codex").filter({ visible: true })).toBeEnabled();
    await page.getByLabel("Message Codex").filter({ visible: true }).fill("nested-link");
    await page.getByLabel("Message Codex").filter({ visible: true }).press("Enter");
    const link = page.getByRole("link", { name: "the clip", exact: true });

    await link.click({ button: "right" });
    const saved = page.waitForEvent("download");
    await page.getByRole("menu").getByRole("menuitem", { name: "Download", exact: true }).click();
    const download = await saved;
    expect(download.suggestedFilename()).toBe("render.txt");
    expect(readFileSync(await download.path(), "utf8")).toBe("rendered\n");

    await link.click();
    await expect(
      page.getByRole("textbox", { name: "Code editor: render/clips/render.txt" }),
    ).toBeVisible();
    await expect(page.getByText("not found")).toHaveCount(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("right-clicking an agent's file link offers Concors actions, and Download saves the file", async ({
  page,
}) => {
  const root = await project(page);
  try {
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByLabel("Message Codex").filter({ visible: true })).toBeEnabled();
    await page.getByLabel("Message Codex").filter({ visible: true }).fill("file-links");
    await page.getByLabel("Message Codex").filter({ visible: true }).press("Enter");
    const link = page.getByRole("link", { name: "the code", exact: true });
    // Selected link text is where the webview's own menu used to appear, with a Download Linked
    // File that could not work; the app's menu replaces it and keeps Copy for the selection.
    await link.selectText();
    await link.click({ button: "right" });
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Copy",
      "Open file",
      "Download",
      "Copy path",
    ]);
    const saved = page.waitForEvent("download");
    await menu.getByRole("menuitem", { name: "Download", exact: true }).click();
    const download = await saved;
    expect(download.suggestedFilename()).toBe("main.ts");
    expect(readFileSync(await download.path(), "utf8")).toBe(
      readFileSync(join(root, "src", "main.ts"), "utf8"),
    );
    await expect(page.getByRole("status").filter({ hasText: "Saved to Downloads" })).toBeVisible();
    // A file past the 20 MB a single message carries, such as a video, arrives in pieces.
    const video = Buffer.alloc(25 * 1024 * 1024);
    for (let i = 0; i < video.length; i += 1024) video[i] = (i / 1024) % 251;
    writeFileSync(join(root, "src", "main.ts"), video);
    await expect(page.getByRole("status").filter({ hasText: "Saved to Downloads" })).toHaveCount(0);
    await link.click({ button: "right" });
    const large = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "Download", exact: true }).click();
    expect(readFileSync(await (await large).path()).equals(video)).toBe(true);
    await expect(page.getByRole("status").filter({ hasText: "Saved to Downloads" })).toBeVisible();
    writeFileSync(join(root, "src", "main.ts"), "export const answer = 42;\n");
    // Open still opens the tab in place.
    await link.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open file", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Code editor: src/main.ts" })).toBeVisible();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an image Codex generates shows inline in its reply and opens full size", async ({ page }) => {
  const root = await project(page);
  try {
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByLabel("Message Codex").filter({ visible: true })).toBeEnabled();
    await page.getByLabel("Message Codex").filter({ visible: true }).fill("generate-image");
    await page.getByLabel("Message Codex").filter({ visible: true }).press("Enter");
    const image = page.getByRole("button", { name: "Open A brand library", exact: true });
    await expect(image).toHaveAttribute("data-inline-image", "ready");
    await image.click();
    await expect(page.getByRole("dialog", { name: "A brand library" })).toBeVisible();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("agent replies show the images they embed inline and open them full size", async ({
  page,
}) => {
  const root = await project(page);
  try {
    writeFileSync(
      join(root, "shot.png"),
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    );
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByLabel("Message Codex").filter({ visible: true })).toBeEnabled();
    await page.getByLabel("Message Codex").filter({ visible: true }).fill("show-image");
    await page.getByLabel("Message Codex").filter({ visible: true }).press("Enter");
    const image = page.getByRole("button", { name: "Open The pricing page", exact: true });
    await expect(image).toHaveAttribute("data-inline-image", "ready");
    await expect(page.getByText("a missing one", { exact: true })).toHaveAttribute(
      "title",
      "Image not available: gone.png",
    );
    await image.click();
    await expect(page.getByRole("dialog", { name: "The pricing page" })).toBeVisible();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("files behave as a full-height resizable sidebar with readable type", async ({ page }) => {
  const root = await project(page);
  try {
    const toggle = page.getByRole("button", { name: "Toggle project files" });
    const before = await bounds(toggle);
    const tree = await openSource(page);
    await expect.poll(async () => Math.round((await bounds(tree)).width)).toBe(320);
    const rect = await bounds(tree);
    expect(rect.y).toBe(0);
    expect(rect.height).toBe(page.viewportSize()?.height);
    // The toggle stays beside the tabs, left of the sidebar it opened.
    const after = await bounds(toggle);
    expect(after.y).toBe(before.y);
    expect(after.x + after.width).toBeLessThanOrEqual(rect.x);
    const fontSize = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((node) => getComputedStyle(node).fontSize);
    expect(
      await tree
        .getByRole("treeitem", { name: "src", exact: true })
        .evaluate((node) => getComputedStyle(node).fontSize),
    ).toBe("14px");
    expect(await fontSize('[aria-label="Project tabs"] button')).toBe("14px");
    expect(await fontSize(".cm-content")).toBe("14px");
    await page.screenshot({ path: "test-results/files-sidebar.png" });
    const handle = page.getByRole("separator", { name: "Resize files sidebar" });
    const grip = await bounds(handle);
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 100);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2 - 100, grip.y + 100, { steps: 8 });
    await page.mouse.up();
    await expect(handle).toHaveAttribute("aria-valuenow", "420");
    await handle.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(handle).toHaveAttribute("aria-valuenow", "436");
    await page.getByRole("button", { name: "Close files", exact: true }).click();
    await expect(tree).toHaveCount(0);
    await expect(toggle).toBeFocused();
    await toggle.click();
    await expect(handle).toHaveAttribute("aria-valuenow", "436");
    await expect(tree.getByRole("treeitem", { name: "main.ts", exact: true })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("concors.files.sidebar-width")))
      .toBe("436");
    await page.reload();
    await toggle.click();
    await expect(handle).toHaveAttribute("aria-valuenow", "436");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await tree.evaluate((node) => getComputedStyle(node).transitionDuration)).toBe("0s");
    await handle.press("Home");
    await expect(handle).toHaveAttribute("aria-valuenow", "240");
    await handle.dblclick();
    await expect(handle).toHaveAttribute("aria-valuenow", "320");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a slow editor download shows the file immediately instead of a loading-editor message", async ({
  page,
}) => {
  let release!: () => void;
  const download = new Promise<void>((resolve) => {
    release = resolve;
  });
  // The editor's lazy chunk: its source module from a dev server, its hashed bundle from a build.
  await page.route(
    /\/(files\/code-editor\.tsx|assets\/code-editor-[\w-]+\.js)(\?.*)?$/,
    async (route) => {
      await download;
      await route.continue();
    },
  );
  const root = await project(page);
  try {
    await page.getByRole("button", { name: "Toggle project files" }).click();
    const tree = page.getByRole("complementary", { name: "Project files" });
    await tree.getByRole("treeitem", { name: "src", exact: true }).click();
    await tree.getByRole("treeitem", { name: "main.ts", exact: true }).click();
    await expect(page.getByLabel("Source of src/main.ts")).toContainText(
      "export const answer = 42;",
    );
    await expect(page.getByText("Loading editor…", { exact: true })).toHaveCount(0);
    release();
    await expect(page.getByRole("textbox", { name: "Code editor: src/main.ts" })).toBeVisible();
  } finally {
    release();
    rmSync(root, { recursive: true, force: true });
  }
});

test("file actions create entries, toggle hidden files and refresh expanded folders", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const root = await project(page);
  try {
    writeFileSync(join(root, ".env"), "EXAMPLE=demo\n");
    const tree = await openSource(page);
    const iconSize = (locator: Locator) =>
      locator.locator("svg").evaluate((icon) => getComputedStyle(icon).width);
    const expectedSize = await iconSize(page.getByRole("button", { name: "Toggle project files" }));
    for (const name of [
      "Close files",
      "New file",
      "New folder",
      "Show hidden files",
      "Refresh file tree",
    ]) {
      const button = tree.getByRole("button", { name, exact: true });
      expect(await iconSize(button)).toBe(expectedSize);
      await expect(button).not.toHaveAttribute("title");
    }
    await tree.getByRole("button", { name: "Refresh file tree", exact: true }).hover();
    await expect(page.getByRole("tooltip")).toContainText("Refresh file tree");
    await page.mouse.move(0, 0);
    const close = await bounds(tree.getByRole("button", { name: "Close files" }));
    const actions = await bounds(tree.getByRole("group", { name: "File actions" }));
    expect(actions.y).toBeGreaterThanOrEqual(close.y + close.height);
    await expect(tree.getByText(root, { exact: true })).toHaveCount(0);
    await expect(tree.getByRole("treeitem", { name: ".env", exact: true })).toHaveCount(0);
    await tree.getByRole("button", { name: "Show hidden files" }).click();
    await expect(tree.getByRole("treeitem", { name: ".env", exact: true })).toBeVisible();
    await tree.getByRole("button", { name: "Hide hidden files" }).click();
    await expect(tree.getByRole("treeitem", { name: ".env", exact: true })).toHaveCount(0);
    await tree.getByRole("button", { name: "New folder", exact: true }).click();
    await tree.getByLabel("New folder path").fill("/notes");
    await tree.getByLabel("New folder path").press("Enter");
    await expect(tree.getByRole("treeitem", { name: "notes", exact: true })).toBeVisible();
    expect(statSync(join(root, "notes")).isDirectory()).toBe(true);
    await tree.getByRole("button", { name: "New file", exact: true }).click();
    await tree.getByLabel("New file path").fill("new.ts");
    await tree.getByLabel("New file path").press("Enter");
    const editor = page.getByRole("textbox", { name: "Code editor: notes/new.ts" });
    await expect(editor).toBeVisible();
    await editor.fill("export const created = true;\n");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(() => readFileSync(join(root, "notes/new.ts"), "utf8"))
      .toContain("created = true");
    await expect(tree.getByRole("treeitem", { name: "new.ts", exact: true })).toBeVisible();
    await tree.getByRole("button", { name: "New file", exact: true }).click();
    await tree.getByLabel("New file path").fill("/notes/new.ts");
    await expect(tree.getByRole("alert")).toContainText("new.ts already exists here.");
    await tree.getByLabel("New file path").press("Enter");
    expect(readFileSync(join(root, "notes/new.ts"), "utf8")).toContain("created = true");
    await tree.getByLabel("New file path").press("Escape");
    writeFileSync(join(root, "src", "from-agent.ts"), "// new agent file\n");
    await tree.getByRole("button", { name: "Refresh file tree" }).click();
    await expect(tree.getByRole("treeitem", { name: "from-agent.ts", exact: true })).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: "new.ts", exact: true })).toBeVisible();
    await page.screenshot({ path: "test-results/files-actions.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await tree.getByRole("button", { name: "New folder", exact: true }).click();
    await expect(tree.getByLabel("New folder path")).toBeVisible();
    expect(await tree.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ path: "test-results/files-actions-mobile.png" });
    await tree.getByLabel("New folder path").press("Escape");
    await expect(tree).toBeVisible();
    await expect(tree.getByRole("treeitem", { name: "new.ts", exact: true })).toBeFocused();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
