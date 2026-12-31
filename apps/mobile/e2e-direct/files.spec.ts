import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { execFileSync } from "node:child_process";
import {
  mobileDesktopSocket,
  mobileDirectSocket,
} from "../../../e2e/support/mobile-direct-ports.cjs";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import { swipe } from "../e2e/support/swipe";
import { chooseProvider } from "../../../e2e/support/agents.ts";
import { samplePdf } from "../../../e2e/support/pdf";

async function setup(page: Page, projectName = "Mobile file test", favicon = false) {
  const root = await mkdtemp(join(tmpdir(), "concors-mobile-files-"));
  await mkdir(join(root, "src"));
  await writeFile(join(root, "src/main.ts"), "export const answer = 42;\nconsole.log(answer);\n");
  await writeFile(
    join(root, "README.md"),
    "# Mobile project files\n\nOpen [the source](src/main.ts#L2).\n",
  );
  await writeFile(join(root, ".hidden"), "private fixture\n");
  if (favicon) {
    execFileSync("git", ["-C", root, "init", "--quiet"]);
    await writeFile(
      join(root, "favicon.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="blue" d="M0 0h16v16H0z"/></svg>',
    );
  }
  const desktop = new DaemonConnection({
    endpoint: describeDaemonEndpoint(mobileDesktopSocket),
    client: { kind: "desktop", name: "mobile-file-control", version: "0.1.0" },
  });
  const off = desktop.subscribeWorkspace(() => undefined);
  await desktop.connect();
  await expect.poll(() => desktop.workspace?.machineId).toBeTruthy();
  const snapshot = desktop.workspace;
  if (!snapshot) throw new Error("Daemon project was not received");
  const projectId = crypto.randomUUID(),
    tabId = crypto.randomUUID(),
    paneId = crypto.randomUUID();
  const execute = async (
    operation: Parameters<DaemonConnection["executeWorkspace"]>[0]["operation"],
  ) => {
    const result = await desktop.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: snapshot.epoch,
      operation,
    });
    expect(result.outcome.status).toBe("accepted");
  };
  await execute({ kind: "project.add", projectId, name: projectName, directory: root });
  const project = desktop.workspace?.projects.find((item) => item.id === projectId);
  if (!project) throw new Error("Test project was not created");
  await execute({
    kind: "tab.create",
    projectId,
    expectedVersion: project.version,
    tabId,
    paneId,
    name: "File review",
    profile: "chat",
  });
  await page.goto(
    `/session?machineId=${snapshot.machineId}&projectId=${projectId}&tabId=${tabId}&paneId=${paneId}`,
  );
  await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
  const ui = page.frameLocator('iframe[title="Concors project"]');
  await chooseProvider(ui);
  await expect(ui.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
  return {
    root,
    desktop,
    ui,
    tabId,
    paneId,
    cleanup: async () => {
      desktop.disconnect();
      off();
      await rm(root, { recursive: true, force: true });
    },
  };
}

test("mobile PDFs render offline, fit the phone, zoom and release distant page bitmaps", async ({
  page,
}) => {
  const { ui, root, cleanup } = await setup(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await writeFile(join(root, "review.pdf"), samplePdf(12));
    await writeFile(join(root, "damaged.pdf"), "%PDF-1.4\nnot a valid document");
    await ui.getByRole("button", { name: "Project files", exact: true }).click();
    await ui.getByRole("treeitem", { name: "review.pdf", exact: true }).click();
    const pdf = ui.getByRole("region", { name: "File review.pdf", exact: true });
    const first = pdf.getByLabel("Page 1", { exact: true });
    await expect
      .poll(
        () =>
          first.evaluate((canvas: HTMLCanvasElement) => {
            if (!canvas.width) return false;
            const pixel = canvas
              .getContext("2d")
              ?.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
            return (pixel?.[0] ?? 0) > 200 && (pixel?.[1] ?? 255) < 60 && (pixel?.[2] ?? 255) < 60;
          }),
        { timeout: 15_000 },
      )
      .toBe(true);
    await expect(pdf.getByText("Open PDFs from the Concors desktop app.")).toHaveCount(0);
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await expect
        .poll(() => pdf.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        .toBe(true);
      expect(
        await first.evaluate((canvas: HTMLCanvasElement) => canvas.width * canvas.height),
      ).toBeLessThanOrEqual(2048 * 2048);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: test.info().outputPath("mobile-pdf-pages.png") });
    await pdf.getByRole("button", { name: "Zoom in", exact: true }).click();
    await expect(
      pdf.getByRole("button", { name: "Zoom 110%, reset to fit", exact: true }),
    ).toBeVisible();
    const pages = pdf.getByLabel("Pages of review.pdf", { exact: true });
    const box = await pages.boundingBox();
    if (!box) throw new Error("PDF pages are missing");
    await swipe(page, { x: box.x + 100, y: box.y + 160 }, { x: box.x + 240, y: box.y + 160 });
    await expect(ui.locator(".mobile-shell")).toHaveAttribute("data-files-open", "true");
    await pages.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const last = pdf.getByLabel("Page 12", { exact: true });
    await expect
      .poll(() => last.evaluate((canvas: HTMLCanvasElement) => canvas.width))
      .toBeGreaterThan(0);
    await expect.poll(() => first.evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBe(0);
    await pages.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect
      .poll(() => first.evaluate((canvas: HTMLCanvasElement) => canvas.width))
      .toBeGreaterThan(0);
    await ui.getByRole("button", { name: "Browse project directory", exact: true }).click();
    await ui.getByRole("treeitem", { name: "damaged.pdf", exact: true }).click();
    await expect(
      ui.getByRole("region", { name: "File damaged.pdf", exact: true }).getByRole("alert"),
    ).toContainText("could not be read");
    expect(errors).toEqual([]);
  } finally {
    await cleanup();
  }
});

test("mobile file syntax follows theme changes while retaining its draft", async ({ page }) => {
  const { ui, cleanup } = await setup(page, "Mobile code themes");
  try {
    await ui.getByRole("button", { name: "Project files", exact: true }).click();
    const files = ui.getByRole("region", { name: "Project files", exact: true });
    await files.getByRole("treeitem", { name: "src", exact: true }).click();
    await files.getByRole("treeitem", { name: "main.ts", exact: true }).click();
    const editor = files.getByRole("textbox", { name: "Code editor: src/main.ts" });
    await editor.fill("const answer = 43; // mobile draft\n");
    const keyword = editor
      .locator("span")
      .filter({ hasText: /^const$/ })
      .first();
    await expect(keyword).toBeVisible();
    const colors: string[] = [];
    for (const palette of ["Cobalt", "Dusk", "Concors"]) {
      await files.getByRole("button", { name: "Back to chat", exact: true }).click();
      await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
      await ui.getByRole("button", { name: "Account: Your profile", exact: true }).click();
      await ui
        .getByRole("dialog", { name: "Account", exact: true })
        .getByRole("button", { name: "Settings", exact: true })
        .click();
      await ui.getByRole("radio", { name: palette, exact: true }).locator("..").click();
      await ui.getByRole("combobox", { name: "Theme", exact: true }).click();
      await ui.getByRole("option", { name: "Dark", exact: true }).click();
      await expect(ui.locator("html")).toHaveAttribute("data-color-theme", palette.toLowerCase());
      const color = await ui.locator("html").evaluate((node) => {
        const hex = getComputedStyle(node).getPropertyValue("--syntax-keyword").trim();
        return `rgb(${[1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)).join(", ")})`;
      });
      await ui
        .getByRole("dialog", { name: "Settings", exact: true })
        .getByRole("button", { name: "Close", exact: true })
        .click();
      await ui.getByRole("button", { name: "Project files", exact: true }).click();
      await files
        .getByRole("navigation", { name: "Open files" })
        .getByRole("button", { name: /^main.ts/ })
        .click();
      await expect(keyword).toHaveCSS("color", color);
      await expect(editor).toContainText("43; // mobile draft");
      colors.push(color);
    }
    expect(new Set(colors).size).toBe(3);
    expect(colors[2]).toBe("rgb(255, 123, 114)");
    await page.screenshot({ path: test.info().outputPath("mobile-code-themes.png") });
  } finally {
    await cleanup();
  }
});

test("folder listings stay quiet while loading, reuse cached rows and refresh collapsed folders", async ({
  page,
}) => {
  const requests = new Map<string, number>();
  const held: (() => void)[] = [];
  let delayedPath: string | null = "";
  let failSource = false;
  const release = () => held.splice(0).forEach((send) => send());
  await page.routeWebSocket(mobileDirectSocket, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => socket.send(raw));
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.type === "file.request" && message.operation.kind === "list") {
        const path = message.operation.path as string;
        requests.set(path, (requests.get(path) ?? 0) + 1);
        if (path === "src" && failSource) {
          socket.send(
            JSON.stringify({
              type: "file.result",
              requestId: message.requestId,
              outcome: { status: "error", message: "Permission denied while listing" },
            }),
          );
          return;
        }
        if (path === delayedPath) {
          held.push(() => server.send(raw));
          return;
        }
      }
      server.send(raw);
    });
  });
  const { ui, root, cleanup } = await setup(page, "Cached files");
  try {
    await ui.getByRole("button", { name: "Project files", exact: true }).tap();
    const files = ui.getByRole("region", { name: "Project files", exact: true });
    const rootList = files.getByRole("group", { name: "Cached files files", exact: true });
    await expect.poll(() => held.length).toBe(1);
    await expect(rootList).toHaveAttribute("aria-busy", "true");
    await expect(files.getByText("Loading files", { exact: false })).toHaveCount(0);
    await expect(files.getByText("Empty folder", { exact: true })).toHaveCount(0);
    delayedPath = "src";
    release();
    const folder = files.getByRole("treeitem", { name: "src", exact: true });
    await folder.tap();
    const sourceList = files.getByRole("group", { name: "src", exact: true });
    await expect.poll(() => held.length).toBe(1);
    await expect(sourceList).toHaveAttribute("aria-busy", "true");
    await expect(files.getByText("Loading files", { exact: false })).toHaveCount(0);
    await expect(sourceList.getByText("Empty folder", { exact: true })).toHaveCount(0);
    // Reopening while the first request is in flight must not start another request.
    await folder.tap();
    await folder.tap();
    await expect(sourceList).toHaveAttribute("aria-busy", "true");
    expect(requests.get("src")).toBe(1);
    delayedPath = null;
    release();
    const main = files.getByRole("treeitem", { name: "main.ts", exact: true });
    await expect(main).toBeVisible();
    await folder.tap();
    await folder.tap();
    await expect(main).toBeVisible();
    await expect(sourceList).toHaveAttribute("aria-busy", "false");
    expect(requests.get("src")).toBe(1);

    // Refresh also invalidates collapsed children, but their old rows remain during reload.
    await folder.tap();
    await writeFile(join(root, "src/new.ts"), "export const fresh = true;\n");
    delayedPath = "src";
    await files.getByRole("button", { name: "Refresh file tree" }).tap();
    await expect.poll(() => requests.get("")).toBe(2);
    await expect(rootList).toHaveAttribute("aria-busy", "false");
    await folder.tap();
    await expect.poll(() => held.length).toBe(1);
    await expect(main).toBeVisible();
    await expect(sourceList).toHaveAttribute("aria-busy", "true");
    await expect(files.getByText("Loading files", { exact: false })).toHaveCount(0);
    expect(requests.get("src")).toBe(2);
    delayedPath = null;
    release();
    await expect(files.getByRole("treeitem", { name: "new.ts", exact: true })).toBeVisible();

    // A failed refresh is actionable without blanking the last successful listing.
    failSource = true;
    await files.getByRole("button", { name: "Refresh file tree" }).tap();
    await expect(sourceList.getByRole("alert")).toContainText("Permission denied while listing");
    await expect(main).toBeVisible();
    await expect(sourceList).toHaveAttribute("aria-busy", "false");
    failSource = false;
    await sourceList.getByRole("button", { name: "Retry", exact: true }).tap();
    await expect(sourceList.getByRole("alert")).toHaveCount(0);
    await expect(sourceList).toHaveAttribute("aria-busy", "false");
    await expect(main).toBeVisible();
    expect(requests.get("src")).toBe(4);

    // Only a confirmed empty response should display the empty-folder state.
    await mkdir(join(root, "empty"));
    await files.getByRole("button", { name: "Refresh file tree" }).tap();
    delayedPath = "empty";
    await files.getByRole("treeitem", { name: "empty", exact: true }).tap();
    await expect.poll(() => held.length).toBe(1);
    const empty = files.getByRole("group", { name: "empty", exact: true });
    await expect(empty).toHaveAttribute("aria-busy", "true");
    await expect(empty.getByText("Empty folder", { exact: true })).toHaveCount(0);
    delayedPath = null;
    release();
    await expect(empty.getByText("Empty folder", { exact: true })).toBeVisible();
    await expect(empty).toHaveAttribute("aria-busy", "false");
  } finally {
    release();
    await cleanup();
  }
});

test("mobile project sidebar displays the repo favicon through the shared daemon", async ({
  page,
}) => {
  const { ui, cleanup } = await setup(page, "Mobile favicon", true);
  try {
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    const project = ui
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: "Mobile favicon", exact: true });
    // The favicon loads lazily, as it should for a long list. Earlier tests on the shared daemon
    // leave workspaces whose tab rows now sit in the tree above this one, which pushes it below the
    // fold, so bring it into view the way someone looking for it would.
    await project.scrollIntoViewIfNeeded();
    await expect(project.locator('[data-project-icon="favicon"]')).toBeVisible();
    await expect(project.locator("img")).toHaveAttribute("src", /^data:image\/svg\+xml;base64,/);
    // The row folds the workspace (its tabs open from their own rows), and its chevron says so.
    await expect(project.locator('[data-workspace-chevron="expanded"]')).toBeVisible();
    await project.click();
    await expect(project).toHaveAttribute("aria-expanded", "false");
    await expect(project.locator('[data-workspace-chevron="collapsed"]')).toBeVisible();
    await expect(project.locator('[data-project-icon="favicon"]')).toBeVisible();
    await expect(ui.locator(".mobile-shell")).toHaveAttribute("data-sidebar-open", "true");
  } finally {
    await cleanup();
  }
});

test("Files swipes back from directory rows and the editor edge without activating controls or losing drafts", async ({
  page,
}) => {
  const { ui, root, cleanup } = await setup(page);
  try {
    const shell = ui.locator(".mobile-shell");
    const toggle = ui.getByRole("button", { name: "Project files", exact: true });
    await toggle.click();
    const files = ui.getByRole("region", { name: "Project files", exact: true });
    await expect(files).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
    const row = files.getByRole("treeitem", { name: "src", exact: true });
    const box = await row.boundingBox();
    if (!box) throw new Error("Directory row is missing");
    await swipe(page, { x: 70, y: box.y + 20 }, { x: 73, y: box.y + 150 });
    await expect(shell).toHaveAttribute("data-files-open", "true");
    await expect(row).toHaveAttribute("aria-expanded", "false");
    await swipe(page, { x: 70, y: box.y + box.height / 2 }, { x: 340, y: box.y + box.height / 2 });
    await expect(shell).toHaveAttribute("data-files-open", "false");
    await expect(shell).toHaveAttribute("data-sidebar-open", "false");
    await toggle.click();
    await expect(row).toHaveAttribute("aria-expanded", "false");
    await row.tap();
    await files.getByRole("treeitem", { name: "main.ts", exact: true }).tap();
    const code = files.getByRole("textbox", { name: "Code editor: src/main.ts" });
    const draft = "Keep this unsaved draft after swiping back";
    await code.fill(draft);
    const editor = await code.boundingBox();
    if (!editor) throw new Error("Code editor is missing");
    const y = editor.y + 16;
    // Editing owns gestures in the text; the left navigation edge remains available.
    await swipe(page, { x: 90, y }, { x: 340, y });
    await expect(shell).toHaveAttribute("data-files-open", "true");
    await expect(files.locator(".cm-gutters")).toHaveCSS("min-width", "28px");
    await swipe(page, { x: 12, y }, { x: 340, y });
    await expect(shell).toHaveAttribute("data-files-open", "false");
    await expect(shell).toHaveAttribute("data-sidebar-open", "false");
    await toggle.click();
    await expect(files).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
    // The Files button opens the directory; the open-file tab retains the draft.
    await files
      .getByRole("navigation", { name: "Open files" })
      .getByRole("button", { name: /^main.ts/ })
      .click();
    await expect(code).toHaveText(draft);
    expect(await readFile(join(root, "src/main.ts"), "utf8")).toContain("42");
    // A swipe beginning on a popup trigger belongs to that popup, not navigation.
    const options = files.getByRole("button", { name: "File options" });
    const menu = await options.boundingBox();
    if (!menu) throw new Error("File options button is missing");
    await swipe(page, { x: menu.x + 5, y: menu.y + 22 }, { x: 385, y: menu.y + 22 });
    await expect(shell).toHaveAttribute("data-files-open", "true");
  } finally {
    await cleanup();
  }
});

test("Files keeps shared glass controls and an icon-free directory breadcrumb in tree and editor views", async ({
  page,
}) => {
  const projectName = "A long project directory name that must fit comfortably on a small phone";
  const { ui, cleanup } = await setup(page, projectName);
  try {
    const toggle = ui.getByRole("button", { name: "Project files", exact: true });
    const chatStyle = await toggle.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        blur: style.backdropFilter,
        radius: style.borderRadius,
      };
    });
    await toggle.click();
    const files = ui.getByRole("region", { name: "Project files", exact: true });
    const header = files.locator(".mobile-files-header");
    const back = header.getByRole("button", { name: "Back to chat" });
    const directory = header.getByRole("button", { name: "Browse project directory" });
    await expect(header.getByRole("button")).toHaveCount(2);
    await expect(header.locator(".mobile-glass")).toHaveCount(2);
    await expect(header.locator("svg")).toHaveCount(1);
    await expect(directory).toContainText(projectName);
    await expect(directory).toHaveAttribute("aria-current", "page");
    await expect(back).toHaveCSS("border-radius", chatStyle.radius);
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 700 });
      for (const control of [back, directory]) {
        await expect(control).toHaveCSS("background-color", chatStyle.background);
        await expect(control).toHaveCSS("backdrop-filter", chatStyle.blur);
        await expect(control).toHaveCSS("height", "44px");
      }
      expect(await header.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
        false,
      );
    }
    await files.getByRole("treeitem", { name: "src", exact: true }).click();
    await files.getByRole("treeitem", { name: "main.ts", exact: true }).click();
    const code = files.getByRole("textbox", { name: "Code editor: src/main.ts" });
    await expect(code).toContainText("42");
    await expect(directory).not.toHaveAttribute("aria-current", "page");
    await code.fill("Unsaved draft stays here when I browse the directory");
    const radius = await directory.evaluate((element) => getComputedStyle(element).borderRadius);
    const box = await directory.boundingBox();
    if (!box) throw new Error("Files directory breadcrumb is missing");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(directory).toHaveCSS("border-radius", radius);
    await expect(directory).toHaveCSS("background-color", chatStyle.background);
    await page.mouse.up();
    await expect(files.getByRole("treeitem", { name: "main.ts", exact: true })).toBeVisible();
    await expect(directory).toHaveAttribute("aria-current", "page");
    await files
      .getByRole("navigation", { name: "Open files" })
      .getByRole("button", { name: /^main.ts/ })
      .click();
    await expect(code).toContainText("Unsaved draft stays here");
    // The title is also a swipe handle; dragging it must not activate its directory action.
    await page.setViewportSize({ width: 390, height: 700 });
    await swipe(page, { x: 90, y: 30 }, { x: 350, y: 30 });
    await expect(ui.locator(".mobile-files")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 390, 0)");
    await swipe(page, { x: 350, y: 240 }, { x: 35, y: 240 });
    await expect(code).toContainText("Unsaved draft stays here");
    await expect(directory).not.toHaveAttribute("aria-current", "page");
    await page.screenshot({
      path: "apps/mobile/test-results/direct/mobile-files-glass.png",
      animations: "disabled",
    });
    await page.emulateMedia({ forcedColors: "active" });
    await expect(back).toHaveCSS("backdrop-filter", "none");
    await expect(directory).toHaveCSS("backdrop-filter", "none");
  } finally {
    await cleanup();
  }
});

test("terminal taps and horizontal swipes open real files and the sidebar without losing the session", async ({
  page,
}) => {
  const { ui, desktop, tabId, paneId, cleanup } = await setup(page);
  try {
    const chat = ui.getByRole("textbox", { name: "Message Codex" });
    await chat.fill("Keep my chat draft during terminal gestures");
    // The tab strip hides while the keyboard is up; closing it brings "+" back.
    await ui.getByRole("log", { name: "Chat timeline" }).click({ position: { x: 200, y: 300 } });
    await expect(ui.locator('.mobile-composer[data-expanded="true"]')).toHaveCount(0);
    // The strip's current tab, under the header.
    const picker = ui.locator('.mobile-tab-strip [data-pane-choice][aria-pressed="true"]');
    await ui
      .getByRole("group", { name: "Tabs", exact: true })
      .getByRole("button", { name: "New tab", exact: true })
      .click();
    await ui
      .getByRole("dialog", { name: "New tab", exact: true })
      .getByRole("button", { name: "Terminal", exact: true })
      .click();
    const terminal = ui.getByLabel("Terminal output", { exact: true });
    await expect(terminal).toBeVisible();
    await terminal.tap();
    await page.keyboard.type("printf 'gesture-%s\\n' terminal-ready");
    await page.keyboard.press("Enter");
    await expect(terminal).toContainText("gesture-terminal-ready");
    const selection = await picker.getAttribute("data-value");
    if (!selection) throw new Error("Terminal pane is not selected");
    const terminalSession = () => {
      const node = desktop.workspace?.projects
        .flatMap((project) => project.tabs)
        .find((tab) => tab.id === selection.split(":")[0])
        ?.nodes.find((node) => node.id === selection.split(":")[1]);
      return node?.kind === "pane" ? node.sessionId : null;
    };
    const terminalId = terminalSession();
    expect(terminalId).toBeTruthy();
    const shell = ui.locator(".mobile-shell");
    const files = ui.getByRole("region", { name: "Project files", exact: true });
    const closed = () =>
      expect(ui.locator(".mobile-files")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 390, 0)");
    // The icon works while a terminal is focused, too.
    await ui.getByRole("button", { name: "Project files", exact: true }).tap();
    await expect(files.getByRole("treeitem", { name: "README.md", exact: true })).toBeVisible();
    await files.getByRole("button", { name: "Back to chat" }).tap();
    await closed();
    // Start in xterm's actual screen, not the chat or the surrounding header.
    const screen = await terminal.locator(".xterm-screen").boundingBox();
    if (!screen) throw new Error("Terminal screen is missing");
    const y = screen.y + Math.min(180, screen.height / 2);
    await swipe(page, { x: 170, y }, { x: 173, y: y + 180 });
    await expect(shell).toHaveAttribute("data-files-open", "false");
    await expect(shell).toHaveAttribute("data-sidebar-open", "false");
    await swipe(page, { x: 335, y }, { x: 55, y });
    await expect(files.getByRole("treeitem", { name: "README.md", exact: true })).toBeVisible();
    await expect(shell).toHaveAttribute("data-sidebar-open", "false");
    await swipe(page, { x: 70, y: 30 }, { x: 320, y: 30 });
    await closed();
    await swipe(page, { x: 55, y }, { x: 335, y });
    await expect(shell).toHaveAttribute("data-sidebar-open", "true");
    await expect(shell).toHaveAttribute("data-files-open", "false");
    await swipe(page, { x: 200, y: 240 }, { x: 30, y: 240 });
    await expect(shell).toHaveAttribute("data-sidebar-open", "false");
    await expect(picker).toHaveAttribute("data-value", selection);
    expect(terminalSession()).toBe(terminalId);
    expect(desktop.terminals.find((session) => session.id === terminalId)?.status).toBe("running");
    // A real tap still focuses xterm and accepts input after gesture navigation.
    await terminal.tap();
    await page.keyboard.type("printf 'gesture-%s\\n' still-connected");
    await page.keyboard.press("Enter");
    await expect(terminal).toContainText("gesture-still-connected");
    await ui
      .locator(`.mobile-tab-strip [data-pane-choice][data-value="${tabId}:${paneId}"]`)
      .click();
    await expect(chat).toHaveValue("Keep my chat draft during terminal gestures");
  } finally {
    await cleanup();
  }
});

test("Files explains an older daemon without sending unsupported file requests", async ({
  page,
}) => {
  let fileRequests = 0;
  await page.routeWebSocket(mobileDirectSocket, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => {
      const message = JSON.parse(raw.toString()) as { type: string; capabilities?: string[] };
      if (message.type === "daemon.ready") {
        // Repository icons also use file.request; an older daemon supports neither capability.
        message.capabilities = message.capabilities?.filter(
          (item) => !item.startsWith("project-file") && item !== "project-icons",
        );
        socket.send(JSON.stringify(message));
      } else socket.send(raw);
    });
    socket.onMessage((raw) => {
      if ((JSON.parse(raw.toString()) as { type: string }).type === "file.request") fileRequests++;
      server.send(raw);
    });
  });
  const { ui, cleanup } = await setup(page);
  try {
    await ui.getByRole("button", { name: "Project files", exact: true }).tap();
    const files = ui.getByRole("region", { name: "Project files", exact: true });
    await expect(files.getByRole("status")).toContainText("File access needs a newer daemon");
    await expect(files.getByRole("status")).toContainText("Update the desktop daemon");
    await expect(files.getByRole("treeitem", { name: "README.md", exact: true })).toHaveCount(0);
    await files.getByRole("button", { name: "Back to chat" }).tap();
    await expect(ui.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    expect(fileRequests).toBe(0);
  } finally {
    await cleanup();
  }
});

test("real mobile files preserve drafts, save explicitly and resolve competing disk edits", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { ui, root, desktop, cleanup } = await setup(page);
  try {
    const chat = ui.getByRole("textbox", { name: "Message Codex" });
    await chat.fill("Keep this chat draft while I inspect files");
    const agentId = desktop.agents[0]?.id;
    await ui.getByRole("button", { name: "Project files", exact: true }).click();
    const files = ui.getByRole("region", { name: "Project files", exact: true });
    await expect(files.getByRole("treeitem", { name: "src", exact: true })).toBeVisible();
    expect(await files.evaluate((el) => el.ownerDocument.activeElement?.tagName)).toBe("BUTTON");
    await files.getByRole("treeitem", { name: "src", exact: true }).click();
    await files.getByRole("treeitem", { name: "main.ts", exact: true }).click();
    const code = files.getByRole("textbox", { name: "Code editor: src/main.ts" });
    const unloadGuardActive = () =>
      page.evaluate(() => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });
    await expect(code).toContainText("42");
    await code.fill("export const answer = 43;\n");
    expect(await readFile(join(root, "src/main.ts"), "utf8")).toContain("42");
    await files.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => readFile(join(root, "src/main.ts"), "utf8")).toContain("43");
    await expect.poll(unloadGuardActive).toBe(false);
    await code.fill("my unsaved file draft");
    await expect.poll(unloadGuardActive).toBe(true);
    await files.getByRole("button", { name: "Back to chat" }).click();
    await expect(chat).toHaveValue("Keep this chat draft while I inspect files");
    expect(desktop.agents[0]?.id).toBe(agentId);
    await ui.getByRole("button", { name: "Project files", exact: true }).click();
    await files
      .getByRole("navigation", { name: "Open files" })
      .getByRole("button", { name: /^main.ts/ })
      .click();
    await expect(code).toContainText("my unsaved file draft");
    await files.getByRole("button", { name: "Close src/main.ts file" }).click();
    const confirm = ui.getByRole("dialog", { name: "Unsaved file changes", exact: true });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(code).toContainText("my unsaved file draft");
    await writeFile(join(root, "src/main.ts"), "an agent changed this file\n");
    // Background conflict detection can disable Save before the tap. Wait for that
    // protection, review the competing version, then explicitly save the kept draft.
    await expect(
      files.getByText("This file changed on the machine. Your version is kept."),
    ).toBeVisible({ timeout: 10_000 });
    await expect(files.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    expect(await readFile(join(root, "src/main.ts"), "utf8")).toBe("an agent changed this file\n");
    await files.getByRole("button", { name: "Compare with disk" }).click();
    await expect(files.getByText("an agent changed this file", { exact: true })).toBeVisible();
    await files.getByRole("button", { name: "Keep my draft", exact: true }).click();
    await confirm.getByRole("button", { name: "Continue", exact: true }).click();
    await files.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(() => readFile(join(root, "src/main.ts"), "utf8"))
      .toBe("my unsaved file draft");
    await code.fill("Draft retained during connection retry");
    await files.getByRole("button", { name: "Back to chat" }).click();
    await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
    await ui.getByRole("button", { name: "Account: Your profile", exact: true }).click();
    await ui
      .getByRole("dialog", { name: "Account", exact: true })
      .getByRole("button", { name: "Settings", exact: true })
      .click();
    const settings = ui.getByRole("dialog", { name: "Settings", exact: true });
    // Direct connections open Settings on Appearance; the connection controls live in Machines.
    await settings.getByRole("combobox", { name: "Settings section", exact: true }).click();
    await ui.locator('[role="option"][data-value="machines"]').click();
    await settings.getByRole("button", { name: "Reconnect", exact: true }).click();
    await settings.getByRole("button", { name: "Disconnect desktop", exact: true }).click();
    await expect(confirm).toContainText("Discard unsaved file changes and disconnect?");
    await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
    await settings.getByRole("button", { name: "Close", exact: true }).click();
    await ui.getByRole("button", { name: "Project files", exact: true }).click();
    await files
      .getByRole("navigation", { name: "Open files" })
      .getByRole("button", { name: /^main.ts/ })
      .click();
    await expect(code).toContainText("Draft retained during connection retry");
    await files.getByRole("button", { name: "File options" }).click();
    await ui.getByRole("menuitem", { name: "Find in file" }).click();
    await expect(files.getByRole("textbox", { name: "Find", exact: true })).toBeVisible();
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 700 });
      expect(await files.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
    }
    await files.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(() => readFile(join(root, "src/main.ts"), "utf8"))
      .toBe("Draft retained during connection retry");
    expect(errors).toEqual([]);
    await page.screenshot({
      path: "apps/mobile/test-results/direct/mobile-file-editor.png",
      animations: "disabled",
    });
  } finally {
    await cleanup();
  }
});

test("mobile file browsing supports Markdown links, safe creation, hidden files and opposing swipes", async ({
  page,
}) => {
  const { ui, root, cleanup } = await setup(page);
  try {
    const client = await page.context().newCDPSession(page);
    const swipe = async (from: number, to: number, y = 250) => {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: from, y }],
      });
      for (let step = 1; step <= 10; step++)
        await client.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: from + ((to - from) * step) / 10, y }],
        });
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await swipe(350, 35);
    await expect(ui.locator(".mobile-shell")).toHaveAttribute("data-files-open", "true");
    const files = ui.getByRole("region", { name: "Project files", exact: true });
    await expect(files.getByRole("treeitem", { name: "README.md", exact: true })).toBeVisible();
    await files.getByRole("treeitem", { name: "README.md", exact: true }).click();
    await expect(files.getByRole("heading", { name: "Mobile project files" })).toBeVisible();
    const link = await files.getByRole("link", { name: "the source", exact: true }).boundingBox();
    if (!link) throw new Error("Markdown file link is missing");
    await swipe(link.x + 5, 350, link.y + link.height / 2);
    await expect(ui.locator(".mobile-shell")).toHaveAttribute("data-files-open", "false");
    // The swipe started on the link, which must not open its long-press menu afterwards.
    await page.waitForTimeout(1000);
    await expect(ui.getByRole("menu")).toHaveCount(0);
    await ui.getByRole("button", { name: "Project files", exact: true }).click();
    await files
      .getByRole("navigation", { name: "Open files" })
      .getByRole("button", { name: /^README.md/ })
      .click();
    await expect(files.getByRole("heading", { name: "Mobile project files" })).toBeVisible();
    await files.getByRole("link", { name: "the source", exact: true }).click();
    await expect(
      files.getByRole("textbox", { name: "Code editor: src/main.ts" }),
    ).not.toBeFocused();
    await expect(files.getByRole("textbox", { name: "Code editor: src/main.ts" })).toContainText(
      "42",
    );
    await expect(
      files
        .getByRole("navigation", { name: "Open files" })
        .getByRole("button", { name: /^main.ts/ }),
    ).toHaveCount(1);
    await files.getByRole("button", { name: "Browse project directory" }).click();
    await expect(files.getByRole("treeitem", { name: ".hidden", exact: true })).toHaveCount(0);
    await files.getByRole("button", { name: "Show hidden files" }).click();
    await expect(files.getByRole("treeitem", { name: ".hidden", exact: true })).toBeVisible();
    await files.getByRole("button", { name: "New folder", exact: true }).click();
    await files.getByRole("textbox", { name: "New folder path" }).fill("notes");
    await files.getByRole("button", { name: "Create", exact: true }).click();
    await expect(files.getByRole("treeitem", { name: "notes", exact: true })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await files.getByRole("button", { name: "New file", exact: true }).click();
    await files.getByRole("textbox", { name: "New file path" }).fill("review.md");
    await files.getByRole("button", { name: "Create", exact: true }).click();
    await expect(files.getByRole("button", { name: "Edit source", exact: true })).toBeVisible();
    expect(await readFile(join(root, "notes/review.md"), "utf8")).toBe("");
    await files.getByRole("button", { name: "Browse project directory" }).click();
    await files.getByRole("button", { name: "Refresh file tree" }).click();
    await expect(files.getByRole("treeitem", { name: "notes", exact: true })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await files.getByRole("button", { name: "New file", exact: true }).click();
    await files.getByRole("textbox", { name: "New file path" }).fill("/src/main.ts");
    await expect(files.getByRole("alert")).toContainText("main.ts already exists here.");
    await expect(files.getByRole("button", { name: "Create", exact: true })).toBeDisabled();
    expect(await readFile(join(root, "src/main.ts"), "utf8")).toContain("42");
    await files.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.screenshot({
      path: "apps/mobile/test-results/direct/mobile-file-tree.png",
      animations: "disabled",
    });
    await swipe(80, 320, 30);
    await expect(ui.locator(".mobile-shell")).toHaveAttribute("data-files-open", "false");
    await swipe(30, 330);
    await expect(ui.locator(".mobile-shell")).toHaveAttribute("data-sidebar-open", "true");
  } finally {
    await cleanup();
  }
});

test("file icons remain colored and consistent between mobile files and tabs", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const { ui, root, cleanup } = await setup(page, "File icon preview");
  try {
    await writeFile(join(root, "app.js"), "console.log('ready');\n");
    await writeFile(join(root, "config.yaml"), "port: 3000\n");
    await ui.getByRole("button", { name: "Project files", exact: true }).click();
    const files = ui.getByRole("region", { name: "Project files", exact: true });
    await files.getByRole("treeitem", { name: "src", exact: true }).tap();
    const source = files.getByRole("treeitem", { name: "main.ts", exact: true });
    const sourceIcon = source.locator("[data-file-icon]");
    await expect(sourceIcon).toBeVisible();
    const shape = await sourceIcon.innerHTML();
    for (const name of ["app.js", "config.yaml", "README.md"]) {
      const icon = files.getByRole("treeitem", { name, exact: true }).locator("[data-file-icon]");
      await expect(icon).toBeVisible();
      await expect(icon).toHaveAttribute("aria-hidden", "true");
      expect(await icon.innerHTML()).not.toBe(shape);
    }
    expect(await files.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath("mobile-file-icons.png") });
    await source.tap();
    const tab = files
      .getByRole("navigation", { name: "Open files" })
      .getByRole("button", { name: "main.ts", exact: true });
    await expect(tab.locator("[data-file-icon]")).toBeVisible();
    expect(await tab.locator("[data-file-icon]").innerHTML()).toBe(shape);
    await expect(files.getByRole("textbox", { name: "Code editor: src/main.ts" })).toBeVisible();
  } finally {
    await cleanup();
  }
});

test("a reply's web link the phone refuses says why instead of doing nothing", async ({ page }) => {
  const { ui, cleanup } = await setup(page, "Mobile link test");
  try {
    await ui.getByRole("textbox", { name: "Message Codex" }).fill("web-links");
    await ui.getByRole("button", { name: "Send message", exact: true }).click();
    const log = ui.getByRole("log");
    const asked: string[] = [];
    page.on("dialog", (dialog) => {
      asked.push(dialog.message());
      void dialog.dismiss();
    });

    // Not secure, so the host will not open it: the reason shows, and can be dismissed.
    await log.getByRole("link", { name: "the plain site" }).tap();
    const toast = ui.getByRole("status").filter({ hasText: "Only secure web and email links" });
    await expect(toast).toBeVisible();
    await expect(toast).toContainText("Link not opened");
    expect(asked).toEqual([]);
    await toast.getByRole("button", { name: "Dismiss" }).click();
    await expect(toast).toHaveCount(0);

    // A secure link is still offered, and declining it is not an error.
    await log.getByRole("link", { name: "the secure site" }).tap();
    await expect.poll(() => asked).toEqual(["Open external link?\nhttps://example.com/page"]);
    await expect(ui.getByText("Link not opened")).toHaveCount(0);
  } finally {
    await cleanup();
  }
});
