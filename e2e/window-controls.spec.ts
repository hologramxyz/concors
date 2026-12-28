import { skipSetup } from "./support/setup.ts";
import { test, expect, type Page } from "@playwright/test";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { basename, resolve, extname, join } from "node:path";
import { tmpdir } from "node:os";
import { signedIn } from "./signed-in.ts";

test.beforeEach(async ({ page, baseURL }) => {
  if (baseURL !== "http://localhost:15397") return;
  await page.route("http://localhost:15397/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/api/")) return route.fallback();
    const file = path.startsWith("/assets/") ? path.slice(1) : "index.html";
    const types: Record<string, string> = {
      ".js": "text/javascript",
      ".css": "text/css",
      ".html": "text/html",
      ".woff2": "font/woff2",
    };
    await route.fulfill({
      body: await readFile(resolve("apps/desktop/dist", file)),
      contentType: types[extname(file)] ?? "application/octet-stream",
    });
  });
});

async function native(page: Page, port: number, decorated = false, folder: string | null = null) {
  await page.addInitScript(
    ({ port, decorated, folder }) => {
      let maximized = false;
      let sequence = 0;
      const callbacks = new Map<number, (event: unknown) => void>();
      const listeners = new Map<number, { event: string; handler: number }>();
      const calls: string[] = [];
      const host = window as unknown as Record<string, unknown>;
      host["isTauri"] = true;
      host["windowCalls"] = calls;
      host["__TAURI_EVENT_PLUGIN_INTERNALS__"] = {
        unregisterListener: (_event: string, id: number) => listeners.delete(id),
      };
      host["__TAURI_INTERNALS__"] = {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: (callback: (event: unknown) => void) => {
          callbacks.set(++sequence, callback);
          return sequence;
        },
        unregisterCallback: (id: number) => callbacks.delete(id),
        invoke: async (command: string, args: Record<string, unknown> = {}) => {
          calls.push(command);
          // The test daemon was started without a token and accepts any client.
          if (command === "start_local_daemon")
            return { state: "running", pid: 1, port, token: "e2e-local-token" };
          if (command === "plugin:dialog|open") {
            const options = args["options"] as { directory?: boolean; multiple?: boolean };
            return options.directory && !options.multiple ? folder : null;
          }
          if (command === "plugin:window|is_decorated") return decorated;
          if (command === "plugin:window|is_maximized") return maximized;
          if (command === "plugin:window|is_fullscreen") return false;
          if (command === "plugin:event|listen") {
            const id = ++sequence;
            listeners.set(id, { event: String(args["event"]), handler: Number(args["handler"]) });
            return id;
          }
          if (command === "plugin:window|toggle_maximize") {
            maximized = !maximized;
            for (const [id, listener] of listeners)
              if (listener.event === "tauri://resize")
                callbacks.get(listener.handler)?.({
                  id,
                  event: listener.event,
                  payload: { width: 1200, height: 800 },
                });
          }
          return null;
        },
      };
    },
    { port, decorated, folder },
  );
}

async function openSignIn(page: Page) {
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Concors" })).toBeVisible();
}

test("browser and decorated native windows retain their own window controls", async ({ page }) => {
  await skipSetup(page);
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, json: { message: "Sign in" } }),
  );
  await page.goto("/");
  await openSignIn(page);
  await expect(page.getByRole("group", { name: "Window controls" })).toHaveCount(0);
  await native(page, 7430, true);
  await page.reload();
  await openSignIn(page);
  await expect(page.getByRole("group", { name: "Window controls" })).toHaveCount(0);
});

test("sign-in exposes native actions and updates maximize/resize state", async ({
  page,
  baseURL,
}) => {
  await skipSetup(page);
  await native(page, baseURL === "http://localhost:15397" ? 7430 : 7429);
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, json: { message: "Sign in" } }),
  );
  await page.goto("/");
  await openSignIn(page);
  await expect(page.getByRole("group", { name: "Window controls" })).toHaveCount(1);
  await expect(page.locator("[data-window-resize]")).toHaveCount(8);
  await page.getByRole("button", { name: "Maximize window", exact: true }).click();
  await expect(page.getByRole("button", { name: "Restore window" })).toBeVisible();
  await expect(page.locator("[data-window-resize]")).toHaveCount(0);
  await page.getByRole("button", { name: "Restore window" }).click();
  await expect(page.locator("[data-window-resize]")).toHaveCount(8);
  await page.getByRole("button", { name: "Minimize window" }).click();
  await page.getByRole("button", { name: "Close window" }).click();
  const calls = await page.evaluate(
    () => (window as unknown as { windowCalls: string[] }).windowCalls,
  );
  expect(calls).toContain("plugin:window|minimize");
  expect(calls).toContain("plugin:window|close");
});

test("controls stay accessible alongside tabs and the narrow Files panel", async ({
  page,
  baseURL,
}) => {
  const folder = await mkdtemp(join(tmpdir(), "window-controls-"));
  try {
    await native(page, baseURL === "http://localhost:15397" ? 7430 : 7429, false, folder);
    await signedIn(page);
    await page.goto("/");
    await expect(page.getByRole("group", { name: "Window controls" })).toHaveCount(1);
    // The local desktop uses the system folder dialog. Browser and remote projects use the in-app picker.
    await page.getByRole("button", { name: "Open project menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Open folder", exact: true }).click();
    await expect(page.getByRole("heading", { name: basename(folder), exact: true })).toBeVisible();
    await expect(page.getByLabel("Project tabs", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Toggle project files" }).click();
    const panel = page.getByRole("complementary", { name: "Project files" });
    await expect(panel.getByRole("group", { name: "Window controls" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Window controls" })).toHaveCount(1);
    await page.getByRole("separator", { name: "Resize files sidebar" }).press("Home");
    await page.setViewportSize({ width: 800, height: 600 });
    // Measured once the narrower layout has settled: right after the resize the Files panel can
    // still be animating to its new width.
    await expect
      .poll(async () => {
        const [closeFiles, minimize] = await Promise.all([
          page.getByRole("button", { name: "Close files", exact: true }).boundingBox(),
          page.getByRole("button", { name: "Minimize window" }).boundingBox(),
        ]);
        if (!closeFiles || !minimize) throw new Error("Window/file controls are missing");
        return minimize.x - (closeFiles.x + closeFiles.width);
      })
      .toBeGreaterThanOrEqual(0);
    await page.getByRole("button", { name: "Close files", exact: true }).click();
    await expect(page.getByRole("group", { name: "Window controls" })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Maximize window", exact: true })).toBeVisible();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("a guest on macOS can open a local folder from Explore without signing in", async ({
  page,
}) => {
  const folder = await mkdtemp(join(tmpdir(), "concors-mac-"));
  try {
    await skipSetup(page);
    await page.setViewportSize({ width: 1120, height: 640 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "userAgent", { value: "Macintosh" }),
    );
    await native(page, 7429, true, folder);
    await page.route("**/api/**", (route) =>
      route.fulfill({ status: 401, json: { message: "Sign in" } }),
    );
    await page.goto("/");
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const search = sidebar.getByRole("button", { name: "Search", exact: true });
    await expect(search).toBeVisible();
    const personal = sidebar.getByRole("button", { name: "Workspace: Personal" });
    const tasks = sidebar.getByRole("button", { name: "Tasks", exact: true });
    await personal.hover();
    await expect(tasks).toBeVisible();
    const gap = async () => {
      const top = await personal.boundingBox();
      const next = await tasks.boundingBox();
      return top && next && Math.round(next.y - top.y - top.height);
    };
    await expect.poll(gap).toBe(12);
    await expect
      .poll(async () =>
        search.evaluate(
          (el) => el.getBoundingClientRect().left > 84 && !!el.closest("[data-tauri-drag-region]"),
        ),
      )
      .toBe(true);
    await sidebar.getByRole("button", { name: "Explore Concors" }).click();
    await page.getByRole("menuitem", { name: "Machines" }).click();
    const machines = page.getByRole("region", { name: "Machines", exact: true });
    await expect(machines.getByRole("button", { name: "Open folder" })).toBeEnabled();
    await page.mouse.move(450, 500);
    await page.screenshot({
      path: test.info().outputPath("machines-mac.png"),
      animations: "disabled",
    });
    await machines.getByRole("button", { name: "Open folder" }).click();
    await expect(sidebar.getByText(basename(folder), { exact: true })).toBeVisible();
    await expect(
      page.locator("[data-workspace-tab-row]").getByRole("button", { name: "Pane actions" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in to Concors" })).toHaveCount(0);
    await page.screenshot({
      path: test.info().outputPath("workspace-mac.png"),
      animations: "disabled",
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
