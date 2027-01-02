import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { managedHost } from "./support/managed-host.ts";
import { seedProject } from "./support/projects.ts";
import { openSettingsPage } from "./support/settings-pages.ts";

/** The first shape of the logo mark, which index.html's startup screen is built with. */
const MARK_PATH = /\sd="([^"]+)"/.exec(
  readFileSync(new URL("../brand/incoming/sources/logo-mark.svg", import.meta.url), "utf8"),
)?.[1];

/** The app's entry script: the source module from a dev server, the hashed bundle from a build. */
const ENTRY = /\/(src\/main\.tsx|assets\/index-[\w-]+\.js)(\?.*)?$/;

function gate() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

const SETTINGS_CHUNK = /\/assets\/settings-view-[\w-]+\.js(?:\?.*)?$/;
const TERMINAL_CHUNK = /\/assets\/terminal-pane-[\w-]+\.js$/;

test("a cold chat opens before desktop feature chunks and keeps painting during first navigation", async ({
  page,
}) => {
  // The first document can start idle downloads while Chromium is beginning the reload.
  // Keep both documents cold so the observed requests belong to the tested navigation.
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 0;
  });
  await signedIn(page);
  await page.goto("/?view=workspaces");
  await seedProject(page, "Startup chat", process.cwd(), { initialPane: "default" });
  const composer = page.locator("textarea[data-agent-composer]");
  await expect(composer).toBeEnabled();
  // The composer takes typing while the agent starts, which can be before this first load has
  // fetched its idle feature chunks; let those finish so only the reload's requests are counted.
  await expect(page.getByLabel("Agent and model", { exact: true })).toBeEnabled();
  await page.waitForLoadState("networkidle");

  const settings = gate();
  const requests: string[] = [];
  await page.route(
    /\/assets\/(?:settings-view|terminal-pane|file-type-icon|file-tab|tree|page)-[\w-]+\.js$/,
    async (route) => {
      requests.push(route.request().url());
      if (SETTINGS_CHUNK.test(route.request().url())) await settings.promise;
      await route.continue();
    },
  );
  try {
    await page.reload();
    await expect(composer).toBeEnabled();
    expect(requests).toEqual([]);
    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await expect.poll(() => requests.some((url) => SETTINGS_CHUNK.test(url))).toBe(true);
    await expect(composer).toBeVisible();
    await expect(page.getByRole("status", { name: "Opening Concors" })).toHaveCount(0);
  } finally {
    settings.release();
  }
  await expect(page.getByRole("navigation", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
});

test("direct billing starts loading its selected route in parallel with authentication", async ({
  page,
}) => {
  const auth = gate();
  let requested = false;
  await signedIn(page);
  await page.route("**/api/v1/me", async (route) => {
    await auth.promise;
    await route.fallback();
  });
  await page.route(SETTINGS_CHUNK, async (route) => {
    requested = true;
    await route.continue();
  });
  try {
    await page.goto("/settings/billing");
    await expect.poll(() => requested).toBe(true);
    await expect(page.getByRole("status", { name: "Opening Concors" })).toBeVisible();
  } finally {
    auth.release();
  }
  await expect(page.getByRole("main").getByRole("heading", { name: "Billing" })).toBeVisible();
});

test("a failed feature download leaves the desktop shell usable", async ({ page }) => {
  await signedIn(page);
  let offline = true;
  const requests: string[] = [];
  await page.route(SETTINGS_CHUNK, (route) => {
    requests.push(route.request().url());
    return offline ? route.abort() : route.continue();
  });
  await page.goto("/?view=workspaces");
  await seedProject(page, "Startup chat", process.cwd(), { initialPane: "default" });
  const composer = page.locator("textarea[data-agent-composer]");
  await expect(composer).toBeEnabled();
  await composer.fill("unsent draft");
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Could not load this feature." }),
  ).toBeVisible();
  const navigation = await page.evaluate(() => performance.timeOrigin);
  offline = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
  expect(requests.some((url) => new URL(url).searchParams.has("retry"))).toBe(true);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(navigation);
  await page.getByRole("button", { name: "Back to app" }).click();
  await expect(composer).toHaveValue("unsent draft");
});

test("focusing a route preloads it before navigation", async ({ page }) => {
  await signedIn(page);
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 0;
  });
  await page.goto("/?view=workspaces");
  await seedProject(page, "Startup chat", process.cwd(), { initialPane: "default" });
  const composer = page.locator("textarea[data-agent-composer]");
  await expect(composer).toBeEnabled();
  const request = page.waitForRequest(SETTINGS_CHUNK);
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).focus();
  await request;
  await expect(composer).toBeVisible();
});

test("a restored terminal preloads before the snapshot and keeps the startup screen until ready", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/?view=workspaces");
  await seedProject(page, "Restored terminal", process.cwd());
  const terminal = page.getByRole("textbox", { name: "Terminal input" });
  await expect(terminal).toBeVisible();

  const chunk = gate();
  const snapshot = gate();
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => {
      if (JSON.parse(String(raw)).type === "workspace.snapshot") {
        void snapshot.promise.then(() => socket.send(raw));
      } else {
        socket.send(raw);
      }
    });
  });
  let requested = false;
  await page.route(TERMINAL_CHUNK, async (route) => {
    requested = true;
    await chunk.promise;
    await route.continue();
  });
  try {
    await page.reload();
    await expect.poll(() => requested).toBe(true);
    snapshot.release();
    await expect(page.getByRole("status", { name: "Opening Concors" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
  } finally {
    snapshot.release();
    chunk.release();
  }
  await expect(terminal).toBeFocused();
  const viewport = page.locator(".concors-terminal .xterm-viewport");
  await expect
    .poll(() =>
      viewport.evaluate((element) => {
        const surface = element.closest(".concors-terminal")?.parentElement;
        if (!surface) return false;
        return (
          getComputedStyle(element).backgroundColor === getComputedStyle(surface).backgroundColor
        );
      }),
    )
    .toBe(true);
  await expect(page.getByRole("status", { name: "Opening Concors" })).toHaveCount(0);
});

// Hold each real startup boundary independently so an intermediate page cannot hide in a fast run.
test("one branded splash stays mounted through auth, saved machine restoration and the first snapshot", async ({
  page,
}) => {
  const auth = gate(),
    organizations = gate(),
    machine = gate(),
    snapshot = gate();
  let authRequested = false,
    organizationsRequested = false,
    machineRequested = false,
    snapshotReceived = false;
  await signedIn(page);
  await managedHost(page);
  await page.addInitScript(() =>
    localStorage.setItem("concors.selected-machine.v1:e2e-user:e2e-org", "second-machine"),
  );
  await page.route("**/api/v1/me", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    authRequested = true;
    await auth.promise;
    await route.fallback();
  });
  await page.route("**/api/v1/organizations", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    organizationsRequested = true;
    await organizations.promise;
    await route.fallback();
  });
  await page.route("**/api/v1/machines?**", async (route) => {
    machineRequested = true;
    await machine.promise;
    await route.fallback();
  });
  const connections: string[] = [];
  page.on("websocket", (socket) => connections.push(socket.url()));
  await page.routeWebSocket("wss://second.example/ws", (client) => {
    const server = new WebSocket("ws://127.0.0.1:7430/ws");
    const pending: (string | Buffer)[] = [];
    client.onMessage((message) => {
      if (server.readyState === WebSocket.OPEN) server.send(message);
      else pending.push(message);
    });
    server.addEventListener("open", () => {
      for (const message of pending) server.send(message);
    });
    server.addEventListener("message", (event) => {
      const data = String(event.data);
      if (JSON.parse(data).type === "workspace.snapshot") {
        snapshotReceived = true;
        void snapshot.promise.then(() => client.send(data));
      } else client.send(data);
    });
    server.addEventListener("close", () => client.close());
    client.onClose(() => server.close());
  });
  await page.goto("/");
  await expect.poll(() => authRequested).toBe(true);
  await expect.poll(() => organizationsRequested).toBe(true);
  const splash = page.getByRole("status", { name: "Opening Concors", exact: true });
  await expect(splash).toBeVisible();
  const original = await splash.elementHandle();
  const quiet = async () => {
    await expect(splash).toBeVisible();
    expect(
      await original?.evaluate((node) => node === document.querySelector("[data-startup-screen]")),
    ).toBe(true);
    await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
    await expect(
      page.getByText(/Restoring your session|Connect to your project|Sign in to Concors/),
    ).toHaveCount(0);
  };
  await quiet();
  const validated = page.waitForResponse(
    (response) => response.url().endsWith("/api/v1/me") && response.request().method() === "GET",
  );
  auth.release();
  await validated;
  await quiet();
  expect(machineRequested).toBe(false);
  expect(connections).toEqual([]);
  organizations.release();
  await expect.poll(() => machineRequested).toBe(true);
  await quiet();
  expect(connections.some((url) => url.includes(":7429/ws"))).toBe(false);
  machine.release();
  await expect.poll(() => snapshotReceived).toBe(true);
  await quiet();
  await page.screenshot({ path: test.info().outputPath("startup-splash.png") });
  snapshot.release();
  await expect(page.getByRole("region", { name: "Second machine", exact: true })).toBeVisible();
  await expect(splash).toHaveCount(0);
  await expect.poll(() => connections.some((url) => url.includes(":7429/ws"))).toBe(true);
});

test("the first HTML paint already has the mark and saved dark appearance before React downloads", async ({
  page,
}) => {
  const entry = gate();
  await signedIn(page);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("concors.theme", "dark"));
  await page.route(ENTRY, async (route) => {
    await entry.promise;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  const splash = page.getByRole("status", { name: "Opening Concors", exact: true });
  await expect(splash).toBeVisible();
  // The dark work surface (#1a1a1a), the app's background once it loads (tokens.test.ts).
  await expect(splash).toHaveCSS("background-color", "rgb(22, 22, 22)");
  expect(MARK_PATH).toBeTruthy();
  expect(await splash.locator("path").first().getAttribute("d")).toBe(MARK_PATH);
  const shimmer = splash.locator(".concors-startup-shimmer");
  expect(await shimmer.evaluate((node) => getComputedStyle(node, "::after").animationName)).toBe(
    "none",
  );
  await page.screenshot({ path: test.info().outputPath("startup-first-paint-dark.png") });
  entry.release();
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  await expect(splash).toHaveCount(0);
});

test("custom appearance survives the first frame of a reload", async ({ page }) => {
  await signedIn(page);
  await page.addInitScript(() => {
    localStorage.setItem("concors.theme", "dark");
    localStorage.setItem("concors.color-theme", JSON.stringify({ id: "ocean" }));
  });
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  const cached = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("concors.startup-appearance.v1") ?? "null"),
  );
  expect(cached.id).toBe("ocean");
  const entry = gate();
  await page.route(ENTRY, async (route) => {
    await entry.promise;
    await route.continue();
  });
  await page.reload({ waitUntil: "commit" });
  const splash = page.getByRole("status", { name: "Opening Concors", exact: true });
  await expect(splash).toBeVisible();
  expect(
    await splash.evaluate((node) =>
      getComputedStyle(node).getPropertyValue("--startup-background").trim(),
    ),
  ).toBe(cached.background);
  entry.release();
  await expect(splash).toHaveCount(0);
});

test("a slow connection offers recovery without cycling through placeholder pages", async ({
  page,
}) => {
  await signedIn(page);
  await page.clock.install();
  await page.routeWebSocket("**/ws", () => {
    /* Hold the daemon handshake. */
  });
  await page.goto("/");
  const splash = page.getByRole("status", { name: "Opening Concors", exact: true });
  await expect(splash).toBeVisible();
  await expect(page.getByRole("button", { name: "Connection settings", exact: true })).toHaveCount(
    0,
  );
  await page.clock.fastForward(12_500);
  await expect(splash.getByRole("button", { name: "Retry", exact: true })).toBeVisible();
  await splash.getByRole("button", { name: "Connection settings", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Settings" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Machines", exact: true, level: 1 }),
  ).toBeVisible();
  await expect(splash).toHaveCount(0);
});

test("a removed saved machine resolves directly to this computer", async ({ page }) => {
  await signedIn(page);
  await managedHost(page);
  await page.addInitScript(() =>
    localStorage.setItem("concors.selected-machine.v1:e2e-user:e2e-org", "removed-machine"),
  );
  await page.goto("/");
  await expect(page.getByRole("region", { name: "This computer", exact: true })).toBeVisible();
  await expect(page.locator("[data-startup-screen]")).toHaveCount(0);
});

test("an established workspace remains visible during reconnection", async ({ page }) => {
  await signedIn(page);
  let disconnect: () => void = () => undefined;
  await page.routeWebSocket("**/ws", (client) => {
    const server = client.connectToServer();
    disconnect = () => server.close({ code: 1001, reason: "Test reconnect" });
  });
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  disconnect();
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  await expect(page.locator("[data-startup-screen]")).toHaveCount(0);
  await expect(page.getByText("What should we work on today?", { exact: true })).toBeVisible();
});

test("a lasting drop shows a quiet reconnecting notice instead of clearing the workspace", async ({
  page,
}) => {
  await signedIn(page);
  let refuse = false;
  // Lets the machine back in only from Retry now's own click, so the automatic retries, which keep
  // running meanwhile, cannot reconnect first and take the button away before it is clicked.
  await page.exposeBinding("allowReconnect", () => {
    refuse = false;
  });
  let disconnect: () => void = () => undefined;
  await page.routeWebSocket("**/ws", (client) => {
    if (refuse) {
      client.close({ code: 1011, reason: "Unavailable" });
      return;
    }
    client.connectToServer();
    disconnect = () => client.close({ code: 1001, reason: "Test reconnect" });
  });
  await page.goto("/");
  const notice = page.getByRole("status").filter({ hasText: "Reconnecting to" });
  await expect(page.getByText("What should we work on today?", { exact: true })).toBeVisible();
  refuse = true;
  disconnect();
  await expect(notice).toBeVisible();
  await expect(page.getByText("What should we work on today?", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  // The notice explains the wait and what to check, without blocking the workspace.
  const trigger = notice.getByRole("button", { name: "What's wrong?" });
  const retry = notice.getByRole("button", { name: "Retry now" });
  await retry.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");
  const help = page.getByRole("dialog", { name: "Can't reach This computer" });
  await expect(help).toContainText("Concors keeps trying to reconnect on its own");
  await expect(help).toContainText("Quit Concors and open it again");
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).not.toHaveCSS("box-shadow", "none");
  await page.keyboard.press("Tab");
  await expect(retry).toBeFocused();
  await retry.evaluate((button) =>
    button.addEventListener("click", () =>
      (window as unknown as { allowReconnect(): void }).allowReconnect(),
    ),
  );
  await page.keyboard.press("Enter");
  await expect(notice).toHaveCount(0);
});

test("a click while the machine is away adds no second notice, and nothing is left once it is back", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-away-"));
  let away = false;
  let disconnect: () => void = () => undefined;
  await page.routeWebSocket("**/ws", (client) => {
    if (away) {
      void client.close({ code: 1011, reason: "Unavailable" });
      return;
    }
    client.connectToServer();
    disconnect = () => void client.close({ code: 1001, reason: "Test reconnect" });
  });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Away project", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    const tabs = page.getByLabel("Project tabs").locator("[data-tab-id]");
    await expect(tabs).toHaveCount(2);
    const notice = page.getByRole("status").filter({ hasText: "Reconnecting to" });
    away = true;
    disconnect();
    await expect(notice).toBeVisible();
    const row = page.getByRole("navigation").getByText("Terminal", { exact: true });
    await row.first().click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(notice).toHaveCount(1);
    away = false;
    await expect(notice).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a machine away for a minute is out of reach, and Retry now shows that it tried", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-out-of-reach-"));
  await page.clock.install();
  await signedIn(page);
  let away = false;
  let attempts = 0;
  let stop: () => Promise<void> = async () => undefined;
  await page.routeWebSocket("**/ws", (client) => {
    attempts++;
    if (away) {
      void client.close({ code: 1011, reason: "Unavailable" });
      return;
    }
    let session: object | undefined;
    const server = client.connectToServer();
    client.onMessage((message) => {
      if (!away) server.send(message);
    });
    server.onMessage((message) => {
      const event = JSON.parse(String(message));
      if (event.type === "terminal.snapshot") session = event.session;
      client.send(message);
    });
    // As a daemon stops: it ends its sessions, and its socket closes once it has cleaned up.
    stop = async () => {
      if (!session) throw new Error("No terminal was shown");
      away = true;
      client.send(
        JSON.stringify({ type: "terminal.state", session: { ...session, status: "interrupted" } }),
      );
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await client.close({ code: 1001, reason: "Test reconnect" });
    };
  });
  try {
    await page.goto("/");
    await seedProject(page, "Out of reach", directory);
    const terminal = page.getByLabel("Terminal output").filter({ visible: true });
    await expect(terminal).toHaveAttribute("aria-busy", "false");
    await page.evaluate(() => {
      new MutationObserver(() => {
        for (const status of document.querySelectorAll("[role=status]"))
          if (status.textContent === "Reconnecting…") document.body.dataset["flashed"] = "true";
      }).observe(document.body, { childList: true, subtree: true });
    });
    await stop();
    // The line is the only thing that says so: the terminal below it does not repeat it.
    await expect(page.getByRole("status").filter({ hasText: "Reconnecting to" })).toBeVisible();
    await expect(page.getByText(/^Reconnecting/)).toHaveCount(1);
    await expect(page.locator("body")).not.toHaveAttribute("data-flashed");
    await page.clock.fastForward(60_000);
    const line = page.getByRole("alert");
    await expect(line).toContainText("Can't reach This computer. Concors keeps retrying.");
    await expect(page.getByText(/^Reconnecting/)).toHaveCount(0);
    await expect(terminal).toBeVisible();
    const before = attempts;
    await line.getByRole("button", { name: "Retry now" }).click();
    await expect(line.getByRole("button", { name: "Retrying…" })).toBeVisible();
    await expect.poll(() => attempts).toBeGreaterThan(before);
    await expect(line.getByRole("button", { name: "Retry now" })).toBeVisible();
    away = false;
    await line.getByRole("button", { name: "Retry now" }).click();
    await expect(line).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a machine still away once access is given back is no longer called revoked", async ({
  page,
}) => {
  await signedIn(page);
  const host = await managedHost(page);
  await page.goto("/");
  await seedProject(page, "Given back", process.cwd(), { url: "ws://127.0.0.1:7430/ws" });
  await expect(page.getByRole("heading", { name: "Given back", exact: true })).toBeVisible();
  const token = "**/api/v1/machines/*/token";
  await page.route(token, (route) =>
    route.fulfill({
      status: 403,
      headers: {
        "access-control-allow-origin": route.request().headers()["origin"] ?? "*",
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": "authorization, content-type",
      },
      json: { message: "No access", error: "Forbidden", statusCode: 403 },
    }),
  );
  await host.dropSockets();
  const revoked = page.getByRole("alert").filter({ hasText: "Access revoked" });
  await expect(revoked).toBeVisible();

  await page.unroute(token);
  await page.routeWebSocket("wss://second.example/ws", (client) =>
    client.close({ code: 1011, reason: "Unavailable" }),
  );
  await revoked.getByRole("button", { name: "Retry now" }).click();
  const line = page.getByRole("status").filter({ hasText: "Reconnecting to Second machine…" });
  await expect(line.getByRole("button", { name: "What's wrong?" })).toBeVisible();
  await expect(revoked).toHaveCount(0);
});

test("direct settings links can open without waiting for a workspace connection", async ({
  page,
}) => {
  await signedIn(page);
  await page.routeWebSocket("**/ws", () => {
    /* Settings do not require a working daemon. */
  });
  await page.goto("/settings/billing");
  await expect(page.getByRole("navigation", { name: "Settings" })).toBeVisible();
  await expect(page.locator("[data-startup-screen]")).toHaveCount(0);
});

for (const [name, message] of [
  ["Schedules", "Connect a machine to manage its schedules."],
  ["Pull requests", "Connect a machine to see its pull requests."],
] as const)
  test(`${name} stays quiet while connecting and only then says it cannot connect`, async ({
    page,
  }) => {
    await signedIn(page);
    let hold = false;
    let disconnect: () => void = () => undefined;
    await page.routeWebSocket("**/ws", (client) => {
      if (hold) return;
      client.connectToServer();
      disconnect = () => client.close({ code: 1001, reason: "Test reconnect" });
    });
    await page.goto("/");
    // Schedules is listed in Settings; Pull requests in the sidebar.
    if (name === "Schedules") await openSettingsPage(page, name);
    else await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
    hold = true;
    disconnect();
    // The attempt has neither failed nor run long enough to say so.
    await expect(page.getByRole("button", { name: "Retry now" })).toHaveCount(0);
    await expect(page.getByText(message)).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Reconnecting to" })).toBeVisible();
    await expect(page.getByText(message)).toBeVisible();
  });
